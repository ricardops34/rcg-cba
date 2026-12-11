import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import type {
  DocumentoRecebido,
  DocumentoRecebidoGrupo,
  DocumentoRecebidoQuery,
  DocumentoRecebidoResumo,
  DocumentoRecebidoUploadResultado,
} from '@plataforma/contracts';
import {
  type Prisma,
  PrismaService,
  type TenantTx,
} from '../../common/prisma/prisma.service';
import {
  buildPaginatedResult,
  paginationToSkipTake,
} from '../../common/pagination/paginate';
import { NfeXmlInvalidoError } from '../notas-saida/nfe-xml';
import {
  type DocumentoLido,
  ehContraEmpresa,
  lerDocumentoFiscal,
  papelDoFrete,
} from './documento-xml';
import { religarNotaEntrada } from './religar-nota-entrada';

const INCLUDE = {
  fornecedor: { select: { id: true, codigoErp: true, razaoSocial: true } },
  cliente: { select: { id: true, codigoErp: true, razaoSocial: true } },
  notaEntrada: { select: { id: true, numero: true, serie: true } },
} as const;
type Linha = Prisma.DocumentoRecebidoGetPayload<{ include: typeof INCLUDE }>;

const CANCELADO = ['cancelada', 'denegada'];
const VALIDO: Prisma.DocumentoRecebidoWhereInput = {
  OR: [{ situacaoSefaz: null }, { situacaoSefaz: 'autorizada' }],
};

/**
 * Grupo do acompanhamento como filtro. A precedência é a da tela: cancelado
 * vence tudo (inclusive o ignorado), depois ignorado, depois lançado.
 */
function filtroDoGrupo(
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
        ],
      };
    case 'nao_lancado':
      return {
        AND: [
          VALIDO,
          { situacao: { not: 'ignorado' } },
          { notaEntradaId: null },
        ],
      };
  }
}

function grupoDe(r: {
  situacaoSefaz: string | null;
  situacao: string;
  notaEntradaId: string | null;
}): DocumentoRecebidoGrupo {
  if (r.situacaoSefaz && CANCELADO.includes(r.situacaoSefaz))
    return 'cancelado';
  if (r.situacao === 'ignorado') return 'ignorado';
  return r.notaEntradaId ? 'lancado' : 'nao_lancado';
}

const dia = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const UM_DIA = 24 * 60 * 60 * 1000;

function idade(d: Date | null, hoje = new Date()): number | null {
  if (!d) return null;
  const hojeUtc = Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  return Math.max(0, Math.floor((hojeUtc - d.getTime()) / UM_DIA));
}

const participante = (
  p: { id: string; codigoErp: string | null; razaoSocial: string } | null,
) => (p ? { id: p.id, codigoErp: p.codigoErp, nome: p.razaoSocial } : null);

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
    papelFrete: r.papelFrete as DocumentoRecebido['papelFrete'],
    notaEntrada: r.notaEntrada,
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

const SORT_FIELDS = new Set([
  'dtEmissao',
  'numero',
  'valorTotal',
  'emitenteNome',
  'createdAt',
]);

/** Central de Notas: documentos fiscais recebidos (fase 2). */
@Injectable()
export class CentralNotasService {
  private readonly logger = new Logger(CentralNotasService.name);

  constructor(private readonly prisma: PrismaService) {}

  private filtros(
    empresaId: string,
    query: Omit<DocumentoRecebidoQuery, 'page' | 'pageSize' | 'sortOrder'>,
  ) {
    const and: Prisma.DocumentoRecebidoWhereInput[] = [
      { empresaId, deletedAt: null },
    ];
    if (query.modelo) and.push({ modelo: query.modelo });
    if (query.fornecedorId) and.push({ fornecedorId: query.fornecedorId });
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
      const and = this.filtros(empresaId, query);
      if (query.grupo) and.push(filtroDoGrupo(query.grupo));
      const where: Prisma.DocumentoRecebidoWhereInput = { AND: and };
      const campo =
        query.sortBy && SORT_FIELDS.has(query.sortBy)
          ? query.sortBy
          : 'dtEmissao';
      // Sem ordenação escolhida, o mais velho primeiro: é o mais grave.
      const ordem = query.sortBy ? (query.sortOrder ?? 'asc') : 'asc';
      const [rows, total] = await Promise.all([
        tx.documentoRecebido.findMany({
          where,
          include: INCLUDE,
          orderBy: [{ [campo]: ordem }, { numero: 'asc' }],
          ...paginationToSkipTake(query),
        }),
        tx.documentoRecebido.count({ where }),
      ]);
      return buildPaginatedResult(rows.map(paraTela), total, query);
    });
  }

  resumo(
    empresaId: string,
    query: DocumentoRecebidoQuery,
  ): Promise<DocumentoRecebidoResumo> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const base = this.filtros(empresaId, query);
      const grupos: DocumentoRecebidoGrupo[] = [
        'nao_lancado',
        'lancado',
        'cancelado',
        'ignorado',
      ];
      const somas = await Promise.all(
        grupos.map((grupo) =>
          tx.documentoRecebido.aggregate({
            where: { AND: [...base, filtroDoGrupo(grupo)] },
            _count: { _all: true },
            _sum: { valorTotal: true },
          }),
        ),
      );
      const canceladosLancados = await tx.documentoRecebido.count({
        where: {
          AND: [
            ...base,
            filtroDoGrupo('cancelado'),
            { notaEntradaId: { not: null } },
          ],
        },
      });
      return {
        grupos: grupos.map((grupo, i) => ({
          grupo,
          quantidade: somas[i]._count._all,
          valor: somas[i]._sum.valorTotal ?? 0,
        })),
        canceladosLancados,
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
          documentosReferenciados: r.documentosReferenciados,
          duplicatas: lido?.duplicatas ?? [],
          informacoesComplementares: lido?.informacoesComplementares ?? null,
        },
      };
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
    origem: 'upload' | 'erp' | 'sefaz',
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
              : 'A empresa não é a tomadora deste CT-e.',
          documentoId: null,
          chave: lido.chave,
        };
      }

      const existente = await tx.documentoRecebido.findUnique({
        where: { empresaId_chave: { empresaId, chave: lido.chave } },
        select: { id: true, temXml: true, deletedAt: true },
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
    // Participante pelo CNPJ do emitente: fornecedor; não havendo, cliente
    // (devolução de venda). Cadastro em mais de uma loja: a primeira serve
    // para mostrar — a amarração é por fornecedor.
    let fornecedorId: string | null = null;
    let clienteId: string | null = null;
    const doc = lido.emitente.documento;
    if (doc) {
      const f = await tx.fornecedor.findFirst({
        where: { empresaId, cnpjCpf: doc, deletedAt: null },
        select: { id: true },
        orderBy: { createdAt: 'asc' },
      });
      fornecedorId = f?.id ?? null;
      if (!fornecedorId) {
        const c = await tx.cliente.findFirst({
          where: { empresaId, cnpjCpf: doc, deletedAt: null },
          select: { id: true },
          orderBy: { createdAt: 'asc' },
        });
        clienteId = c?.id ?? null;
      }
    }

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
    };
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
