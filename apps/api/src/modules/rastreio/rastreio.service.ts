import { randomUUID } from 'node:crypto';
import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ENTREGA_EM_ABERTO, type EventoEntrega } from '@plataforma/contracts';
import { armazenamento } from '../../common/armazenamento/armazenamento';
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
import { baixarCanhotoSsw, ehComprovanteSsw } from './canhoto-ssw';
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
/** Fotos de canhoto baixadas por varredura, e por quanto tempo olhar para trás. */
const CANHOTOS_POR_VARREDURA = 20;
const CANHOTO_DIAS = 90;
/** Link que não deu a foto volta a ser tentado depois disto. */
const CANHOTO_NOVA_TENTATIVA_MS = 12 * 3_600_000;
/**
 * Nota entregue sem canhoto volta a ser consultada com a senha do SSW, a cada
 * tantas horas, até tantos dias da entrega (o SSW mostra ao pagador 30 dias).
 */
const SEM_CANHOTO_HORAS = 24;
const SEM_CANHOTO_DIAS = 30;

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
  /** Link do comprovante que falhou → quando tentar de novo. */
  private readonly canhotoFalhou = new Map<string, number>();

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
          await this.anexarCanhotos(empresa.id);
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
    const senhaSsw = await this.parametros.obterTexto(
      empresaId,
      'RASTREIO_SSW_SENHA',
    );
    const cnpjSsw = (
      (await this.parametros.obterTexto(empresaId, 'RASTREIO_SSW_CNPJ')) ||
      empresa.cnpj ||
      ''
    ).replace(/\D/g, '');
    const acessoSsw =
      senhaSsw && cnpjSsw ? { cnpj: cnpjSsw, senha: senhaSsw } : null;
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
    // Com a senha do SSW, a entregue sem canhoto volta para buscar o link.
    const semCanhoto = acessoSsw
      ? await this.prisma.withTenant(empresaId, (tx) =>
          tx.notaSaida.findMany({
            where: {
              empresaId,
              deletedAt: null,
              ativo: true,
              entregaSituacao: 'entregue',
              entregaCanhoto: null,
              chaveNfe: { not: null },
              entregueEm: { gte: new Date(agora - SEM_CANHOTO_DIAS * DIA_MS) },
              rastreioEm: {
                lt: new Date(agora - SEM_CANHOTO_HORAS * 3_600_000),
              },
            },
            select: {
              id: true,
              chaveNfe: true,
              transportadoraNome: true,
              transportadoraDocumento: true,
              coletaNumero: true,
            },
            orderBy: { rastreioEm: 'asc' },
            take: POR_VARREDURA,
          }),
        )
      : [];
    const notas: NotaARastrear[] = [
      ...vendas.map((n) => ({ ...n, origem: 'venda' as const })),
      ...semCanhoto
        .filter((n) => !ehDaFl(n.transportadoraNome))
        .map((n) => ({ ...n, origem: 'venda' as const })),
      ...(await this.comprasARastrear(empresa, desde, antes)),
    ];

    const acessos = await acessosAoRastreio(this.prisma, empresaId);
    const url = {
      ssw: await this.enderecos.url('SSW_RASTREIO'),
      fl: await this.enderecos.url('FL_RASTREIO'),
      venda: await this.enderecos.url('SSW_RASTREIO_VENDA'),
      compra: await this.enderecos.url('SSW_RASTREIO_COMPRA'),
      pagador: await this.enderecos.url('SSW_RASTREIO_PAGADOR'),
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
            )) ??
            (acessoSsw
              ? await this.comoPagador(url.pagador, chave, acessoSsw)
              : null) ??
            (await rastrearNoSsw(url.ssw, chave)));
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

  /**
   * Foto do canhoto pelo link do comprovante do SSW, que chega no rastreio ou
   * no aviso da transportadora: baixada e anexada à nota, para não depender do
   * link, que o SSW só mantém por um tempo. Não depende do rastreio ligado:
   * o aviso também traz o link.
   */
  async anexarCanhotos(empresaId: string) {
    const desde = new Date(Date.now() - CANHOTO_DIAS * DIA_MS);
    const linhas = await this.prisma.withTenant(
      empresaId,
      (tx) =>
        tx.$queryRaw<
          { id: string; origem: 'venda' | 'compra'; link: string }[]
        >`
        SELECT n."id", 'venda' AS "origem", e->>'comprovante' AS "link"
          FROM "notas_saida" n, jsonb_array_elements(
                 CASE WHEN jsonb_typeof(n."entregaEventos") = 'array'
                      THEN n."entregaEventos" ELSE '[]'::jsonb END) e
         WHERE n."empresaId" = ${empresaId} AND n."deletedAt" IS NULL
           AND n."entregaCanhoto" IS NULL AND n."dtEmissao" >= ${desde}
           AND e->>'comprovante' LIKE 'https://ssw.inf.br/2/comprovante%'
        UNION ALL
        SELECT d."id", 'compra', e->>'comprovante'
          FROM "documentos_recebidos" d, jsonb_array_elements(
                 CASE WHEN jsonb_typeof(d."entregaEventos") = 'array'
                      THEN d."entregaEventos" ELSE '[]'::jsonb END) e
         WHERE d."empresaId" = ${empresaId} AND d."deletedAt" IS NULL
           AND d."entregaCanhoto" IS NULL AND d."dtEmissao" >= ${desde}
           AND e->>'comprovante' LIKE 'https://ssw.inf.br/2/comprovante%'`,
    );
    const agora = Date.now();
    for (const [link, ate] of this.canhotoFalhou) {
      if (ate <= agora) this.canhotoFalhou.delete(link);
    }
    // Uma por nota: o último comprovante da linha do tempo.
    const porNota = new Map<string, (typeof linhas)[number]>();
    for (const l of linhas) porNota.set(`${l.origem}:${l.id}`, l);
    const fila = [...porNota.values()]
      .filter(
        (l) => ehComprovanteSsw(l.link) && !this.canhotoFalhou.has(l.link),
      )
      .slice(0, CANHOTOS_POR_VARREDURA);
    for (const nota of fila) {
      const r = await this.anexarCanhotoDoLink(empresaId, nota, nota.link);
      if (r === 'falhou') {
        this.canhotoFalhou.set(nota.link, agora + CANHOTO_NOVA_TENTATIVA_MS);
      }
      await new Promise((ok) => setTimeout(ok, PAUSA_MS));
    }
  }

  /**
   * Baixa a foto do link do comprovante do SSW e anexa à nota, se ela ainda
   * não tem canhoto. Usado pelo rastreio e pelo e-mail de fatura.
   */
  async anexarCanhotoDoLink(
    empresaId: string,
    nota: { id: string; origem: 'venda' | 'compra' },
    link: string,
  ): Promise<'anexado' | 'ja_tinha' | 'falhou'> {
    const foto = await baixarCanhotoSsw(link);
    if (!foto) return 'falhou';
    const chave = `canhotos/${empresaId}/${randomUUID()}.${foto.extensao}`;
    await armazenamento().gravar(
      chave,
      foto.conteudo,
      foto.extensao === 'png' ? 'image/png' : 'image/jpeg',
    );
    // entregaCanhoto ainda vazio: o aviso pode ter trazido a foto nesse meio.
    const where = { id: nota.id, empresaId, entregaCanhoto: null };
    const data = { entregaCanhoto: `/uploads/${chave}` };
    const { count } = await this.prisma.withTenant(empresaId, (tx) =>
      nota.origem === 'venda'
        ? tx.notaSaida.updateMany({ where, data })
        : tx.documentoRecebido.updateMany({ where, data }),
    );
    if (count) return 'anexado';
    await armazenamento()
      .apagar(chave)
      .catch(() => {});
    return 'ja_tinha';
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
   * Rastreio com o CNPJ e a senha do site do SSW, na visão do pagador: traz o
   * link do comprovante. `null` = nada voltou ou a senha falhou: vale a
   * consulta aberta.
   */
  private async comoPagador(
    url: string,
    chave: string,
    acesso: { cnpj: string; senha: string },
  ): Promise<ResultadoRastreio | null> {
    const r = await rastrearNoSswComSenha({ url, ...acesso }, { chave }, '');
    if (r.ok && r.eventos.length) return r;
    if (!r.ok) this.logger.warn(`Rastreio com a senha do SSW: ${r.motivo}`);
    return null;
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
