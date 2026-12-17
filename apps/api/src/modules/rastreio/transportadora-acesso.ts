import {
  INTEGRACAO_DESLIGADA,
  transportadoraIntegracaoConfigSchema,
  type TransportadoraIntegracaoConfig,
} from '@plataforma/contracts';
import type { PrismaService } from '../../common/prisma/prisma.service';
import { abrirParametro } from '../parametros/parametros-cripto';
import { normalizar, raizCnpj } from './entrega';

/** O que está ligado na transportadora; gravação antiga ou vazia = desligada. */
export function lerIntegracao(
  gravado: unknown,
): TransportadoraIntegracaoConfig {
  const lido = transportadoraIntegracaoConfigSchema.safeParse({
    ...INTEGRACAO_DESLIGADA,
    ...(gravado && typeof gravado === 'object' ? gravado : {}),
  });
  return lido.success ? lido.data : INTEGRACAO_DESLIGADA;
}

/** Senha gravada, ou nula se não há ou se a chave de cifra mudou. */
export function abrirSenha(cifrada: string | null): string | null {
  if (!cifrada) return null;
  try {
    return abrirParametro(cifrada) || null;
  } catch {
    return null;
  }
}

export type AcessoTransportadora = {
  raiz: string | null;
  nome: string;
  dominio: string;
  senha: string | null;
};

/** Transportadoras com o rastreio com senha ligado. */
export async function acessosAoRastreio(
  prisma: PrismaService,
  empresaId: string,
): Promise<AcessoTransportadora[]> {
  const linhas = await prisma.withTenant(empresaId, (tx) =>
    tx.transportadora.findMany({
      where: {
        empresaId,
        deletedAt: null,
        ativo: true,
        integracao: { path: ['rastrearComSenha'], equals: true },
      },
      select: {
        nome: true,
        cnpjCpf: true,
        integracao: true,
        rastreioSenhaCifrada: true,
      },
    }),
  );
  return linhas.map((t) => ({
    raiz: raizCnpj(t.cnpjCpf),
    nome: normalizar(t.nome),
    dominio: lerIntegracao(t.integracao).dominio,
    senha: abrirSenha(t.rastreioSenhaCifrada),
  }));
}
