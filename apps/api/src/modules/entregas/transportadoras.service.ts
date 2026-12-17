import { Injectable, NotFoundException } from '@nestjs/common';
import type { TransportadoraQuery } from '@plataforma/contracts';
import {
  Prisma,
  PrismaService,
  type TenantTx,
} from '../../common/prisma/prisma.service';
import {
  buildPaginatedResult,
  paginationToSkipTake,
} from '../../common/pagination/paginate';

const SORT_FIELDS = new Set([
  'codigoErp',
  'nome',
  'cnpjCpf',
  'municipio',
  'prazoEntregaDias',
  'ativo',
]);

/** Senhas, token e o que está ligado: só pela rota da integração. */
const SEM_INTEGRACAO = {
  integracao: true,
  acessoSenhaCifrada: true,
  rastreioSenhaCifrada: true,
  avisoTokenHash: true,
  avisoTokenCifrado: true,
  avisosRecebidos: true,
} as const;

export type FornecedorLigado = {
  id: string;
  codigoErp: string | null;
  razaoSocial: string;
};

const digitos = (v: string | null | undefined) => (v ?? '').replace(/\D/g, '');

/**
 * Fornecedor (SA2) de cada CNPJ/CPF. A ligação é calculada na leitura, e não
 * gravada: a SA4 não guarda o código do fornecedor, e assim o cadastro que
 * chegar depois se liga sozinho. Com mais de um, vale o ativo mais antigo.
 */
export async function fornecedoresPorDocumento(
  tx: TenantTx,
  empresaId: string,
  documentos: (string | null)[],
): Promise<Map<string, FornecedorLigado>> {
  const docs = [...new Set(documentos.map(digitos).filter(Boolean))];
  const mapa = new Map<string, FornecedorLigado>();
  if (!docs.length) return mapa;
  const achados = await tx.fornecedor.findMany({
    where: { empresaId, deletedAt: null, cnpjCpf: { in: docs } },
    select: { id: true, codigoErp: true, razaoSocial: true, cnpjCpf: true },
    orderBy: [{ ativo: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }],
  });
  for (const { cnpjCpf, ...f } of achados)
    if (cnpjCpf && !mapa.has(cnpjCpf)) mapa.set(cnpjCpf, f);
  return mapa;
}

/** Cadastro de Transportadoras: espelho da SA4; aqui só se edita o prazo. */
@Injectable()
export class TransportadorasService {
  constructor(private readonly prisma: PrismaService) {}

  listar(empresaId: string, query: TransportadoraQuery) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const contem = (v: string) => ({
        contains: v,
        mode: 'insensitive' as const,
      });
      const doc = digitos(query.search);
      const where: Prisma.TransportadoraWhereInput = {
        empresaId,
        deletedAt: null,
        ...(query.ativo !== undefined ? { ativo: query.ativo } : {}),
        ...(query.search
          ? {
              OR: [
                { nome: contem(query.search) },
                { nomeFantasia: contem(query.search) },
                { codigoErp: contem(query.search) },
                ...(doc ? [{ cnpjCpf: { contains: doc } }] : []),
              ],
            }
          : {}),
      };
      const campo =
        query.sortBy && SORT_FIELDS.has(query.sortBy) ? query.sortBy : 'nome';
      const [linhas, total] = await Promise.all([
        tx.transportadora.findMany({
          where,
          omit: SEM_INTEGRACAO,
          ...paginationToSkipTake(query),
          orderBy: [{ [campo]: query.sortOrder }, { id: 'asc' }],
        }),
        tx.transportadora.count({ where }),
      ]);
      const forn = await fornecedoresPorDocumento(
        tx,
        empresaId,
        linhas.map((t) => t.cnpjCpf),
      );
      return buildPaginatedResult(
        linhas.map((t) => ({
          ...t,
          fornecedor: forn.get(digitos(t.cnpjCpf)) ?? null,
        })),
        total,
        query,
      );
    });
  }

  detalhar(empresaId: string, id: string) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const t = await tx.transportadora.findFirst({
        where: { id, empresaId, deletedAt: null },
        omit: SEM_INTEGRACAO,
      });
      if (!t) throw new NotFoundException('Transportadora não encontrada');
      const forn = await fornecedoresPorDocumento(tx, empresaId, [t.cnpjCpf]);
      return { ...t, fornecedor: forn.get(digitos(t.cnpjCpf)) ?? null };
    });
  }

  async salvarPrazo(
    empresaId: string,
    usuarioId: string,
    id: string,
    prazoEntregaDias: number | null,
  ) {
    await this.prisma.withTenant(empresaId, async (tx) => {
      const { count } = await tx.transportadora.updateMany({
        where: { id, empresaId, deletedAt: null },
        data: { prazoEntregaDias, updatedBy: usuarioId },
      });
      if (!count) throw new NotFoundException('Transportadora não encontrada');
    });
    return this.detalhar(empresaId, id);
  }
}
