import { raizCnpj, type QuemEntrega, type Transporte } from './entrega';

export type TransporteDaCompra = {
  modalidadeFrete: string | null;
  transportadoraNome: string | null;
  transportadoraDocumento: string | null;
  emitenteDocumento: string | null;
};

/**
 * Quem traz a mercadoria comprada. Sem transportadora na nota, vale a do CT-e
 * que cita a nota (só existe com frete pago pela empresa). Carro do próprio
 * fornecedor (modFrete 3, ou ele mesmo como transportador) e o da empresa
 * (modFrete 4) não têm o que acompanhar.
 */
export function transporteDaCompra(
  nota: TransporteDaCompra,
  emitenteDoCte: string | null,
  quemLeva: (t: Transporte) => QuemEntrega,
): { quem: QuemEntrega; nome: string | null } {
  if (!nota.transportadoraNome || nota.modalidadeFrete === '9') {
    return emitenteDoCte
      ? { quem: 'transportadora', nome: emitenteDoCte }
      : { quem: null, nome: null };
  }
  const nome = nota.transportadoraNome;
  const raiz = raizCnpj(nota.transportadoraDocumento);
  if (
    ['3', '4'].includes(nota.modalidadeFrete ?? '') ||
    (raiz && raiz === raizCnpj(nota.emitenteDocumento))
  ) {
    return { quem: 'propria', nome };
  }
  return {
    quem: quemLeva({ nome, documento: nota.transportadoraDocumento }),
    nome,
  };
}

/**
 * Documentos que são compra: NF-e autorizada que o fornecedor emitiu. Cliente
 * sem cadastro de fornecedor é devolução de venda; `tipoNf` 0 é nota de entrada
 * da própria empresa.
 */
export const WHERE_NF_DE_COMPRA = {
  modelo: '55',
  deletedAt: null,
  AND: [
    { OR: [{ tipoNf: null }, { tipoNf: { not: '0' } }] },
    { OR: [{ fornecedorId: { not: null } }, { clienteId: null }] },
    { OR: [{ situacaoSefaz: null }, { situacaoSefaz: 'autorizada' }] },
  ],
};
