import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { extrairNfe, NfeXmlInvalidoError } from './nfe-xml';
import { ctesPorChave } from './ctes-da-nota';
import { desenharDanfe, juntarNumPdf, montarDanfePdf } from './danfe-pdf';
import { carregarLogo } from '../../common/pdf/carregar-logo';
import { comFlagXml } from './nota-flags';
import {
  registrarAtividadeDocumento,
  type EventoDocumento,
} from '../../common/atividades/registrar-atividade-documento';
import {
  combinarFiltroVendedor,
  resolverEscopoVendedores,
  vendedoresDoFiltro,
} from '../../common/escopo/escopo-vendedores';
import {
  autorDoEvento,
  recorteDoSolicitante,
  type QuemPede,
} from '../../common/escopo/quem-pede';
import {
  buildPaginatedResult,
  paginationToSkipTake,
} from '../../common/pagination/paginate';
import { ENTREGA_EM_ABERTO, type NotaSaidaQuery } from '@plataforma/contracts';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { ocultarComissaoDosItens } from '../../common/permissoes/pode-ver-comissao';
import { ParametrosService } from '../parametros/parametros.service';

const SORT_FIELDS = new Set(['numero', 'dtEmissao', 'vlrItens', 'vlrBruto', 'ativo', 'createdAt']);

const CLIENTE_SELECT = {
  select: { id: true, codigoErp: true, razaoSocial: true, nomeFantasia: true },
};
const VENDEDOR_SELECT = { select: { id: true, nome: true, nomeReduzido: true } };
const FORNECEDOR_SELECT = {
  select: { id: true, codigoErp: true, razaoSocial: true, nomeFantasia: true },
};

/**
 * Devolução de compra: tipo D. O destinatário é um fornecedor, não um
 * cliente — a nota não tem cliente e nunca conta como venda (as apurações
 * filtram tipo N).
 */
const TIPO_DEVOLUCAO = 'D';
const CONDICAO_SELECT = { select: { id: true, codigoErp: true, descricao: true } };

