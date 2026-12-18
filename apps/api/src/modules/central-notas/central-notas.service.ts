import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type {
  DocumentoRecebido,
  DocumentoRecebidoAtencao,
  DocumentoRecebidoClassificacao,
  DocumentoRecebidoGrupo,
  DocumentoRecebidoLoteResultado,
  DocumentoRecebidoModelo,
  DocumentoRecebidoQuery,
  DocumentoRecebidoResumo,
  DocumentoRecebidoUploadResultado,
  FaturaFrete,
  IntegracaoDocumentoRecebidoResultado,
  IntegracaoDocumentoRecebidoResumo,
  IntegracaoDocumentoRecebidoXml,
} from '@plataforma/contracts';
import {
  Prisma,
  PrismaService,
  type TenantTx,
} from '../../common/prisma/prisma.service';
import {
  buildPaginatedResult,
  paginationToSkipTake,
} from '../../common/pagination/paginate';
import { notaNoErp } from './nota-no-erp';
import { notasDoCte } from './notas-do-cte';
import { juntarNumPdf } from '../notas-saida/danfe-pdf';
import { desenhoDoDocumento, municipiosDosImpressos } from './impresso';
import { NfeXmlInvalidoError } from '../notas-saida/nfe-xml';
import {
  type DocumentoLido,
  ehContraEmpresa,
  lerDocumentoFiscal,
  papelDoFrete,
} from './documento-xml';
import { religarNotaEntrada } from './religar-nota-entrada';
import { dadosDaChave, type ResumoNfe } from './sefaz/distribuicao-dfe';

/** Quem grava o que vem da coleta na SEFAZ (createdBy/updatedBy). */
export const AUTOR_SEFAZ = 'sefaz';
const MOTIVO_ANTES_DATA_INICIAL =
  'Emitido antes da data inicial da busca na SEFAZ (parâmetro SEFAZ_DFE_DATA_INICIAL): a plataforma não pede o XML completo. Envie o XML pela tela ou aguarde o ERP.';
const MOTIVO_AGUARDANDO_CIENCIA =
  'A SEFAZ entregou o resumo; o XML completo vem depois da Ciência da Operação, que a plataforma registra sozinha.';

const INCLUDE = {
  fornecedor: {
    select: {
      id: true,
      codigoErp: true,
      razaoSocial: true,
      situacaoErp: true,
      erroErp: true,
    },
  },
  cliente: { select: { id: true, codigoErp: true, razaoSocial: true } },
  notaEntrada: {
    select: { id: true, numero: true, serie: true, classificacao: true },
  },
} as const;
type Linha = Prisma.DocumentoRecebidoGetPayload<{ include: typeof INCLUDE }>;

export const CANCELADO = ['cancelada', 'substituida', 'denegada'];
const VALIDO: Prisma.DocumentoRecebidoWhereInput = {
  OR: [{ situacaoSefaz: null }, { situacaoSefaz: 'autorizada' }],
};

/**
 * A NF-e que está no ERP só como pré-nota: ainda não é lançada (usuário,
 * 15/12/2026). Frete e serviço não têm pré-nota.
 */
const PRE_NOTA: Prisma.DocumentoRecebidoWhereInput = {
  modelo: '55',
  notaEntrada: { classificacao: 'pre_nota' },
};

/**
 * Grupo do acompanhamento como filtro. A precedência é a da tela: cancelado
 * vence tudo (inclusive o ignorado), depois ignorado, depois lançado.
 */
export function filtroDoGrupo(
  grupo: DocumentoRecebidoGrupo,
): Prisma.DocumentoRecebidoWhereInput {
  switch (grupo) {
    case 'cancelado':
      return { situacaoSefaz: { in: CANCELADO } };
    case 'ignorado':
      return { AND: [VALIDO, { situacao: 'ignorado' }] };
    case 'lancado':
      return {
        AND: [
          VALIDO,
          { situacao: { not: 'ignorado' } },
          { notaEntradaId: { not: null } },
          // Sem a classificação (integração antiga) vale como lançada. Por
          // extenso, e não com NOT: no SQL, null não passa no "diferente de".
          {
            OR: [
              { modelo: { not: '55' } },
              { notaEntrada: { classificacao: null } },
              { notaEntrada: { classificacao: 'classificada' } },
            ],
          },
        ],
      };
    case 'nao_lancado':
      return {
        AND: [
          VALIDO,
          { situacao: { not: 'ignorado' } },
          { OR: [{ notaEntradaId: null }, PRE_NOTA] },
        ],
      };
  }
}

/** Meia-noite UTC de hoje menos `dias` — a mesma base de `idade()`. */
function diasAtras(dias: number, hoje = new Date()): Date {
  return new Date(
    Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate()) -
      dias * UM_DIA,
  );
}

/**
 * Filtro de cada cartão do painel. As faixas de idade seguem `idade()`:
 * até 7 dias = emissão a partir de hoje − 7; acima de 30 = antes de hoje − 30.
 */
function filtroDaAtencao(
  atencao: DocumentoRecebidoAtencao,
): Prisma.DocumentoRecebidoWhereInput {
  switch (atencao) {
    case 'ate_7':
      return {
        AND: [
          filtroDoGrupo('nao_lancado'),
          { dtEmissao: { gte: diasAtras(7) } },
        ],
      };
    case 'de_8_a_30':
      return {
        AND: [
          filtroDoGrupo('nao_lancado'),
          { dtEmissao: { gte: diasAtras(30), lt: diasAtras(7) } },
        ],
      };
    case 'acima_30':
      return {
        AND: [
          filtroDoGrupo('nao_lancado'),
          { dtEmissao: { lt: diasAtras(30) } },
        ],
      };
    case 'ciencia_erro':
      return { manifestacao: 'erro' };
    case 'sem_xml':
      return {
        AND: [
          filtroDoGrupo('nao_lancado'),
          { temXml: false, notaEntradaId: null },
        ],
      };
    case 'cancelado_lancado':
      return {
        AND: [filtroDoGrupo('cancelado'), { notaEntradaId: { not: null } }],
      };
    case 'pre_nota':
      return { AND: [filtroDoGrupo('nao_lancado'), PRE_NOTA] };
    // Falta mandar: nunca foi ou deu erro. Fora o que já está na fila, a
    // pré-nota, o que veio do ERP e o que não vai por aqui (CT-e OS e frete de compra).
    case 'nao_enviado_erp':
      return {
        AND: [
          filtroDoGrupo('nao_lancado'),
          { notaEntradaId: null },
          { origem: { not: 'erp' }, modelo: { in: ['55', '57'] } },
          { OR: [{ envioErp: null }, { envioErp: 'erro' }] },
          { OR: [{ papelFrete: null }, { papelFrete: { not: 'compra' } }] },
        ],
      };
  }
}

