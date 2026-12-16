import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  ENTREGA_EM_ABERTO,
  type FreteNota,
  type FreteNotaSemCte,
  type FreteParceiro,
  type DashboardFretes,
  type FretesQuery,
  type FretesResultado,
} from '@plataforma/contracts';
import { HORARIO_TIMEZONE } from '../../common/horario/horario-trabalho';
import {
  PrismaService,
  type TenantTx,
} from '../../common/prisma/prisma.service';
import {
  lerDocumentoFiscal,
  type CargaLida,
} from '../central-notas/documento-xml';
import { notaDaChave } from '../central-notas/notas-do-cte';
import { chaveTransportadora, diasEntre } from './entregas-calculo';
import { EntregasService } from './entregas.service';
import {
  acharRepetidos,
  baseDoPercentual,
  montarCtes,
  porCliente,
  porMes,
  porTransportadora,
} from './fretes-calculo';

const LOTE_XML = 300;

const PARCEIRO = {
  id: true,
  codigoErp: true,
  razaoSocial: true,
  municipio: true,
  uf: true,
} as const;

const SELECT_CTE = {
  id: true,
  chave: true,
  numero: true,
  serie: true,
  dtEmissao: true,
  emitenteDocumento: true,
  emitenteNome: true,
  valorTotal: true,
  documentosReferenciados: true,
  notaEntradaId: true,
  pesoKg: true,
  volumes: true,
  cubagemM3: true,
  temXml: true,
} as const;

type ParceiroDoBanco = {
  id: string;
  codigoErp: string | null;
  razaoSocial: string;
  municipio: string | null;
  uf: string | null;
};

const parceiroDe = (n: {
  cliente: ParceiroDoBanco | null;
  fornecedor: ParceiroDoBanco | null;
}): FreteParceiro | null => {
  const p = n.cliente ?? n.fornecedor;
  return (
    p && {
      // Só cliente tem posição para abrir.
      id: n.cliente?.id ?? null,
      codigoErp: p.codigoErp,
      nome: p.razaoSocial,
      municipio: p.municipio,
      uf: p.uf,
    }
  );
};

/**
 * CT-e válido e **pago pela empresa**: o tomador tem a raiz do CNPJ dela. O que
 * o cliente contratou (FOB) também chega, porque a empresa é a remetente, e não
 * é custo dela. Sem o tomador no documento, conta.
 */
export function cteContratado(
  empresaId: string,
  cnpjEmpresa: string,
): Prisma.DocumentoRecebidoWhereInput {
  return {
    empresaId,
    deletedAt: null,
    modelo: '57',
    AND: [
      { OR: [{ situacaoSefaz: null }, { situacaoSefaz: 'autorizada' }] },
      {
        OR: [
          { destinatarioDocumento: null },
          {
            destinatarioDocumento: {
              startsWith: cnpjEmpresa.replace(/\D/g, '').slice(0, 8),
            },
          },
        ],
      },
    ],
  };
}

/**
 * Administrativo > Fretes. Custo da empresa inteira, sem recorte de carteira
 * mesmo para o Gerente, como a Central de Notas: quem vê é a permissão
 * `fretes.visualizar` que diz (decisão do usuário, 2026-12-15).
 */
