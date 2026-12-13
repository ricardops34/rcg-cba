import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type {
  DocumentoRecebidoLoteResultado,
  PaginationQuery,
} from '@plataforma/contracts';
import { Prisma, PrismaService } from '../../common/prisma/prisma.service';
import {
  buildPaginatedResult,
  paginationToSkipTake,
} from '../../common/pagination/paginate';
import { NfeXmlInvalidoError } from '../notas-saida/nfe-xml';
import {
  DocumentoNaoVaiAoErpError,
  montarDocumentoErp,
  xmlParaArquivo,
} from './documento-erp';

const SELECT = {
  id: true,
  modelo: true,
  situacao: true,
  situacaoSefaz: true,
  fornecedorId: true,
  clienteId: true,
  notaEntradaId: true,
  envioErp: true,
  xml: { select: { conteudo: true } },
} as const;
type Doc = Prisma.DocumentoRecebidoGetPayload<{ select: typeof SELECT }>;

/**
 * Quem ainda está na fila e pode ir: o documento ignorado, cancelado ou
 * lançado depois do pedido não deve nascer no ERP.
 */
const NA_FILA = {
  envioErp: 'pendente',
  deletedAt: null,
  notaEntradaId: null,
  situacao: { not: 'ignorado' },
  OR: [{ situacaoSefaz: null }, { situacaoSefaz: 'autorizada' }],
} satisfies Prisma.DocumentoRecebidoWhereInput;

/** Por que o documento não pode ir ao ERP, ou null quando pode. */
function impedimento(doc: Doc): string | null {
  if (doc.modelo !== '55')
    return 'Por enquanto só a NF-e é enviada ao ERP; o CT-e ainda não.';
  if (doc.situacaoSefaz && doc.situacaoSefaz !== 'autorizada')
    return 'A nota está cancelada ou denegada na SEFAZ.';
  if (doc.situacao === 'ignorado')
    return 'O documento está ignorado; desfaça antes de enviar.';
  if (doc.notaEntradaId) return 'A nota já está lançada no ERP.';
  if (!doc.xml) return 'Sem o XML completo não dá para enviar ao ERP.';
  if (!doc.fornecedorId && !doc.clienteId)
    return 'O emitente não tem cadastro; cadastre o fornecedor antes.';
  if (doc.envioErp === 'pendente') return 'O documento já está na fila do ERP.';
  try {
    montarDocumentoErp(doc.xml.conteudo);
    return null;
  } catch (e) {
    if (
      e instanceof DocumentoNaoVaiAoErpError ||
      e instanceof NfeXmlInvalidoError
    )
      return e.message;
    throw e;
  }
}

/**
 * Envio da NF-e recebida ao ERP (decisão do usuário, 2026-12-13: começar
 * gravando SDS/SDT, para validar). Só vai o que alguém mandou pela tela; o
 * ERP busca pela fila e grava o documento importado, sem gerar a pré-nota.
 */
@Injectable()
export class DocumentoErpService {
  private readonly logger = new Logger(DocumentoErpService.name);

  constructor(private readonly prisma: PrismaService) {}

  solicitar(empresaId: string, usuarioId: string, id: string): Promise<void> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const doc = await tx.documentoRecebido.findFirst({
        where: { id, empresaId, deletedAt: null },
        select: SELECT,
      });
      if (!doc) throw new NotFoundException('Documento não encontrado');
      const motivo = impedimento(doc);
      if (motivo) throw new BadRequestException(motivo);
      await tx.documentoRecebido.update({
        where: { id },
        data: this.pedido(usuarioId),
      });
    });
  }

  solicitarLote(
    empresaId: string,
    usuarioId: string,
    ids: string[],
  ): Promise<DocumentoRecebidoLoteResultado> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const docs = await tx.documentoRecebido.findMany({
        where: { id: { in: ids }, empresaId, deletedAt: null },
        select: SELECT,
      });
      // Em lote, o que já foi gravado não volta; um a um pode (o ERP não
      // duplica, e serve para refazer o que foi excluído lá).
      const podem = docs
        .filter((d) => d.envioErp !== 'gravado' && !impedimento(d))
        .map((d) => d.id);
      const { count } = await tx.documentoRecebido.updateMany({
        where: { id: { in: podem }, empresaId },
        data: this.pedido(usuarioId),
      });
      return { alterados: count, ignorados: ids.length - count };
    });
  }

  private pedido(usuarioId: string) {
    return {
      envioErp: 'pendente',
      envioErpPedidoEm: new Date(),
      envioErpEm: null,
      envioErpMensagem: null,
      updatedBy: usuarioId,
    };
  }

  listarPendentes(empresaId: string, query: PaginationQuery) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const where = { empresaId, ...NA_FILA };
      const [rows, total] = await Promise.all([
        tx.documentoRecebido.findMany({
          where,
          select: {
            id: true,
            envioErpPedidoEm: true,
            xml: { select: { conteudo: true } },
          },
          orderBy: [{ envioErpPedidoEm: 'asc' }, { id: 'asc' }],
          ...paginationToSkipTake(query),
        }),
        tx.documentoRecebido.count({ where }),
      ]);
      // O XML foi lido no pedido; se deixou de ser legível, um documento
      // ruim não pode travar a fila dos outros.
      const data = rows.flatMap((r) => {
        try {
          return [
            {
              id: r.id,
              alteradoEm: r.envioErpPedidoEm!.toISOString(),
              ...montarDocumentoErp(r.xml!.conteudo),
            },
          ];
        } catch (e) {
          this.logger.error(
            `Documento ${r.id} fora da fila do ERP: ${e instanceof Error ? e.message : String(e)}`,
          );
          return [];
        }
      });
      return buildPaginatedResult(data, total, query);
    });
  }

  xmlPendente(
    empresaId: string,
    id: string,
  ): Promise<{ chave: string; xmlBase64: string }> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const doc = await tx.documentoRecebido.findFirst({
        where: { id, empresaId, ...NA_FILA },
        select: { chave: true, xml: { select: { conteudo: true } } },
      });
      if (!doc?.xml)
        throw new NotFoundException('Documento não está na fila do ERP');
      return {
        chave: doc.chave,
        xmlBase64: xmlParaArquivo(doc.xml.conteudo).toString('base64'),
      };
    });
  }

  /** Resposta do ERP, válida só para o pedido que ele leu (`alteradoEm`). */
  concluir(
    empresaId: string,
    autor: string,
    id: string,
    situacao: 'gravado' | 'erro',
    dto: { alteradoEm: string; mensagem?: string },
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const doc = await tx.documentoRecebido.findFirst({
        where: { id, empresaId },
        select: { envioErp: true, envioErpPedidoEm: true },
      });
      if (!doc) throw new NotFoundException('Documento não encontrado');
      const mesmoPedido =
        doc.envioErpPedidoEm?.getTime() === new Date(dto.alteradoEm).getTime();
      // Confirmação repetida (a resposta anterior se perdeu) é sucesso.
      if (mesmoPedido && doc.envioErp === situacao) return { id, situacao };
      const { count } = await tx.documentoRecebido.updateMany({
        where: {
          id,
          empresaId,
          envioErp: 'pendente',
          envioErpPedidoEm: new Date(dto.alteradoEm),
        },
        data: {
          envioErp: situacao,
          envioErpEm: new Date(),
          envioErpMensagem: dto.mensagem || null,
          updatedBy: autor,
        },
      });
      if (!count)
        throw new ConflictException(
          'O documento não está aguardando o ERP, ou foi reenviado depois da leitura',
        );
      return { id, situacao };
    });
  }
}