export function grupoDe(r: {
  modelo: string;
  situacaoSefaz: string | null;
  situacao: string;
  notaEntrada: { classificacao: string | null } | null;
}): DocumentoRecebidoGrupo {
  if (r.situacaoSefaz && CANCELADO.includes(r.situacaoSefaz))
    return 'cancelado';
  if (r.situacao === 'ignorado') return 'ignorado';
  if (!r.notaEntrada) return 'nao_lancado';
  return r.modelo === '55' && r.notaEntrada.classificacao === 'pre_nota'
    ? 'nao_lancado'
    : 'lancado';
}

const dia = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const UM_DIA = 24 * 60 * 60 * 1000;

function idade(d: Date | null, hoje = new Date()): number | null {
  if (!d) return null;
  const hojeUtc = Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  return Math.max(0, Math.floor((hojeUtc - d.getTime()) / UM_DIA));
}

const participante = (
  p: {
    id: string;
    codigoErp: string | null;
    razaoSocial: string;
    situacaoErp?: string;
    erroErp?: string | null;
  } | null,
) =>
  p
    ? {
        id: p.id,
        codigoErp: p.codigoErp,
        nome: p.razaoSocial,
        ...(p.situacaoErp
          ? {
              situacaoErp: p.situacaoErp as
                'sincronizada' | 'pendente' | 'erro',
              erroErp: p.erroErp ?? null,
            }
          : {}),
      }
    : null;

function paraTela(r: Linha): DocumentoRecebido {
  return {
    id: r.id,
    chave: r.chave,
    modelo: r.modelo as DocumentoRecebido['modelo'],
    numero: r.numero,
    serie: r.serie,
    dtEmissao: dia(r.dtEmissao),
    idadeDias: idade(r.dtEmissao),
    emitenteDocumento: r.emitenteDocumento,
    emitenteNome: r.emitenteNome,
    emitenteUf: r.emitenteUf,
    fornecedor: participante(r.fornecedor),
    cliente: participante(r.cliente),
    destinatarioDocumento: r.destinatarioDocumento,
    destinatarioNome: r.destinatarioNome,
    naturezaOperacao: r.naturezaOperacao,
    cfop: r.cfop,
    valorTotal: r.valorTotal,
    protocolo: r.protocolo,
    situacaoSefaz: r.situacaoSefaz as DocumentoRecebido['situacaoSefaz'],
    grupo: grupoDe(r),
    motivoIgnorado: r.motivoIgnorado,
    origem: r.origem as DocumentoRecebido['origem'],
    temXml: r.temXml,
    motivoSemXml: r.motivoSemXml,
    manifestacao: r.manifestacao as DocumentoRecebido['manifestacao'],
    manifestacaoEm: r.manifestacaoEm?.toISOString() ?? null,
    manifestacaoErro: r.manifestacaoErro,
    papelFrete: r.papelFrete as DocumentoRecebido['papelFrete'],
    envioErp: r.envioErp as DocumentoRecebido['envioErp'],
    envioErpEm: r.envioErpEm?.toISOString() ?? null,
    envioErpMensagem: r.envioErpMensagem,
    notaEntrada: r.notaEntrada && {
      ...r.notaEntrada,
      // Frete e serviço não têm pré-nota para classificar.
      classificacao: (r.modelo === '55'
        ? r.notaEntrada.classificacao
        : null) as DocumentoRecebidoClassificacao | null,
    },
    createdAt: r.createdAt.toISOString(),
  };
}

/**
 * XML vem em UTF-8 quase sempre; o prólogo diz quando não (alguns emissores
 * ainda gravam ISO-8859-1).
 */
export function decodificarXml(buffer: Buffer): string {
  const prologo = buffer.subarray(0, 200).toString('latin1');
  const latin = /encoding\s*=\s*["'](iso-8859-1|latin1|windows-1252)["']/i.test(
    prologo,
  );
  return buffer.toString(latin ? 'latin1' : 'utf8').replace(/^\uFEFF/, '');
}

/**
 * Participante pelo CNPJ do emitente: fornecedor; não havendo, cliente
 * (devolução de venda). Cadastro em mais de uma loja: a primeira serve para
 * mostrar — a amarração é por fornecedor.
 */
async function participantePorDocumento(
  tx: TenantTx,
  empresaId: string,
  doc: string | null,
): Promise<{ fornecedorId: string | null; clienteId: string | null }> {
  if (!doc) return { fornecedorId: null, clienteId: null };
  const f = await tx.fornecedor.findFirst({
    where: { empresaId, cnpjCpf: doc, deletedAt: null },
    select: { id: true },
    orderBy: { createdAt: 'asc' },
  });
  if (f) return { fornecedorId: f.id, clienteId: null };
  const c = await tx.cliente.findFirst({
    where: { empresaId, cnpjCpf: doc, deletedAt: null },
    select: { id: true },
    orderBy: { createdAt: 'asc' },
  });
  return { fornecedorId: null, clienteId: c?.id ?? null };
}

const SORT_FIELDS = new Set([
  'dtEmissao',
  'numero',
  'valorTotal',
  'emitenteNome',
  'createdAt',
]);

/** Central de Notas: documentos fiscais recebidos (fase 2). */
/** O que a impressão (DANFE/DACTE) precisa do documento. */
const IMPRESSO_SELECT = {
  modelo: true,
  situacaoSefaz: true,
  xml: { select: { conteudo: true } },
} satisfies Prisma.DocumentoRecebidoSelect;

