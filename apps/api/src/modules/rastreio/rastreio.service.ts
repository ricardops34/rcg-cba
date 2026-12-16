import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ENTREGA_EM_ABERTO } from '@plataforma/contracts';
import { whereEmpresaAcessivel } from '../../common/empresa/situacao-empresa';
import { PrismaService } from '../../common/prisma/prisma.service';
import { ParametrosService } from '../parametros/parametros.service';
import { ctesPorChave } from '../notas-saida/ctes-da-nota';
import { situacaoPelosEventos } from './entrega';
import { transporteDaCompra, WHERE_NF_DE_COMPRA } from './entrega-compra';
import { regrasDeEntrega } from './regras-entrega';
import { ehDaFl, rastrearNaFl } from './fl';
import { rastrearNoSsw, type ResultadoRastreio } from './ssw';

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
        select: { id: true, chaveNfe: true, transportadoraNome: true },
        orderBy: { rastreioEm: { sort: 'asc', nulls: 'first' } },
        take: POR_VARREDURA,
      }),
    );
    const notas: NotaARastrear[] = [
      ...vendas.map((n) => ({ ...n, origem: 'venda' as const })),
      ...(await this.comprasARastrear(empresa, desde, antes)),
    ];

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
          ? await rastrearNaFl(chave, acessoFl)
          : await rastrearNoSsw(chave);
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
          ...transporteDaCompra(
            d,
            ctes.get(d.chave)?.[0]?.emitenteNome ?? null,
            quemLeva,
          ),
        }))
        .filter((d) => d.quem === 'transportadora')
        .slice(0, POR_VARREDURA)
        .map(({ id, chaveNfe, nome }) => ({
          origem: 'compra' as const,
          id,
          chaveNfe,
          transportadoraNome: nome,
        }));
    });
  }

  async gravar(
    empresaId: string,
    nota: Pick<NotaARastrear, 'id' | 'origem'>,
    r: ResultadoRastreio,
  ) {
    const eventos = r.ok ? r.eventos : [];
    const { situacao, entregueEm } = situacaoPelosEventos(eventos);
    const where = { id: nota.id, empresaId };
    const data = {
      rastreioEm: new Date(),
      rastreioErro: r.ok ? null : r.motivo,
      // Resposta vazia depois de já haver eventos não apaga o que se sabe.
      ...(eventos.length
        ? {
            entregaSituacao: situacao,
            entregaEventos: eventos,
            entregueEm: entregueEm ? new Date(`${entregueEm}Z`) : null,
          }
        : {}),
    };
    await this.prisma.withTenant(empresaId, (tx) =>
      // updateMany: a nota pode ter sido excluída enquanto se consultava.
      nota.origem === 'venda'
        ? tx.notaSaida.updateMany({ where, data })
        : tx.documentoRecebido.updateMany({ where, data }),
    );
  }
}
