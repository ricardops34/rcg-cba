import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ENTREGA_EM_ABERTO, type EventoEntrega } from '@plataforma/contracts';
import { whereEmpresaAcessivel } from '../../common/empresa/situacao-empresa';
import {
  Prisma,
  PrismaService,
  type TenantTx,
} from '../../common/prisma/prisma.service';
import { ServicosExternosService } from '../../common/servicos-externos/servicos-externos.service';
import { ParametrosService } from '../parametros/parametros.service';
import { ctesPorChave } from '../notas-saida/ctes-da-nota';
import { normalizar, raizCnpj, situacaoPelosEventos } from './entrega';
import { transporteDaCompra, WHERE_NF_DE_COMPRA } from './entrega-compra';
import { mesclarEventos } from './eventos';
import { regrasDeEntrega } from './regras-entrega';
import { ehDaFl, rastrearNaFl } from './fl';
import {
  rastrearNoSsw,
  rastrearNoSswComSenha,
  type ResultadoRastreio,
} from './ssw';
import {
  acessosAoRastreio,
  type AcessoTransportadora,
} from './transportadora-acesso';

const INTERVALO_MS = 10 * 60_000;
/** Nota já consultada volta à fila depois disto. */
const HORAS_ENTRE_CONSULTAS = 4;
/** O serviço não publica limite de uso: poucas por vez e espaçadas. */
const POR_VARREDURA = 30;
const PAUSA_MS = 2_000;
/** Falhas seguidas que encerram a varredura: o serviço está fora do ar. */
const FALHAS_PARA_PARAR = 3;
const DIA_MS = 86_400_000;

type EmpresaVarredura = {
  id: string;
  grupoEconomicoId: string | null;
  cnpj: string | null;
};

/** Onde a nota está: a de venda em `notas_saida`, a de compra na Central. */
type NotaARastrear = {
  origem: 'venda' | 'compra';
  id: string;
  chaveNfe: string | null;
  transportadoraNome: string | null;
  transportadoraDocumento: string | null;
  coletaNumero?: string | null;
};

/**
 * Entrega das notas de saída e de compra: diz quem entrega cada uma e, se for
 * transportadora e o rastreio estiver ligado, acompanha até a entrega
 * (docs/planos/2026-12-13-rastreio-transportadora.md).
 */