@Injectable()
export class CentralNotasService {
  private readonly logger = new Logger(CentralNotasService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * NF-e com participante cadastrado, separadas pela amarração dos itens:
   * `falta` = algum item sem amarração ativa com o nosso produto; `pronto` =
   * XML completo, ao menos um item e todos amarrados. A amarração é a mesma
   * do detalhe: SA5 do fornecedor, ou SA7 do cliente na devolução.
   */
  private async idsPorAmarracao(
    tx: TenantTx,
    empresaId: string,
    tipo: 'falta' | 'pronto',
  ): Promise<string[]> {
    const itemSemAmarracao = Prisma.sql`
      EXISTS (SELECT 1 FROM "documentos_recebidos_itens" i
               WHERE i."documentoId" = dr."id"
                 AND NOT EXISTS (
                   SELECT 1 FROM "amarracoes_produto" a
                    WHERE a."empresaId" = dr."empresaId"
                      AND a."deletedAt" IS NULL
                      AND a."ativo"
                      AND a."codigoParceiro" = i."codigo"
                      AND ((dr."fornecedorId" IS NOT NULL AND a."tipo" = 'fornecedor' AND a."fornecedorId" = dr."fornecedorId")
                        OR (dr."fornecedorId" IS NULL AND a."tipo" = 'cliente' AND a."clienteId" = dr."clienteId"))))`;
    const condicao =
      tipo === 'falta'
        ? itemSemAmarracao
        : Prisma.sql`dr."temXml"
            AND EXISTS (SELECT 1 FROM "documentos_recebidos_itens" i WHERE i."documentoId" = dr."id")
            AND NOT ${itemSemAmarracao}`;
    const linhas = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT dr."id" FROM "documentos_recebidos" dr
       WHERE dr."empresaId" = ${empresaId}
         AND dr."deletedAt" IS NULL
         AND dr."modelo" = '55'
         AND (dr."fornecedorId" IS NOT NULL OR dr."clienteId" IS NOT NULL)
         AND ${condicao}`);
    return linhas.map((l) => l.id);
  }

  private async filtros(
    tx: TenantTx,
    empresaId: string,
    query: Omit<DocumentoRecebidoQuery, 'page' | 'pageSize' | 'sortOrder'>,
    comModelo = true,
  ) {
    const and: Prisma.DocumentoRecebidoWhereInput[] = [
      { empresaId, deletedAt: null },
    ];
    if (query.modelo && comModelo) and.push({ modelo: query.modelo });
    if (query.papelFrete && comModelo)
      and.push({ modelo: '57', papelFrete: query.papelFrete });
    if (query.fornecedorId) and.push({ fornecedorId: query.fornecedorId });
    if (query.origem) and.push({ origem: query.origem });
    if (query.xml) and.push({ temXml: query.xml === 'com' });
    if (query.uf) and.push({ emitenteUf: query.uf });
    if (query.valorDe !== undefined)
      and.push({ valorTotal: { gte: query.valorDe } });
    if (query.valorAte !== undefined)
      and.push({ valorTotal: { lte: query.valorAte } });
    // Chegada à Central: o dia inteiro no fuso de Brasília (UTC-3).
    if (query.recebidoDe)
      and.push({
        createdAt: { gte: new Date(`${query.recebidoDe}T00:00:00-03:00`) },
      });
    if (query.recebidoAte)
      and.push({
        createdAt: {
          lt: new Date(
            new Date(`${query.recebidoAte}T00:00:00-03:00`).getTime() + UM_DIA,
          ),
        },
      });
    switch (query.lancamento) {
      case 'sem_fornecedor':
        and.push({ fornecedorId: null, clienteId: null });
        break;
      case 'com_pedido':
        and.push({ itens: { some: { pedidoNumero: { not: null } } } });
        break;
      case 'falta_amarrar':
      case 'pronto':
        and.push({
          id: {
            in: await this.idsPorAmarracao(
              tx,
              empresaId,
              query.lancamento === 'pronto' ? 'pronto' : 'falta',
            ),
          },
        });
        break;
    }
    if (query.emissaoDe)
      and.push({
        dtEmissao: { gte: new Date(`${query.emissaoDe}T00:00:00Z`) },
      });
    if (query.emissaoAte)
      and.push({
        dtEmissao: { lte: new Date(`${query.emissaoAte}T00:00:00Z`) },
      });
    if (query.search) {
      const termo = query.search.trim();
      const digitos = termo.replace(/\D/g, '');
      and.push({
        OR: [
          { emitenteNome: { contains: termo, mode: 'insensitive' } },
          { numero: { contains: termo } },
          { naturezaOperacao: { contains: termo, mode: 'insensitive' } },
          // Pelos itens do XML: código ou descrição no fornecedor, EAN, NCM.
          {
            itens: {
              some: {
                OR: [
                  { codigo: { equals: termo, mode: 'insensitive' } },
                  { descricao: { contains: termo, mode: 'insensitive' } },
                  ...(digitos.length >= 4 && digitos === termo
                    ? [{ ean: digitos }, { ncm: { startsWith: digitos } }]
                    : []),
                ],
              },
            },
          },
          ...(digitos.length >= 4
            ? [
                { chave: { contains: digitos } },
                { emitenteDocumento: { contains: digitos } },
              ]
            : []),
        ],
      });
    }
    return and;
  }

  listar(empresaId: string, query: DocumentoRecebidoQuery) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const and = await this.filtros(tx, empresaId, query);
      if (query.grupo) and.push(filtroDoGrupo(query.grupo));
      if (query.atencao) and.push(filtroDaAtencao(query.atencao));
      const where: Prisma.DocumentoRecebidoWhereInput = { AND: and };
      // Sem ordenação escolhida, a menor emissão primeiro (a mais velha é a
      // mais grave); no mesmo dia, NF-e antes de CT-e. Separar por modelo antes
      // da data fazia a lista parecer fora de ordem (usuário, 15/12/2026).
      const orderBy: Prisma.DocumentoRecebidoOrderByWithRelationInput[] =
        query.sortBy && SORT_FIELDS.has(query.sortBy)
          ? [
              { [query.sortBy]: query.sortOrder ?? 'asc' },
              { modelo: 'asc' },
              { numero: 'asc' },
            ]
          : [{ dtEmissao: 'asc' }, { modelo: 'asc' }, { numero: 'asc' }];
      const [rows, total] = await Promise.all([
        tx.documentoRecebido.findMany({
          where,
          include: INCLUDE,
          orderBy: [...orderBy, { id: 'asc' }],
          ...paginationToSkipTake(query),
        }),
        tx.documentoRecebido.count({ where }),
      ]);
      return buildPaginatedResult(rows.map(paraTela), total, query);
    });
  }

  /**
   * Contadores e painel. Os cartões respeitam a busca e os filtros (modelo
   * inclusive); a contagem por modelo — as abas NF-e / CT-e — ignora o
   * modelo escolhido e segue o grupo pedido.
   */
  resumo(
    empresaId: string,
    query: DocumentoRecebidoQuery,
  ): Promise<DocumentoRecebidoResumo> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const base = await this.filtros(tx, empresaId, query);
      const somar = (extra: Prisma.DocumentoRecebidoWhereInput) =>
        tx.documentoRecebido.aggregate({
          where: { AND: [...base, extra] },
          _count: { _all: true },
          _sum: { valorTotal: true },
        });
      const contar = (extra: Prisma.DocumentoRecebidoWhereInput) =>
        tx.documentoRecebido.count({ where: { AND: [...base, extra] } });
      const cv = (a: Awaited<ReturnType<typeof somar>>) => ({
        quantidade: a._count._all,
        valor: a._sum.valorTotal ?? 0,
      });

      const grupos: DocumentoRecebidoGrupo[] = [
        'nao_lancado',
        'lancado',
        'cancelado',
        'ignorado',
      ];
      const somas = await Promise.all(
        grupos.map((grupo) => somar(filtroDoGrupo(grupo))),
      );
      const [
        canceladosLancados,
        ate7,
        de8a30,
        acima30,
        semXml,
        naoEnviadosErp,
        preNota,
        cienciaPendentes,
        cienciaErros,
      ] = await Promise.all([
        contar(filtroDaAtencao('cancelado_lancado')),
        somar(filtroDaAtencao('ate_7')),
        somar(filtroDaAtencao('de_8_a_30')),
        somar(filtroDaAtencao('acima_30')),
        contar(filtroDaAtencao('sem_xml')),
        contar(filtroDaAtencao('nao_enviado_erp')),
        somar(filtroDaAtencao('pre_nota')),
        contar({ manifestacao: 'pendente' }),
        contar(filtroDaAtencao('ciencia_erro')),
      ]);

      const semModelo = await this.filtros(tx, empresaId, query, false);
      if (query.grupo) semModelo.push(filtroDoGrupo(query.grupo));
      if (query.atencao) semModelo.push(filtroDaAtencao(query.atencao));
      const porModelo = await tx.documentoRecebido.groupBy({
        by: ['modelo'],
        where: { AND: semModelo },
        _count: { _all: true },
      });
      const porPapel = await tx.documentoRecebido.groupBy({
        by: ['papelFrete'],
        where: { AND: [...semModelo, { modelo: '57' }] },
        _count: { _all: true },
      });
      const cteDe = (papel: 'compra' | 'venda') =>
        porPapel.find((p) => p.papelFrete === papel)?._count._all ?? 0;

      return {
        grupos: grupos.map((grupo, i) => ({ grupo, ...cv(somas[i]) })),
        canceladosLancados,
        idade: { ate7: cv(ate7), de8a30: cv(de8a30), acima30: cv(acima30) },
        ciencia: { pendentes: cienciaPendentes, erros: cienciaErros },
        semXml,
        naoEnviadosErp,
        preNota: cv(preNota),
        porModelo: porModelo.map((m) => ({
          modelo: m.modelo as DocumentoRecebidoModelo,
          quantidade: m._count._all,
        })),
        cte: { compra: cteDe('compra'), venda: cteDe('venda') },
      };
    });
  }

  detalhar(empresaId: string, id: string): Promise<DocumentoRecebido> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const r = await tx.documentoRecebido.findFirst({
        where: { id, empresaId, deletedAt: null },
        include: {
          ...INCLUDE,
          itens: { orderBy: { numeroItem: 'asc' } },
          xml: { select: { conteudo: true } },
        },
      });
      if (!r) throw new NotFoundException('Documento não encontrado');

      // O nosso produto pela amarração do participante: SA5 na compra, SA7
      // na devolução (o emitente é cliente).
      const codigos = [
        ...new Set(
          r.itens.map((i) => i.codigo).filter((c): c is string => !!c),
        ),
      ];
      const amarracoes =
        codigos.length && (r.fornecedorId || r.clienteId)
          ? await tx.amarracaoProduto.findMany({
              where: {
                empresaId,
                deletedAt: null,
                ativo: true,
                codigoParceiro: { in: codigos },
                ...(r.fornecedorId
                  ? { tipo: 'fornecedor', fornecedorId: r.fornecedorId }
                  : { tipo: 'cliente', clienteId: r.clienteId }),
              },
              include: {
                produto: {
                  select: {
                    id: true,
                    codigoErp: true,
                    descricao: true,
                    unidade: true,
                  },
                },
              },
            })
          : [];
      const porCodigo = new Map(
        amarracoes.map((a) => [a.codigoParceiro, a.produto]),
      );

      // Partes do CT-e, duplicatas e observação: relidas do XML, que já está aqui.
      let lido: DocumentoLido | null = null;
      if (r.xml) {
        try {
          lido = lerDocumentoFiscal(r.xml.conteudo);
        } catch {
          lido = null;
        }
      }

      return {
        ...paraTela(r),
        detalhe: {
          valorProdutos: r.valorProdutos,
          valorDesconto: r.valorDesconto,
          valorFrete: r.valorFrete,
          valorIcms: r.valorIcms,
          valorIcmsSt: r.valorIcmsSt,
          valorIpi: r.valorIpi,
          faturaFrete: r.faturaFrete as FaturaFrete | null,
          itens: r.itens.map((i) => ({
            id: i.id,
            numeroItem: i.numeroItem,
            codigo: i.codigo,
            descricao: i.descricao,
            ean: i.ean,
            ncm: i.ncm,
            cfop: i.cfop,
            cst: i.cst,
            unidade: i.unidade,
            quantidade: i.quantidade,
            valorUnitario: i.valorUnitario,
            valorTotal: i.valorTotal,
            valorDesconto: i.valorDesconto,
            valorIcms: i.valorIcms,
            valorIcmsSt: i.valorIcmsSt,
            valorIpi: i.valorIpi,
            pedidoNumero: i.pedidoNumero,
            pedidoItem: i.pedidoItem,
            produto: (i.codigo && porCodigo.get(i.codigo)) || null,
          })),
          partes: lido?.partes ?? [],
          notasTransportadas: await notasDoCte(
            tx,
            empresaId,
            r.documentosReferenciados,
          ),
          duplicatas: lido?.duplicatas ?? [],
          servico: lido?.servico ?? null,
          informacoesComplementares: lido?.informacoesComplementares ?? null,
          notaErp: await notaNoErp(tx, empresaId, r.notaEntradaId),
        },
      };
    });
  }

  /** As NF-e que o CT-e transporta; nulo quando o documento não é CT-e. */
  async notasDoCteDe(empresaId: string, id: string) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const doc = await tx.documentoRecebido.findFirst({
        where: { id, empresaId, deletedAt: null, modelo: { in: ['57', '67'] } },
        select: { documentosReferenciados: true },
      });
      return doc
        ? notasDoCte(tx, empresaId, doc.documentosReferenciados)
        : null;
    });
  }

  async xml(
    empresaId: string,
    id: string,
  ): Promise<{ nome: string; conteudo: string }> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const r = await tx.documentoRecebido.findFirst({
        where: { id, empresaId, deletedAt: null },
        select: { chave: true, xml: { select: { conteudo: true } } },
      });
      if (!r?.xml)
        throw new NotFoundException('XML não disponível para este documento');
      return { nome: `${r.chave}.xml`, conteudo: r.xml.conteudo };
    });
  }

  /**
   * DANFE, DACTE ou DANFSe do XML recebido, para ver na tela — sem logo da
   * empresa (o documento é do fornecedor ou da transportadora).
   */
  async impresso(
    empresaId: string,
    id: string,
  ): Promise<{ nome: string; conteudo: Buffer }> {
    const doc = await this.prisma.withTenant(empresaId, (tx) =>
      tx.documentoRecebido.findFirst({
        where: { id, empresaId, deletedAt: null },
        select: { ...IMPRESSO_SELECT, numero: true, chave: true },
      }),
    );
    if (!doc) throw new NotFoundException('Documento não encontrado');
    if (!doc.xml) {
      throw new NotFoundException('XML não disponível para este documento');
    }
    try {
      const tipo = { '55': 'danfe', NFSE: 'danfse' }[doc.modelo] ?? 'dacte';
      const municipios = await municipiosDosImpressos(this.prisma, [doc]);
      return {
        nome: `${tipo}-${doc.numero ?? doc.chave}.pdf`,
        conteudo: await juntarNumPdf([desenhoDoDocumento(doc, municipios)!]),
      };
    } catch (erro) {
      if (erro instanceof NfeXmlInvalidoError) {
        throw new ConflictException(
          `O XML deste documento não pôde ser impresso: ${erro.message}`,
        );
      }
      throw erro;
    }
  }

  /** Upload: cada arquivo é tratado sozinho — um XML ruim não derruba os outros. */
  async receberArquivos(
    empresaId: string,
    usuarioId: string,
    arquivos: { originalname: string; buffer: Buffer }[],
  ): Promise<DocumentoRecebidoUploadResultado[]> {
    const resultados: DocumentoRecebidoUploadResultado[] = [];
    for (const arquivo of arquivos) {
      const nome = arquivo.originalname;
      try {
        const conteudo = decodificarXml(arquivo.buffer);
        const lido = lerDocumentoFiscal(conteudo);
        resultados.push({
          arquivo: nome,
          ...(await this.gravar(
            empresaId,
            lido,
            conteudo,
            'upload',
            usuarioId,
          )),
        });
      } catch (e) {
        // XML ruim é problema do arquivo, e a mensagem é para quem enviou.
        // Outra falha (banco) vai para o log; o relatório dos demais segue.
        const doArquivo = e instanceof NfeXmlInvalidoError;
        if (!doArquivo)
          this.logger.error(
            `Falha ao gravar ${nome}`,
            e instanceof Error ? e.stack : String(e),
          );
        resultados.push({
          arquivo: nome,
          situacao: 'recusado',
          mensagem: doArquivo
            ? e.message
            : 'Não foi possível gravar o documento. Tente de novo.',
          documentoId: null,
          chave: null,
        });
      }
    }
    return resultados;
  }

  /**
   * Grava um documento lido. Mesma chave já na Central: se faltava o XML
   * (veio só a chave/resumo), completa; senão, não duplica.
   */
  async gravar(
    empresaId: string,
    lido: DocumentoLido,
    conteudo: string,
    origem: 'upload' | 'erp' | 'sefaz' | 'transportadora',
    autor: string,
  ): Promise<Omit<DocumentoRecebidoUploadResultado, 'arquivo'>> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const empresa = await tx.empresa.findUnique({
        where: { id: empresaId },
        select: { cnpj: true },
      });
      const cnpj = (empresa?.cnpj ?? '').replace(/\D/g, '');
      if (!cnpj || !ehContraEmpresa(lido, cnpj)) {
        return {
          situacao: 'recusado' as const,
          mensagem:
            lido.modelo === '55'
              ? 'A empresa não é a destinatária desta NF-e.'
              : lido.modelo === 'NFSE'
                ? 'A empresa não é a tomadora deste serviço.'
                : 'A empresa não é a tomadora deste CT-e.',
          documentoId: null,
          chave: lido.chave,
        };
      }

      const existente = await tx.documentoRecebido.findUnique({
        where: { empresaId_chave: { empresaId, chave: lido.chave } },
        select: {
          id: true,
          temXml: true,
          deletedAt: true,
          situacaoSefaz: true,
        },
      });
      if (existente?.temXml && !existente.deletedAt) {
        return {
          situacao: 'ja_existia' as const,
          mensagem: 'Documento já estava na Central.',
          documentoId: existente.id,
          chave: lido.chave,
        };
      }

      const dados = await this.dadosDoDocumento(tx, empresaId, lido, cnpj);
      // O cancelamento pode chegar da SEFAZ antes do XML completo (que traz
      // só o protocolo de autorização): o cancelado não volta a autorizado.
      if (
        existente?.situacaoSefaz === 'cancelada' ||
        existente?.situacaoSefaz === 'substituida'
      ) {
        dados.situacaoSefaz = existente.situacaoSefaz;
      }
      const itens = lido.itens.map((i) => ({ ...i, empresaId }));
      const xml = {
        empresaId,
        conteudo,
        tamanhoBytes: Buffer.byteLength(conteudo, 'utf8'),
        recebidoPor: autor,
      };

      let documentoId: string;
      if (existente) {
        await tx.documentoRecebidoItem.deleteMany({
          where: { documentoId: existente.id },
        });
        await tx.documentoRecebidoXml.deleteMany({
          where: { documentoId: existente.id },
        });
        await tx.documentoRecebido.update({
          where: { id: existente.id },
          data: {
            ...dados,
            temXml: true,
            motivoSemXml: null,
            deletedAt: null,
            deletedBy: null,
            updatedBy: autor,
            itens: { create: itens },
            xml: { create: xml },
          },
        });
        documentoId = existente.id;
      } else {
        const criado = await tx.documentoRecebido.create({
          data: {
            ...dados,
            empresaId,
            origem,
            temXml: true,
            createdBy: autor,
            updatedBy: autor,
            itens: { create: itens },
            xml: { create: xml },
          },
          select: { id: true },
        });
        documentoId = criado.id;
      }

      await religarNotaEntrada(tx, empresaId, [lido.chave]);
      return {
        situacao: existente ? ('completado' as const) : ('incluido' as const),
        mensagem: existente ? 'XML completado.' : 'Documento incluído.',
        documentoId,
        chave: lido.chave,
      };
    });
  }

  private async dadosDoDocumento(
    tx: TenantTx,
    empresaId: string,
    lido: DocumentoLido,
    cnpjEmpresa: string,
  ) {
    const { fornecedorId, clienteId } = await participantePorDocumento(
      tx,
      empresaId,
      lido.emitente.documento,
    );

    return {
      chave: lido.chave,
      modelo: lido.modelo,
      numero: lido.numero,
      serie: lido.serie,
      dtEmissao: lido.dtEmissao
        ? new Date(`${lido.dtEmissao}T00:00:00Z`)
        : null,
      emitenteDocumento: lido.emitente.documento,
      emitenteNome: lido.emitente.nome,
      emitenteUf: lido.emitente.uf,
      fornecedorId,
      clienteId,
      destinatarioDocumento: lido.destinatario.documento,
      destinatarioNome: lido.destinatario.nome,
      naturezaOperacao: lido.naturezaOperacao,
      tipoNf: lido.tipoNf,
      cfop: lido.cfop,
      valorTotal: lido.valorTotal,
      valorProdutos: lido.valorProdutos,
      valorDesconto: lido.valorDesconto,
      valorFrete: lido.valorFrete,
      valorIcms: lido.valorIcms,
      valorIcmsSt: lido.valorIcmsSt,
      valorIpi: lido.valorIpi,
      protocolo: lido.protocolo,
      situacaoSefaz: lido.situacaoSefaz,
      documentosReferenciados: lido.referenciados,
      papelFrete: papelDoFrete(lido, cnpjEmpresa),
      ...lido.carga,
      ...lido.transporte,
    };
  }

  /**
   * Entrada pelo ERP (`POST /integracao/documentos-recebidos/{chave}/xml`).
   * Erro do documento (XML ilegível, chave que não confere, empresa que não
   * é destinatária/tomadora) vira 409 com o motivo, para a mensagem ficar com
   * erro na fila do ERP.
   */
  async receberDoErp(
    empresaId: string,
    autor: string,
    chave: string,
    input: IntegracaoDocumentoRecebidoXml,
  ): Promise<IntegracaoDocumentoRecebidoResultado> {
    if (!/^\d{44}$/.test(chave)) {
      throw new BadRequestException('A chave de acesso tem 44 dígitos.');
    }
    if (input.resumo) {
      const r = await this.gravarSemXml(empresaId, chave, input.resumo, autor);
      return { chave, ...r };
    }
    const conteudo =
      input.xml ?? decodificarXml(Buffer.from(input.xmlBase64 ?? '', 'base64'));
    let lido: DocumentoLido;
    try {
      lido = lerDocumentoFiscal(conteudo);
    } catch (e) {
      throw new ConflictException(
        e instanceof NfeXmlInvalidoError
          ? e.message
          : 'Não foi possível ler o XML enviado',
      );
    }
    if (lido.chave !== chave) {
      throw new ConflictException(
        `A chave do XML (${lido.chave}) não confere com a da rota.`,
      );
    }
    const r = await this.gravar(empresaId, lido, conteudo, 'erp', autor);
    if (r.situacao === 'recusado') throw new ConflictException(r.mensagem);
    return { chave, situacao: r.situacao, mensagem: r.mensagem };
  }

  /**
   * O ERP conhece o documento (SDS) mas não achou o arquivo: entra só com a
   * chave e o resumo, sem XML, para não sumir do acompanhamento. Se o
   * documento já existe, nada muda — o XML que chegar depois completa.
   */
  gravarSemXml(
    empresaId: string,
    chave: string,
    resumo: IntegracaoDocumentoRecebidoResumo,
    autor: string,
  ): Promise<{ situacao: 'ja_existia' | 'sem_xml'; mensagem: string }> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const existente = await tx.documentoRecebido.findUnique({
        where: { empresaId_chave: { empresaId, chave } },
        select: { id: true, temXml: true },
      });
      if (existente) {
        if (!existente.temXml) {
          await tx.documentoRecebido.update({
            where: { id: existente.id },
            data: { motivoSemXml: resumo.motivo, updatedBy: autor },
          });
        }
        return {
          situacao: 'ja_existia' as const,
          mensagem: 'Documento já estava na Central.',
        };
      }
      const { fornecedorId, clienteId } = await participantePorDocumento(
        tx,
        empresaId,
        resumo.emitenteDocumento ?? null,
      );
      await tx.documentoRecebido.create({
        data: {
          empresaId,
          chave,
          modelo: resumo.modelo,
          numero: resumo.numero ?? null,
          serie: resumo.serie ?? null,
          dtEmissao: resumo.dtEmissao
            ? new Date(`${resumo.dtEmissao}T00:00:00Z`)
            : null,
          emitenteDocumento: resumo.emitenteDocumento ?? null,
          emitenteNome: resumo.emitenteNome ?? null,
          fornecedorId,
          clienteId,
          origem: 'erp',
          temXml: false,
          motivoSemXml: resumo.motivo,
          createdBy: autor,
          updatedBy: autor,
        },
      });
      await religarNotaEntrada(tx, empresaId, [chave]);
      return {
        situacao: 'sem_xml' as const,
        mensagem: 'Documento incluído sem XML.',
      };
    });
  }

  /**
   * Resumo de NF-e vindo da SEFAZ (`resNFe`, fase 3b): o documento entra sem
   * XML e vai para a fila da Ciência da Operação, que libera o XML completo.
   * NF-e cancelada ou denegada entra sem manifestação — a SEFAZ a recusaria.
   * Documento que já está na Central só tem a situação atualizada.
   */
  gravarResumoSefaz(
    empresaId: string,
    cnpjEmpresa: string,
    r: ResumoNfe,
  ): Promise<'incluido' | 'atualizado' | 'ja_existia'> {
    const manifestar = r.situacaoSefaz === 'autorizada';
    return this.prisma.withTenant(empresaId, async (tx) => {
      const existente = await tx.documentoRecebido.findUnique({
        where: { empresaId_chave: { empresaId, chave: r.chave } },
        select: {
          id: true,
          temXml: true,
          manifestacao: true,
          situacaoSefaz: true,
        },
      });
      if (existente) {
        const data: Prisma.DocumentoRecebidoUpdateInput = {};
        if (
          r.situacaoSefaz !== 'autorizada' &&
          existente.situacaoSefaz !== r.situacaoSefaz
        ) {
          data.situacaoSefaz = r.situacaoSefaz;
          if (existente.manifestacao === 'pendente') data.manifestacao = null;
        } else if (
          manifestar &&
          !existente.temXml &&
          existente.manifestacao == null
        ) {
          data.manifestacao = 'pendente';
          data.motivoSemXml = MOTIVO_AGUARDANDO_CIENCIA;
        }
        if (!Object.keys(data).length) return 'ja_existia';
        await tx.documentoRecebido.update({
          where: { id: existente.id },
          data: { ...data, updatedBy: AUTOR_SEFAZ },
        });
        return 'atualizado';
      }

      const { fornecedorId, clienteId } = await participantePorDocumento(
        tx,
        empresaId,
        r.emitenteDocumento,
      );
      const { modelo, serie, numero } = dadosDaChave(r.chave);
      await tx.documentoRecebido.create({
        data: {
          empresaId,
          chave: r.chave,
          modelo,
          numero,
          serie,
          dtEmissao: r.dtEmissao ? new Date(`${r.dtEmissao}T00:00:00Z`) : null,
          emitenteDocumento: r.emitenteDocumento,
          emitenteNome: r.emitenteNome,
          fornecedorId,
          clienteId,
          destinatarioDocumento: cnpjEmpresa,
          tipoNf: r.tipoNf,
          valorTotal: r.valorTotal,
          protocolo: r.protocolo,
          situacaoSefaz: r.situacaoSefaz,
          origem: 'sefaz',
          temXml: false,
          motivoSemXml: manifestar
            ? MOTIVO_AGUARDANDO_CIENCIA
            : 'A SEFAZ só entrega o resumo de NF-e cancelada ou denegada.',
          manifestacao: manifestar ? 'pendente' : null,
          createdBy: AUTOR_SEFAZ,
          updatedBy: AUTOR_SEFAZ,
        },
      });
      await religarNotaEntrada(tx, empresaId, [r.chave]);
      return 'incluido';
    });
  }

  /**
   * Evento de cancelamento vindo da SEFAZ. Só marca o que já está na Central;
   * a manifestação pendente sai da fila (a SEFAZ recusaria).
   */
  marcarCanceladoSefaz(
    empresaId: string,
    chave: string,
    situacao: 'cancelada' | 'substituida' = 'cancelada',
  ): Promise<boolean> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const { count } = await tx.documentoRecebido.updateMany({
        where: {
          empresaId,
          chave,
          // XML sem protocolo grava a situação nula, que o `notIn` sozinho
          // deixaria de fora.
          OR: [
            { situacaoSefaz: null },
            { situacaoSefaz: { notIn: ['cancelada', 'substituida'] } },
          ],
        },
        data: { situacaoSefaz: situacao, updatedBy: AUTOR_SEFAZ },
      });
      await tx.documentoRecebido.updateMany({
        where: { empresaId, chave, manifestacao: 'pendente' },
        data: { manifestacao: null },
      });
      return count > 0;
    });
  }

  /** Chaves na fila da Ciência da Operação, as mais antigas primeiro. */
  async pendentesCiencia(
    empresaId: string,
    limite: number,
    desde: Date | null = null,
  ) {
    const linhas = await this.prisma.withTenant(empresaId, (tx) =>
      tx.documentoRecebido.findMany({
        where: {
          empresaId,
          modelo: '55',
          manifestacao: 'pendente',
          deletedAt: null,
          ...(desde ? { dtEmissao: { gte: desde } } : {}),
        },
        select: { chave: true },
        orderBy: { createdAt: 'asc' },
        take: limite,
      }),
    );
    return linhas.map((l) => l.chave);
  }

  async registrarCiencia(
    empresaId: string,
    resultados: { chave: string; ok: boolean; cStat: string; motivo: string }[],
  ) {
    const agora = new Date();
    await this.prisma.withTenant(empresaId, async (tx) => {
      for (const r of resultados) {
        await tx.documentoRecebido.updateMany({
          where: { empresaId, chave: r.chave, manifestacao: 'pendente' },
          data: r.ok
            ? {
                manifestacao: 'enviada',
                manifestacaoEm: agora,
                manifestacaoErro: null,
                motivoSemXml:
                  'Ciência da Operação registrada; o XML completo chega na próxima consulta à SEFAZ.',
                updatedBy: AUTOR_SEFAZ,
              }
            : {
                manifestacao: 'erro',
                manifestacaoEm: agora,
                manifestacaoErro:
                  `${r.cStat ? `${r.cStat} - ` : ''}${r.motivo}`.slice(0, 500),
                updatedBy: AUTOR_SEFAZ,
              },
        });
      }
    });
  }

  /** Devolve à fila a Ciência que deu erro (botão da tela). */
  async reenviarCiencia(
    empresaId: string,
    usuarioId: string,
    id: string,
  ): Promise<DocumentoRecebido> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const doc = await tx.documentoRecebido.findFirst({
        where: { id, empresaId, deletedAt: null },
        select: { manifestacao: true, temXml: true },
      });
      if (!doc) throw new NotFoundException('Documento não encontrado.');
      if (doc.manifestacao !== 'erro' || doc.temXml) {
        throw new BadRequestException(
          'Só a Ciência da Operação que deu erro pode ser reenviada.',
        );
      }
      const r = await tx.documentoRecebido.update({
        where: { id },
        data: {
          manifestacao: 'pendente',
          manifestacaoErro: null,
          motivoSemXml: MOTIVO_AGUARDANDO_CIENCIA,
          updatedBy: usuarioId,
        },
        include: INCLUDE,
      });
      return paraTela(r);
    });
  }

  /**
   * Tira da fila da Ciência (pendente ou com erro) a NF-e emitida antes da
   * data inicial da busca: a SEFAZ não entrega mais o XML completo dela, e a
   * Ciência só gerava erro. O documento fica na Central; o XML vem pelo ERP
   * ou pela tela. Devolve quantos saíram.
   */
  async encerrarCienciaAntiga(empresaId: string, desde: Date) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const base = {
        empresaId,
        deletedAt: null,
        manifestacao: { in: ['pendente', 'erro'] },
        dtEmissao: { lt: desde },
      };
      const semXml = await tx.documentoRecebido.updateMany({
        where: { ...base, temXml: false },
        data: {
          manifestacao: null,
          manifestacaoErro: null,
          motivoSemXml: MOTIVO_ANTES_DATA_INICIAL,
          updatedBy: AUTOR_SEFAZ,
        },
      });
      const comXml = await tx.documentoRecebido.updateMany({
        where: { ...base, temXml: true },
        data: {
          manifestacao: null,
          manifestacaoErro: null,
          updatedBy: AUTOR_SEFAZ,
        },
      });
      return semXml.count + comXml.count;
    });
  }

  /** Contagem da fila para o painel da coleta. */
  async contagemCiencia(empresaId: string) {
    const grupos = await this.prisma.withTenant(empresaId, (tx) =>
      tx.documentoRecebido.groupBy({
        by: ['manifestacao'],
        where: {
          empresaId,
          deletedAt: null,
          manifestacao: { in: ['pendente', 'erro'] },
        },
        _count: { _all: true },
      }),
    );
    const de = (m: string) =>
      grupos.find((g) => g.manifestacao === m)?._count._all ?? 0;
    return { pendentes: de('pendente'), erros: de('erro') };
  }

  ignorar(
    empresaId: string,
    usuarioId: string,
    id: string,
    motivo: string,
  ): Promise<DocumentoRecebido> {
    return this.mudarSituacao(empresaId, id, {
      situacao: 'ignorado',
      motivoIgnorado: motivo,
      ignoradoPor: usuarioId,
      ignoradoEm: new Date(),
      updatedBy: usuarioId,
    });
  }

  reativar(
    empresaId: string,
    usuarioId: string,
    id: string,
  ): Promise<DocumentoRecebido> {
    return this.mudarSituacao(empresaId, id, {
      situacao: 'recebido',
      motivoIgnorado: null,
      ignoradoPor: null,
      ignoradoEm: null,
      updatedBy: usuarioId,
    });
  }

  /** Lote: devolve à fila as Ciências com erro; as outras não se aplicam. */
  reenviarCienciaLote(
    empresaId: string,
    usuarioId: string,
    ids: string[],
  ): Promise<DocumentoRecebidoLoteResultado> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const { count } = await tx.documentoRecebido.updateMany({
        where: {
          id: { in: ids },
          empresaId,
          deletedAt: null,
          manifestacao: 'erro',
          temXml: false,
        },
        data: {
          manifestacao: 'pendente',
          manifestacaoErro: null,
          motivoSemXml: MOTIVO_AGUARDANDO_CIENCIA,
          updatedBy: usuarioId,
        },
      });
      return { alterados: count, ignorados: ids.length - count };
    });
  }

  /** Lote: ignora com o mesmo motivo; o que já estava ignorado fica como está. */
  ignorarLote(
    empresaId: string,
    usuarioId: string,
    ids: string[],
    motivo: string,
  ): Promise<DocumentoRecebidoLoteResultado> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const { count } = await tx.documentoRecebido.updateMany({
        where: {
          id: { in: ids },
          empresaId,
          deletedAt: null,
          situacao: { not: 'ignorado' },
        },
        data: {
          situacao: 'ignorado',
          motivoIgnorado: motivo,
          ignoradoPor: usuarioId,
          ignoradoEm: new Date(),
          updatedBy: usuarioId,
        },
      });
      return { alterados: count, ignorados: ids.length - count };
    });
  }

  /**
   * Lote: os DANFEs, DACTEs e DANFSes dos marcados num PDF só, para imprimir. Quem não
   * tem XML, XML ilegível e CT-e OS ficam de fora — a tela avisa quantos.
   */
  async impressosLote(empresaId: string, ids: string[]) {
    const rows = await this.prisma.withTenant(empresaId, (tx) =>
      tx.documentoRecebido.findMany({
        where: { id: { in: ids }, empresaId, deletedAt: null },
        select: IMPRESSO_SELECT,
        orderBy: [{ modelo: 'asc' }, { dtEmissao: 'asc' }, { numero: 'asc' }],
      }),
    );
    const municipios = await municipiosDosImpressos(this.prisma, rows);
    const desenhos = rows.flatMap((r) => {
      try {
        const desenho = desenhoDoDocumento(r, municipios);
        return desenho ? [desenho] : [];
      } catch (erro) {
        if (erro instanceof NfeXmlInvalidoError) return [];
        throw erro;
      }
    });
    if (!desenhos.length) {
      throw new BadRequestException(
        'Nenhum dos documentos marcados tem XML para imprimir.',
      );
    }
    return {
      quantidade: desenhos.length,
      conteudo: await juntarNumPdf(desenhos),
    };
  }

  /** Lote: os XML dos marcados que têm XML, para o zip. */
  xmlsLote(
    empresaId: string,
    ids: string[],
  ): Promise<{ nome: string; conteudo: string }[]> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const rows = await tx.documentoRecebido.findMany({
        where: { id: { in: ids }, empresaId, deletedAt: null },
        select: { chave: true, xml: { select: { conteudo: true } } },
      });
      return rows
        .filter((r) => r.xml)
        .map((r) => ({ nome: `${r.chave}.xml`, conteudo: r.xml!.conteudo }));
    });
  }

  private mudarSituacao(
    empresaId: string,
    id: string,
    data: Prisma.DocumentoRecebidoUpdateInput,
  ): Promise<DocumentoRecebido> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const r = await tx.documentoRecebido.findFirst({
        where: { id, empresaId, deletedAt: null },
        select: { id: true },
      });
      if (!r) throw new NotFoundException('Documento não encontrado');
      const atualizado = await tx.documentoRecebido.update({
        where: { id },
        data,
        include: INCLUDE,
      });
      return paraTela(atualizado);
    });
  }
}
