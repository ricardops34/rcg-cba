import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  EntregaCompra,
  EventoEntrega,
  SituacaoEntrega,
} from '@plataforma/contracts';
import { PrismaService } from '../../common/prisma/prisma.service';
import { ctesPorChave } from '../notas-saida/ctes-da-nota';
import { foraDoRastreio } from '../orcamentos/entrega-orcamento';
import { ParametrosService } from '../parametros/parametros.service';
import { transporteDaCompra, WHERE_NF_DE_COMPRA } from './entrega-compra';
import { regrasDeEntrega } from './regras-entrega';

/**
 * Entrega da nota de compra, com a mesma régua do orçamento (usuário,
 * 16/12/2026). A permissão é de quem chama: Central de Notas ou Notas de
 * Entrada.
 */
@Injectable()
export class EntregaCompraService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly parametros: ParametrosService,
  ) {}

  /** Pelo documento da Central ou pela chave da nota de entrada. */
  async daNota(
    empresaId: string,
    filtro: { id: string } | { chave: string },
  ): Promise<EntregaCompra> {
    const rastreioDias = Math.max(
      1,
      await this.parametros.obterNumero(empresaId, 'RASTREIO_ENTREGA_DIAS', 30),
    );
    const nada = { acompanhar: false, rastreioDias, notas: [], entrada: null };
    const ligado = await this.parametros.obterBoolean(
      empresaId,
      'RASTREIO_ENTREGA_ATIVO',
      false,
    );
    if (!ligado) return nada;

    const achado = await this.prisma.withTenant(empresaId, async (tx) => {
      const doc = await tx.documentoRecebido.findFirst({
        where: { ...WHERE_NF_DE_COMPRA, ...filtro, empresaId },
        select: {
          id: true,
          chave: true,
          numero: true,
          serie: true,
          dtEmissao: true,
          emitenteDocumento: true,
          modalidadeFrete: true,
          transportadoraNome: true,
          transportadoraDocumento: true,
          entregaSituacao: true,
          entregueEm: true,
          entregaEventos: true,
          entregaCanhoto: true,
          entregaAgendadaEm: true,
          rastreioEm: true,
          rastreioErro: true,
          notaEntrada: { select: { dtEntrada: true, classificacao: true } },
        },
      });
      if (!doc) return null;
      const ctes = await ctesPorChave(tx, empresaId, [doc.chave]);
      // A hora da emissão só existe no XML; recortada no banco.
      const [hora] = await tx.$queryRaw<{ em: string | null }[]>(Prisma.sql`
        SELECT substring("conteudo" from '<dhEmi>([0-9-]{10}T[0-9:]{8})') AS "em"
          FROM "documento_recebido_xml"
         WHERE "empresaId" = ${empresaId} AND "documentoId" = ${doc.id}
      `);
      return {
        doc,
        ctes: ctes.get(doc.chave) ?? [],
        emitidaEm: hora?.em ?? null,
      };
    });
    if (!achado) return nada;

    const { doc, ctes, emitidaEm } = achado;
    const empresa = await this.prisma.empresa.findUniqueOrThrow({
      where: { id: empresaId },
      select: { id: true, grupoEconomicoId: true, cnpj: true },
    });
    const { quem, nome } = transporteDaCompra(
      doc,
      ctes[0]?.emitenteNome ?? null,
      await regrasDeEntrega(this.prisma, this.parametros, empresa),
    );
    if (quem !== 'transportadora') return nada;

    const entregaSituacao = (doc.entregaSituacao ??
      'aguardando') as SituacaoEntrega;
    return {
      acompanhar: true,
      rastreioDias,
      notas: [
        {
          id: doc.id,
          numero: doc.numero ?? doc.chave.slice(25, 34),
          serie: doc.serie,
          dtEmissao: doc.dtEmissao?.toISOString() ?? null,
          emitidaEm,
          foraDoRastreio: foraDoRastreio(
            { entregaSituacao, dtEmissao: doc.dtEmissao },
            rastreioDias,
          ),
          transportadoraNome: nome,
          transportadoraDocumento: doc.transportadoraDocumento,
          entregaSituacao,
          entregueEm: doc.entregueEm?.toISOString() ?? null,
          rastreioEm: doc.rastreioEm?.toISOString() ?? null,
          rastreioErro: doc.rastreioErro,
          entregaEventos: doc.entregaEventos as EventoEntrega[] | null,
          entregaCanhoto: doc.entregaCanhoto,
          entregaAgendadaEm: doc.entregaAgendadaEm?.toISOString() ?? null,
          ctes,
        },
      ],
      // Pré-nota ainda não é a entrada.
      entrada:
        doc.notaEntrada && doc.notaEntrada.classificacao !== 'pre_nota'
          ? { em: doc.notaEntrada.dtEntrada?.toISOString() ?? null }
          : null,
    };
  }
}