@Injectable()
export class FretesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly entregas: EntregasService,
  ) {}

  /**
   * Dashboard de Fretes (pedido do usuário, 16/12/2026): atrasos, ocorrências e
   * prazo das entregas junto do custo, com o mesmo recorte da empresa inteira.
   */
  async dashboard(
    empresaId: string,
    query: FretesQuery,
    agora = new Date(),
  ): Promise<DashboardFretes> {
    const fretes = await this.consultar(empresaId, query, agora);
    // As entregas são das vendas; no frete de compra não há o que mostrar.
    if (query.papel === 'compra')
      return {
        entregas: [],
        fretes,
        transportadoras: fretes.transportadoras
          .map(({ chave, nome }) => ({ chave, nome }))
          .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
        rastreioAtivo: false,
      };
    const { linhas, transportadoras, rastreioAtivo } =
      await this.entregas.consultarEmpresa(
        empresaId,
        { de: query.de, ate: query.ate },
        agora,
      );
    const nomes = new Map(
      [...fretes.transportadoras, ...transportadoras].map((t) => [
        t.chave,
        t.nome,
      ]),
    );
    return {
      entregas: linhas.filter(
        (l) =>
          !query.transportadora ||
          l.transportadoraChave === query.transportadora,
      ),
      fretes,
      transportadoras: [...nomes]
        .map(([chave, nome]) => ({ chave, nome }))
        .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
      rastreioAtivo,
    };
  }

  async consultar(
    empresaId: string,
    query: FretesQuery,
    agora = new Date(),
  ): Promise<FretesResultado> {
    const papel = query.papel ?? 'venda';
    const hoje = new Intl.DateTimeFormat('en-CA', {
      timeZone: HORARIO_TIMEZONE,
    }).format(agora);
    const periodo = {
      gte: new Date(`${query.de}T00:00:00Z`),
      lte: new Date(`${query.ate}T00:00:00Z`),
    };
    return this.prisma.withTenant(
      empresaId,
      async (tx) => {
        const { cnpj } = await tx.empresa.findUniqueOrThrow({
          where: { id: empresaId },
          select: { cnpj: true },
        });
        const contratado = cteContratado(empresaId, cnpj);
        const doPeriodo = await tx.documentoRecebido.findMany({
          where: {
            ...contratado,
            dtEmissao: periodo,
            // Frete de compra é custo da mercadoria, não da venda: só entra
            // quando pedido (usuário, 16/12/2026).
            ...(papel === 'todos'
              ? {}
              : papel === 'compra'
                ? { papelFrete: 'compra' }
                : { OR: [{ papelFrete: null }, { papelFrete: 'venda' }] }),
            NOT: { situacao: 'ignorado' },
          },
          select: SELECT_CTE,
          orderBy: [{ dtEmissao: 'desc' }, { numero: 'desc' }],
        });
        const chaves = [
          ...new Set(doPeriodo.flatMap((c) => c.documentosReferenciados)),
        ];
        const notas = await this.notas(tx, empresaId, chaves);
        if (papel !== 'venda')
          await this.notasDeCompra(
            tx,
            empresaId,
            chaves.filter((k) => !notas.has(k)),
            notas,
          );
        const todos = montarCtes(
          await this.completarCarga(tx, empresaId, doPeriodo),
          notas,
          (k) => notaDaChave(k).numero,
          await this.repetidos(tx, empresaId, contratado, chaves),
        );
        const daEscolhida = (l: { transportadoraChave: string }) =>
          !query.transportadora ||
          l.transportadoraChave === query.transportadora;
        const ctes = todos.filter(daEscolhida);
        const { vlrNotas, percFrete } = baseDoPercentual(ctes, notas);
        return {
          ctes,
          transportadoras: porTransportadora(todos, notas),
          clientes: porCliente(ctes, notas),
          meses: porMes(ctes, notas),
          semCte:
            papel === 'compra'
              ? []
              : (await this.semCte(tx, empresaId, periodo, hoje)).filter(
                  daEscolhida,
                ),
          vlrFrete: ctes.reduce((s, c) => s + c.vlrFrete, 0),
          vlrNotas,
          percFrete,
        };
      },
      { timeout: 30_000 },
    );
  }

  /**
   * CT-e que chegou antes das colunas da carga: lê do XML guardado e grava, uma
   * vez. Só volta a ser lido o que não declara carga (complemento).
   */
  private async completarCarga<
    T extends { id: string; temXml: boolean } & CargaLida,
  >(tx: TenantTx, empresaId: string, ctes: T[]): Promise<T[]> {
    const faltam = ctes.filter(
      (c) =>
        c.temXml &&
        c.pesoKg === null &&
        c.volumes === null &&
        c.cubagemM3 === null,
    );
    const lidas = new Map<string, CargaLida>();
    for (let i = 0; i < faltam.length; i += LOTE_XML) {
      const xmls = await tx.documentoRecebidoXml.findMany({
        where: {
          empresaId,
          documentoId: { in: faltam.slice(i, i + LOTE_XML).map((c) => c.id) },
        },
        select: { documentoId: true, conteudo: true },
      });
      for (const x of xmls) {
        try {
          const { carga } = lerDocumentoFiscal(x.conteudo);
          if (Object.values(carga).some((v) => v !== null))
            lidas.set(x.documentoId, carga);
        } catch {
          // XML ilegível fica sem carga: um arquivo ruim não derruba a tela.
        }
      }
    }
    if (!lidas.size) return ctes;
    const linhas = JSON.stringify(
      [...lidas].map(([id, carga]) => ({ id, ...carga })),
    );
    await tx.$executeRaw`
      UPDATE "documentos_recebidos" d
      SET "pesoKg" = v."pesoKg", "volumes" = v."volumes", "cubagemM3" = v."cubagemM3"
      FROM jsonb_to_recordset(${linhas}::jsonb)
        AS v("id" text, "pesoKg" float8, "volumes" float8, "cubagemM3" float8)
      WHERE d."id" = v."id" AND d."empresaId" = ${empresaId}`;
    return ctes.map((c) => ({ ...c, ...lidas.get(c.id) }));
  }

  private async notas(tx: TenantTx, empresaId: string, chaves: string[]) {
    const linhas = chaves.length
      ? await tx.notaSaida.findMany({
          where: { empresaId, deletedAt: null, chaveNfe: { in: chaves } },
          select: {
            id: true,
            numero: true,
            chaveNfe: true,
            vlrBruto: true,
            cliente: { select: PARCEIRO },
            fornecedor: { select: PARCEIRO },
          },
        })
      : [];
    return new Map(
      linhas.map((n): [string, FreteNota] => [
        n.chaveNfe!,
        {
          id: n.id,
          numero: n.numero,
          valor: n.vlrBruto,
          parceiro: parceiroDe(n),
        },
      ]),
    );
  }

  /**
   * As NF-e de compra dos CT-e: o documento na Central e, sem ele, a nota de
   * entrada do ERP. Completa o mesmo mapa das notas de saída.
   */
  private async notasDeCompra(
    tx: TenantTx,
    empresaId: string,
    chaves: string[],
    notas: Map<string, FreteNota>,
  ) {
    if (!chaves.length) return;
    const entradas = await tx.notaEntrada.findMany({
      where: { empresaId, deletedAt: null, chaveNfe: { in: chaves } },
      select: {
        chaveNfe: true,
        vlrBruto: true,
        cliente: { select: PARCEIRO },
        fornecedor: { select: PARCEIRO },
      },
    });
    for (const n of entradas)
      notas.set(n.chaveNfe!, {
        numero: notaDaChave(n.chaveNfe!).numero,
        id: null,
        valor: n.vlrBruto,
        parceiro: parceiroDe(n),
      });
    const documentos = await tx.documentoRecebido.findMany({
      where: { empresaId, deletedAt: null, chave: { in: chaves } },
      select: {
        id: true,
        chave: true,
        valorTotal: true,
        emitenteNome: true,
        emitenteUf: true,
        cliente: { select: PARCEIRO },
        fornecedor: { select: PARCEIRO },
      },
    });
    for (const d of documentos)
      notas.set(d.chave, {
        numero: notaDaChave(d.chave).numero,
        id: null,
        documentoId: d.id,
        valor: d.valorTotal,
        parceiro:
          parceiroDe(d) ??
          notas.get(d.chave)?.parceiro ??
          (d.emitenteNome
            ? {
                id: null,
                codigoErp: null,
                nome: d.emitenteNome,
                municipio: null,
                uf: d.emitenteUf,
              }
            : null),
      });
  }

  /** O par pode estar fora do período: procura pelas notas, não pela data. */
  private async repetidos(
    tx: TenantTx,
    empresaId: string,
    contratado: Prisma.DocumentoRecebidoWhereInput,
    chaves: string[],
  ) {
    if (!chaves.length) return new Map<string, string[]>();
    const todos = await tx.documentoRecebido.findMany({
      where: { ...contratado, documentosReferenciados: { hasSome: chaves } },
      select: SELECT_CTE,
    });
    const suspeitos = [...acharRepetidos(todos).keys()];
    if (!suspeitos.length) return new Map<string, string[]>();
    // tpCTe 0 é o normal; complemento, anulação e substituto repetem a nota
    // de propósito. Só o XML diz qual é.
    // Procurado no banco, para não trazer os arquivos à memória.
    const fora = await tx.$queryRaw<{ documentoId: string }[]>`
      SELECT "documentoId" FROM "documento_recebido_xml"
      WHERE "empresaId" = ${empresaId}
        AND "documentoId" IN (${Prisma.join(suspeitos)})
        AND "conteudo" ~ '<tpCTe>[[:space:]]*[1-9]'`;
    return acharRepetidos(todos, new Set(fora.map((f) => f.documentoId)));
  }

  /**
   * Frete por conta do emitente (modFrete 0) e transportadora na nota: o CT-e
   * tem de existir. Com frete do cliente ou de terceiros, quem paga é outro.
   */
  private async semCte(
    tx: TenantTx,
    empresaId: string,
    periodo: { gte: Date; lte: Date },
    hoje: string,
  ): Promise<FreteNotaSemCte[]> {
    const notas = await tx.notaSaida.findMany({
      where: {
        empresaId,
        deletedAt: null,
        ativo: true,
        dtEmissao: periodo,
        modalidadeFrete: '0',
        entregaSituacao: { in: [...ENTREGA_EM_ABERTO, 'entregue'] },
        OR: [{ situacaoNfe: null }, { situacaoNfe: 'autorizada' }],
      },
      select: {
        id: true,
        numero: true,
        serie: true,
        dtEmissao: true,
        chaveNfe: true,
        vlrBruto: true,
        transportadoraNome: true,
        transportadoraDocumento: true,
        cliente: { select: PARCEIRO },
        fornecedor: { select: PARCEIRO },
      },
      orderBy: [{ dtEmissao: 'asc' }, { numero: 'asc' }],
    });
    const chaves = notas.flatMap((n) => n.chaveNfe ?? []);
    const comCte = new Set(
      chaves.length
        ? (
            await tx.documentoRecebido.findMany({
              where: {
                empresaId,
                deletedAt: null,
                modelo: '57',
                documentosReferenciados: { hasSome: chaves },
                OR: [{ situacaoSefaz: null }, { situacaoSefaz: 'autorizada' }],
              },
              select: { documentosReferenciados: true },
            })
          ).flatMap((c) => c.documentosReferenciados)
        : [],
    );
    return notas
      .filter((n) => !n.chaveNfe || !comCte.has(n.chaveNfe))
      .map((n) => {
        const dtEmissao = n.dtEmissao!.toISOString().slice(0, 10);
        return {
          notaId: n.id,
          numero: n.numero,
          serie: n.serie,
          dtEmissao,
          dias: diasEntre(dtEmissao, hoje),
          parceiro: parceiroDe(n),
          transportadoraChave: chaveTransportadora(
            n.transportadoraDocumento,
            n.transportadoraNome,
          ),
          transportadoraNome: n.transportadoraNome ?? 'Sem nome',
          vlrNota: n.vlrBruto,
        };
      });
  }
}