@Injectable()
export class RastreioService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RastreioService.name);
  private timer: NodeJS.Timeout | null = null;
  private rodando = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly parametros: ParametrosService,
    private readonly enderecos: ServicosExternosService,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.varrer(), INTERVALO_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async varrer() {
    if (this.rodando) return;
    this.rodando = true;
    try {
      const empresas = await this.prisma.empresa.findMany({
        where: { deletedAt: null, ...whereEmpresaAcessivel() },
        select: { id: true, grupoEconomicoId: true, cnpj: true },
      });
      for (const empresa of empresas) {
        try {
          await this.classificar(empresa);
          await this.rastrear(empresa);
        } catch (e) {
          this.logger.error(
            `Acompanhamento de entregas da empresa ${empresa.id} falhou: ${e instanceof Error ? e.message : e}`,
          );
        }
      }
    } catch (e) {
      this.logger.error(`Falha na varredura de entregas: ${e}`);
    } finally {
      this.rodando = false;
    }
  }

  /**
   * Quem entrega cada nota. Refeito a cada varredura, por transportadora e não
   * por nota: mudar o parâmetro corrige também o que já estava gravado. Nota
   * já entregue não volta.
   */
  async classificar(empresa: EmpresaVarredura) {
    const quemLeva = await regrasDeEntrega(
      this.prisma,
      this.parametros,
      empresa,
    );

    await this.prisma.withTenant(empresa.id, async (tx) => {
      const base = { empresaId: empresa.id, deletedAt: null };
      const transportes = await tx.notaSaida.groupBy({
        by: ['transportadoraNome', 'transportadoraDocumento'],
        where: { ...base, transportadoraNome: { not: null } },
      });
      for (const t of transportes) {
        const quem = quemLeva({
          nome: t.transportadoraNome,
          documento: t.transportadoraDocumento,
        });
        if (!quem) continue;
        // Transportadora: só corrige o que estava como próprio ou retirada; a
        // situação do rastreio fica. Próprio ou retirada: troca o resto.
        const errada =
          quem === 'transportadora'
            ? { in: ['propria', 'retira'] }
            : { notIn: [quem, 'entregue'] };
        await tx.notaSaida.updateMany({
          where: {
            ...base,
            transportadoraNome: t.transportadoraNome,
            transportadoraDocumento: t.transportadoraDocumento,
            OR: [{ entregaSituacao: null }, { entregaSituacao: errada }],
          },
          data: {
            entregaSituacao: quem === 'transportadora' ? 'aguardando' : quem,
          },
        });
      }
    });
  }

  /** Consulta o rastreio das notas em aberto. Só com o parâmetro ligado. */
  async rastrear(empresa: EmpresaVarredura) {
    const empresaId = empresa.id;
    const ativo = await this.parametros.obterBoolean(
      empresaId,
      'RASTREIO_ENTREGA_ATIVO',
      false,
    );
    if (!ativo) return;
    const dias = Math.max(
      1,
      await this.parametros.obterNumero(empresaId, 'RASTREIO_ENTREGA_DIAS', 30),
    );
    const cnpj = await this.parametros.obterTexto(
      empresaId,
      'RASTREIO_FL_CNPJ',
    );
    const senha = await this.parametros.obterTexto(
      empresaId,
      'RASTREIO_FL_SENHA',
    );
    const acessoFl =
      cnpj && senha ? { cnpj: cnpj.replace(/\D/g, ''), senha } : null;
    const agora = Date.now();
    const antes = new Date(agora - HORAS_ENTRE_CONSULTAS * 3_600_000);
    const desde = new Date(agora - dias * DIA_MS);
    const vendas = await this.prisma.withTenant(empresaId, (tx) =>
      tx.notaSaida.findMany({
        where: {
          empresaId,
          deletedAt: null,
          ativo: true,
          entregaSituacao: { in: ENTREGA_EM_ABERTO },
          dtEmissao: { gte: desde },
          chaveNfe: { not: null },
          AND: [
            { OR: [{ situacaoNfe: null }, { situacaoNfe: 'autorizada' }] },
            { OR: [{ rastreioEm: null }, { rastreioEm: { lt: antes } }] },
          ],
        },
        select: {
          id: true,
          chaveNfe: true,
          transportadoraNome: true,
          transportadoraDocumento: true,
          coletaNumero: true,
        },
        orderBy: { rastreioEm: { sort: 'asc', nulls: 'first' } },
        take: POR_VARREDURA,
      }),
    );
    const notas: NotaARastrear[] = [
      ...vendas.map((n) => ({ ...n, origem: 'venda' as const })),
      ...(await this.comprasARastrear(empresa, desde, antes)),
    ];

    const acessos = await acessosAoRastreio(this.prisma, empresaId);
    const url = {
      ssw: await this.enderecos.url('SSW_RASTREIO'),
      fl: await this.enderecos.url('FL_RASTREIO'),
      venda: await this.enderecos.url('SSW_RASTREIO_VENDA'),
      compra: await this.enderecos.url('SSW_RASTREIO_COMPRA'),
    };
    const cnpjEmpresa = (empresa.cnpj ?? '').replace(/\D/g, '');

    // Por serviço: a senha recusada por um não pode parar o outro.
    const falhas = { fl: 0, ssw: 0 };
    for (const nota of notas) {
      const chave = (nota.chaveNfe ?? '').replace(/\D/g, '');
      if (chave.length !== 44) {
        await this.gravar(empresaId, nota, {
          ok: false,
          motivo: 'Nota sem chave de acesso válida',
        });
        continue;
      }
      const servico = ehDaFl(nota.transportadoraNome) ? 'fl' : 'ssw';
      if (falhas[servico] >= FALHAS_PARA_PARAR) continue;
      // A FL não responde pelo SSW: sem o acesso dela, não há a quem perguntar.
      if (servico === 'fl' && !acessoFl) {
        await this.gravar(empresaId, nota, {
          ok: false,
          motivo: 'Falta o acesso ao rastreio desta transportadora',
        });
        continue;
      }
      const r =
        servico === 'fl' && acessoFl
          ? await this.naFl(empresaId, url.fl, chave, acessoFl)
          : ((await this.comSenha(
              nota,
              chave,
              acessos,
              url[nota.origem],
              cnpjEmpresa,
            )) ?? (await rastrearNoSsw(url.ssw, chave)));
      await this.gravar(empresaId, nota, r);
      falhas[servico] = r.ok ? 0 : falhas[servico] + 1;
      if (!r.ok && falhas[servico] >= FALHAS_PARA_PARAR) {
        this.logger.warn(
          `Rastreio (${servico}) interrompido na empresa ${empresaId}: ${r.motivo}`,
        );
      }
      await new Promise((ok) => setTimeout(ok, PAUSA_MS));
    }
  }

  /** A FL pela nota e, se ela não a conhece, pelo CT-e que a transporta. */
  private async naFl(
    empresaId: string,
    url: string,
    chave: string,
    acesso: { cnpj: string; senha: string },
  ) {
    const r = await rastrearNaFl(url, chave, acesso);
    if (!r.ok || r.eventos.length) return r;
    const ctes = await this.prisma.withTenant(empresaId, (tx) =>
      ctesPorChave(tx, empresaId, [chave]),
    );
    const cte = ctes.get(chave)?.[0];
    return cte && ehDaFl(cte.emitenteNome)
      ? rastrearNaFl(url, cte.chave, acesso)
      : r;
  }

  /**
   * Rastreio com a senha da transportadora, que traz o comprovante. `null` =
   * não está ligado nela, a senha falhou ou nada voltou: vale a consulta
   * aberta, e uma senha errada não deixa a nota sem andamento.
   */
  private async comSenha(
    nota: NotaARastrear,
    chave: string,
    acessos: AcessoTransportadora[],
    url: string,
    cnpj: string,
  ): Promise<ResultadoRastreio | null> {
    const raiz = raizCnpj(nota.transportadoraDocumento);
    const acesso = acessos.find((a) =>
      raiz ? a.raiz === raiz : a.nome === normalizar(nota.transportadoraNome),
    );
    if (!acesso) return null;
    const dados = { url, cnpj, senha: acesso.senha };
    const r = await rastrearNoSswComSenha(dados, { chave }, acesso.dominio);
    if (r.ok && r.eventos.length) return r;
    if (!r.ok) {
      this.logger.warn(`Rastreio com senha (${acesso.dominio}): ${r.motivo}`);
      return null;
    }
    // Antes do CT-e a nota não aparece, mas a coleta pedida aqui, sim:
    // "CWB012687-0" é a coleta 12687.
    const coleta = Number(/(\d+)(?:-\d)?$/.exec(nota.coletaNumero ?? '')?.[1]);
    if (!coleta) return null;
    const c = await rastrearNoSswComSenha(dados, { coleta }, acesso.dominio);
    return c.ok && c.eventos.length ? c : null;
  }

  /**
   * Notas de compra em aberto que vêm por transportadora. Quem traz se decide
   * aqui, e não numa coluna: depende do CT-e, que chega depois da nota.
   */
  private async comprasARastrear(
    empresa: EmpresaVarredura,
    desde: Date,
    antes: Date,
  ): Promise<NotaARastrear[]> {
    const quemLeva = await regrasDeEntrega(
      this.prisma,
      this.parametros,
      empresa,
    );
    return this.prisma.withTenant(empresa.id, async (tx) => {
      const docs = await tx.documentoRecebido.findMany({
        where: {
          ...WHERE_NF_DE_COMPRA,
          empresaId: empresa.id,
          dtEmissao: { gte: desde },
          AND: [
            ...WHERE_NF_DE_COMPRA.AND,
            {
              OR: [
                { entregaSituacao: null },
                { entregaSituacao: { in: ENTREGA_EM_ABERTO } },
              ],
            },
            { OR: [{ rastreioEm: null }, { rastreioEm: { lt: antes } }] },
          ],
        },
        select: {
          id: true,
          chave: true,
          emitenteDocumento: true,
          modalidadeFrete: true,
          transportadoraNome: true,
          transportadoraDocumento: true,
        },
        orderBy: { rastreioEm: { sort: 'asc', nulls: 'first' } },
      });
      const ctes = await ctesPorChave(
        tx,
        empresa.id,
        docs.map((d) => d.chave),
      );
      return docs
        .map((d) => ({
          id: d.id,
          chaveNfe: d.chave,
          documento: d.transportadoraDocumento,
          ...transporteDaCompra(
            d,
            ctes.get(d.chave)?.[0]?.emitenteNome ?? null,
            quemLeva,
          ),
        }))
        .filter((d) => d.quem === 'transportadora')
        .slice(0, POR_VARREDURA)
        .map(({ id, chaveNfe, nome, documento }) => ({
          origem: 'compra' as const,
          id,
          chaveNfe,
          transportadoraNome: nome,
          transportadoraDocumento: documento,
        }));
    });
  }

  async gravar(
    empresaId: string,
    nota: Pick<NotaARastrear, 'id' | 'origem'>,
    r: ResultadoRastreio,
  ) {
    const where = { id: nota.id, empresaId };
    const consulta = {
      rastreioEm: new Date(),
      rastreioErro: r.ok ? null : r.motivo,
    };
    await this.prisma.withTenant(empresaId, async (tx) => {
      // Resposta vazia depois de já haver eventos não apaga o que se sabe.
      const gravados =
        r.ok && r.eventos.length
          ? await travarEventos(tx, empresaId, nota)
          : null;
      const data = {
        ...consulta,
        ...(r.ok && gravados
          ? dadosDosEventos(mesclarEventos(gravados, r.eventos, 'consulta'))
          : {}),
      };
      // updateMany: a nota pode ter sido excluída enquanto se consultava.
      await (nota.origem === 'venda'
        ? tx.notaSaida.updateMany({ where, data })
        : tx.documentoRecebido.updateMany({ where, data }));
    });
  }
}

/**
 * Eventos gravados, com a linha travada até o fim da transação: o aviso da
 * transportadora pode chegar durante a consulta, e um apagaria o outro.
 */
export async function travarEventos(
  tx: TenantTx,
  empresaId: string,
  nota: { id: string; origem: 'venda' | 'compra' },
): Promise<EventoEntrega[]> {
  const tabela = Prisma.raw(
    nota.origem === 'venda' ? '"notas_saida"' : '"documentos_recebidos"',
  );
  const [linha] = await tx.$queryRaw<{ eventos: EventoEntrega[] | null }[]>`
    SELECT "entregaEventos" AS "eventos" FROM ${tabela}
     WHERE "id" = ${nota.id} AND "empresaId" = ${empresaId} FOR UPDATE`;
  return linha?.eventos ?? [];
}

/** O que gravar a partir da linha do tempo. */
export function dadosDosEventos(eventos: EventoEntrega[]) {
  const { situacao, entregueEm } = situacaoPelosEventos(eventos);
  return {
    entregaSituacao: situacao,
    entregaEventos: eventos,
    entregueEm: entregueEm ? new Date(`${entregueEm}Z`) : null,
  };
}
