import type { EventoEntrega, SituacaoEntrega } from '@plataforma/contracts';

/** Quem leva a mercadoria, lido do grupo `transp` da NF-e. */
export type Transporte = {
  nome: string | null;
  documento: string | null;
};

export type QuemEntrega = 'propria' | 'retira' | 'transportadora' | null;

/** Maiúsculas, sem acento e sem espaço sobrando: o texto vem digitado do ERP. */
export function normalizar(texto: string | null | undefined): string {
  return (texto ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export const raizCnpj = (documento: string | null | undefined) => {
  const digitos = (documento ?? '').replace(/\D/g, '');
  return digitos.length === 14 ? digitos.slice(0, 8) : null;
};

/**
 * Entrega própria, retirada ou transportadora (decisão do usuário, 2026-12-13:
 * há pedidos entregues pelas empresas do grupo e pedidos por transportadora).
 * Própria = CNPJ de empresa do grupo, ou nome listado no parâmetro
 * ENTREGA_PROPRIA_NOMES. `null` = a nota não diz.
 */
export function quemEntrega(
  t: Transporte,
  raizesDoGrupo: ReadonlySet<string>,
  nomesProprios: readonly string[],
): QuemEntrega {
  const nome = normalizar(t.nome);
  const raiz = raizCnpj(t.documento);
  if (raiz && raizesDoGrupo.has(raiz)) return 'propria';
  if (nome && nomesProprios.some((n) => normalizar(n) === nome)) {
    return 'propria';
  }
  if (/\bRETIRA\b/.test(nome)) return 'retira';
  return nome ? 'transportadora' : null;
}

/**
 * Situação pela linha do tempo. O número da ocorrência não serve: 85 é "saída
 * para entrega" numa transportadora e "emitido" em outra. O fim é o `tipo`
 * "Entrega"; tipo que não é "Informativo" nem "Entrega" ainda não foi visto e
 * vira ocorrência, para alguém olhar.
 */
export function situacaoPelosEventos(eventos: EventoEntrega[]): {
  situacao: SituacaoEntrega;
  entregueEm: string | null;
} {
  const entrega = eventos.find((e) => normalizar(e.tipo) === 'ENTREGA');
  if (entrega) return { situacao: 'entregue', entregueEm: entrega.em };
  const ultimo = eventos[eventos.length - 1];
  if (!ultimo) return { situacao: 'aguardando', entregueEm: null };
  const tipo = normalizar(ultimo.tipo);
  if (tipo && tipo !== 'INFORMATIVO') {
    return { situacao: 'ocorrencia', entregueEm: null };
  }
  const saiu = /SAIDA PARA ENTREGA|SAIU PARA ENTREGA|EM ROTA DE ENTREGA/.test(
    normalizar(ultimo.descricao),
  );
  return { situacao: saiu ? 'saiu_entrega' : 'em_transito', entregueEm: null };
}