// Consulta read-only com o mesmo escopo hierárquico de Clientes: usuário
// restrito só enxerga notas da própria carteira/time.
//
// notaSaida.vendedorId é quem efetivamente fez aquela venda (exibido na
// tela) — mas escopo/filtro de "quem pode ver esta nota" considera o
// vendedor do CADASTRO DO CLIENTE (cliente.vendedorId), não o da nota: uma
// nota registrada por outro vendedor (cobrindo, por exemplo) continua
// visível pra quem enxerga aquele cliente.
@Injectable()
export class NotasSaidaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly parametros: ParametrosService,
  ) {}

  findAll(
    empresaId: string,
    user: AuthenticatedUser,
    query: NotaSaidaQuery,
    opcoes: { ignorarEscopo?: boolean } = {},
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      // `ignorarEscopo`: só o atendimento de WhatsApp fora da carteira usa
      // isto (`Vendedor.atendeOutrasCarteiras`).
      const escopo = opcoes.ignorarEscopo
        ? null
        : await resolverEscopoVendedores(tx, empresaId, user);
      // Devolução de compra não é de cliente nenhum: o escopo por carteira não
      // se aplica, e só quem enxerga todas as notas (sem escopo) as vê.
      const filtroDono =
        query.devolucao === true
          ? escopo === null
            ? {}
            : { id: { in: [] as string[] } }
          : { cliente: combinarFiltroVendedor(escopo, vendedoresDoFiltro(query)) };
      const filtroDevolucao =
        query.devolucao === true
          ? { tipo: TIPO_DEVOLUCAO }
          : query.devolucao === false
            ? {
                AND: [
                  { OR: [{ tipo: null }, { tipo: { not: TIPO_DEVOLUCAO } }] },
                ],
              }
            : {};
      const where = {
        empresaId,
        deletedAt: null,
        ...filtroDono,
        ...filtroDevolucao,
        ...(query.ativo !== undefined ? { ativo: query.ativo } : {}),
        ...(query.clienteId ? { clienteId: query.clienteId } : {}),
        ...(query.comodato !== undefined ? { comodato: query.comodato } : {}),
        ...(query.tipo ? { tipo: query.tipo } : {}),
        ...(query.ano !== undefined ? { ano: query.ano } : {}),
        ...(query.mes !== undefined ? { mes: query.mes } : {}),
        ...(query.comXml === true ? { xmlRecebidoEm: { not: null } } : {}),
        ...(query.emissaoDe || query.emissaoAte
          ? {
              dtEmissao: {
                ...(query.emissaoDe
                  ? { gte: new Date(`${query.emissaoDe}T00:00:00Z`) }
                  : {}),
                ...(query.emissaoAte
                  ? { lte: new Date(`${query.emissaoAte}T00:00:00Z`) }
                  : {}),
              },
            }
          : {}),
        ...(query.entrega
          ? {
              entregaSituacao:
                query.entrega === 'em_aberto'
                  ? { in: ENTREGA_EM_ABERTO }
                  : query.entrega,
            }
          : {}),
        ...(query.search
          ? {
              OR: [
                { numero: { contains: query.search, mode: 'insensitive' as const } },
                { chaveNfe: { contains: query.search, mode: 'insensitive' as const } },
                {
                  cliente: {
                    razaoSocial: { contains: query.search, mode: 'insensitive' as const },
                  },
                },
                {
                  fornecedor: {
                    razaoSocial: { contains: query.search, mode: 'insensitive' as const },
                  },
                },
              ],
            }
          : {}),
      };
      const sortField = query.sortBy && SORT_FIELDS.has(query.sortBy) ? query.sortBy : 'dtEmissao';
      const sortOrder = query.sortBy ? query.sortOrder : 'desc';
      const [data, total] = await Promise.all([
        tx.notaSaida.findMany({
          where,
          include: {
            cliente: CLIENTE_SELECT,
            fornecedor: FORNECEDOR_SELECT,
            vendedor: VENDEDOR_SELECT,
          },
          // A linha do tempo só interessa no detalhe.
          omit: { entregaEventos: true },
          ...paginationToSkipTake(query),
          orderBy: { [sortField]: sortOrder },
        }),
        tx.notaSaida.count({ where }),
      ]);
      return buildPaginatedResult(data.map(comFlagXml), total, query);
    });
  }

  async findOne(
    empresaId: string,
    user: AuthenticatedUser,
    id: string,
    opcoes: { ignorarEscopo?: boolean } = {},
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = opcoes.ignorarEscopo
        ? null
        : await resolverEscopoVendedores(tx, empresaId, user);
      const nota = await tx.notaSaida.findFirst({
        where: {
          id,
          empresaId,
          deletedAt: null,
          ...(escopo ? { cliente: { vendedorId: { in: escopo } } } : {}),
        },
        include: {
          cliente: CLIENTE_SELECT,
          fornecedor: FORNECEDOR_SELECT,
          vendedor: VENDEDOR_SELECT,
          condicaoPagamento: CONDICAO_SELECT,
          itens: {
            where: { deletedAt: null },
            orderBy: { item: 'asc' },
            include: {
              produto: { select: { id: true, codigoErp: true, descricao: true, unidade: true } },
              regraDesconto: {
                select: { id: true, codigoErp: true, descricao: true },
              },
            },
          },
        },
      });
      if (!nota) throw new NotFoundException('Nota de saída não encontrada');
      const ctes = await ctesPorChave(tx, empresaId, [nota.chaveNfe]);
      return ocultarComissaoDosItens(
        { ...comFlagXml(nota), ctes: ctes.get(nota.chaveNfe ?? '') ?? [] },
        user,
        await this.parametros.obterBoolean(
          empresaId,
          'COMISSAO_OCULTA_PARA_TODOS',
          false,
        ),
      );
    });
  }

  /**
   * DANFE em PDF, renderizado do XML autorizado que o ERP empurrou.
   *
   * O escopo é o mesmo de `findOne` — quem não enxerga a nota na tela não
   * baixa o documento dela. Sem XML não há DANFE: a resposta é 409 com o
   * motivo, e não um PDF vazio ou montado a partir das colunas da nota, que
   * seria um documento fiscal inventado pela plataforma.
   *
   * A emissão entra no **histórico de atendimento do cliente** como atividade
   * concluída. `registrarEvento: false` desliga isso para quem registra um
   * evento mais específico — o envio pela conversa de WhatsApp grava "DANFE
   * enviado", não "DANFE gerado".
   */
  async gerarDanfe(
    empresaId: string,
    quem: QuemPede,
    id: string,
    opcoes: { registrarEvento?: boolean } = {},
  ) {
    const { conteudo, nota } = await this.lerXml(empresaId, quem, id);

    let dados;
    try {
      dados = extrairNfe(conteudo.toString('utf8'));
    } catch (erro) {
      if (erro instanceof NfeXmlInvalidoError) {
        throw new ConflictException(
          `O XML guardado para a NF ${nota.numero} não pôde ser lido: ${erro.message}`,
        );
      }
      throw erro;
    }

    const numero = dados.numero ?? nota.numero;
    // Logo do emitente: o do DANFE, ou o da empresa. A empresa não é tabela de
    // tenant: lida fora da transação, como no PDF do orçamento.
    const empresa = await this.prisma.empresa.findFirst({
      where: { id: empresaId, deletedAt: null },
      select: { logoDanfeUrl: true, logoUrl: true },
    });
    const logo =
      (await carregarLogo(empresa?.logoDanfeUrl)) ??
      (await carregarLogo(empresa?.logoUrl));
    const pdf = montarDanfePdf(dados, { logo });

    // Registrado depois de o PDF existir: XML ilegível vira 409, e o histórico
    // não pode registrar uma 2ª via que ninguém recebeu.
    if (opcoes.registrarEvento !== false) {
      await this.registrarEvento(
        empresaId,
        autorDoEvento(quem),
        nota,
        'danfe_gerado',
        numero,
        [
          dados.cancelada ? 'NOTA CANCELADA' : null,
          dados.dataEmissao
            ? `emitida em ${new Date(dados.dataEmissao).toLocaleDateString('pt-BR')}`
            : null,
          dados.totais.valorTotal != null
            ? dados.totais.valorTotal.toLocaleString('pt-BR', {
                style: 'currency',
                currency: 'BRL',
              })
            : null,
        ],
      );
    }

    return {
      conteudo: pdf,
      nomeArquivo: `danfe-${numero}.pdf`,
      chave: dados.chave,
      cancelada: dados.cancelada,
      numero,
      clienteId: nota.clienteId,
      vendedorId: nota.vendedorId,
    };
  }

  /**
   * O próprio XML, para quem precisa do arquivo (contador, escrituração).
   *
   * Também entra no histórico do cliente: baixar o XML é entregar documento
   * fiscal a alguém, e a pergunta "quando foi que mandamos essa nota?" tem de
   * ter resposta.
   */
  async obterXml(
    empresaId: string,
    user: AuthenticatedUser,
    id: string,
    opcoes: { registrarEvento?: boolean } = {},
  ) {
    const { conteudo, nota } = await this.lerXml(
      empresaId,
      { tipo: 'usuario', user },
      id,
    );

    if (opcoes.registrarEvento !== false) {
      await this.registrarEvento(empresaId, user.id, nota, 'xml_baixado', nota.numero, [
        nota.chaveNfe ? `chave ${nota.chaveNfe}` : null,
        ],
      );
    }

    return {
      conteudo,
      nomeArquivo: `nfe-${nota.chaveNfe ?? nota.numero}.xml`,
      clienteId: nota.clienteId,
      vendedorId: nota.vendedorId,
    };
  }

  /**
   * Lote da Central de Notas (emitidas pela empresa): os XML das marcadas que o
   * usuário alcança, no mesmo recorte do detalhe. As de fora da carteira e as
   * sem XML ficam de fora, sem erro.
   */
  async xmlsLote(empresaId: string, user: AuthenticatedUser, ids: string[]) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const recorte = await recorteDoSolicitante(tx, empresaId, {
        tipo: 'usuario',
        user,
      });
      const rows = await tx.notaSaida.findMany({
        where: {
          id: { in: ids },
          empresaId,
          deletedAt: null,
          ...(recorte.escopoVendedores
            ? { cliente: { vendedorId: { in: recorte.escopoVendedores } } }
            : {}),
        },
        select: {
          numero: true,
          chaveNfe: true,
          situacaoNfe: true,
          xml: { select: { conteudo: true } },
        },
        orderBy: [{ dtEmissao: 'asc' }, { numero: 'asc' }],
      });
      return rows.flatMap((r) =>
        r.xml
          ? [
              {
                nome: `nfe-${r.chaveNfe ?? r.numero}.xml`,
                conteudo: r.xml.conteudo,
                cancelada: r.situacaoNfe === 'cancelada',
              },
            ]
          : [],
      );
    });
  }

  /** Lote: os DANFEs das marcadas num PDF só (Central de Notas, emitidas). */
  async danfesLote(empresaId: string, user: AuthenticatedUser, ids: string[]) {
    const xmls = await this.xmlsLote(empresaId, user, ids);
    const desenhos = xmls.flatMap((x) => {
      try {
        const nfe = extrairNfe(x.conteudo);
        nfe.cancelada ||= x.cancelada;
        return [
          (pdf: Parameters<typeof desenharDanfe>[0]) => desenharDanfe(pdf, nfe),
        ];
      } catch (erro) {
        if (erro instanceof NfeXmlInvalidoError) return [];
        throw erro;
      }
    });
    if (!desenhos.length) {
      throw new BadRequestException(
        'Nenhuma das notas marcadas tem XML para imprimir.',
      );
    }
    return {
      quantidade: desenhos.length,
      conteudo: await juntarNumPdf(desenhos),
    };
  }

  /** Grava o rastro da 2ª via na agenda do cliente (ver o módulo compartilhado). */
  private registrarEvento(
    empresaId: string,
    autorId: string | null,
    nota: { clienteId: string | null; vendedorId: string | null },
    evento: EventoDocumento,
    numero: string,
    detalhes: (string | null)[],
  ) {
    return this.prisma.withTenant(empresaId, (tx) =>
      registrarAtividadeDocumento(tx, {
        empresaId,
        autor: autorId,
        evento,
        clienteId: nota.clienteId,
        vendedorId: nota.vendedorId,
        numero,
        descricao: detalhes.filter(Boolean).join(' · ') || undefined,
      }),
    );
  }

  /**
   * Lê o XML da nota, respeitando o escopo do usuário.
   *
   * O `select` é explícito e **não** inclui `xml.conteudo` na consulta da
   * nota: o conteúdo é buscado à parte, só depois de o escopo ser conferido.
   * É o mesmo cuidado que motivou a tabela acessória — XML só trafega quando
   * alguém pede a 2ª via.
   */
  private async lerXml(empresaId: string, quem: QuemPede, id: string) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      // Usuário alcança a carteira dele; o cliente no WhatsApp alcança só as
      // notas dele. As regras do DANFE valem igual nos dois caminhos.
      const recorte = await recorteDoSolicitante(tx, empresaId, quem);
      const nota = await tx.notaSaida.findFirst({
        where: {
          id,
          empresaId,
          deletedAt: null,
          ...(recorte.escopoVendedores
            ? { cliente: { vendedorId: { in: recorte.escopoVendedores } } }
            : {}),
          ...(recorte.clienteId ? { clienteId: recorte.clienteId } : {}),
        },
        select: {
          id: true,
          numero: true,
          chaveNfe: true,
          xmlRecebidoEm: true,
          // Para o rastro no histórico do cliente (ver `registrarEvento`).
          clienteId: true,
          vendedorId: true,
        },
      });
      if (!nota) throw new NotFoundException('Nota de saída não encontrada');

      const xml = await tx.notaSaidaXml.findUnique({
        where: { notaSaidaId: nota.id },
        select: { conteudo: true },
      });
      if (!xml) {
        throw new ConflictException(
          `A NF ${nota.numero} ainda não tem o XML autorizado na plataforma — ` +
            'o ERP precisa enviá-lo antes da 2ª via.',
        );
      }

      return { nota, conteudo: Buffer.from(xml.conteudo, 'utf8') };
    });
  }
}
