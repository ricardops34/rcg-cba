import type { jsPDF } from 'jspdf';
import { desenharDanfe } from '../notas-saida/danfe-pdf';
import { NfeXmlInvalidoError, extrairNfe } from '../notas-saida/nfe-xml';
import { extrairCte } from './cte-xml';
import { desenharDacte } from './dacte-pdf';

/**
 * Como imprimir o documento recebido: DANFE na NF-e, DACTE no CT-e. Null sem
 * XML; XML ilegível, CT-e OS ou NFS-e lança `NfeXmlInvalidoError`. O cancelamento
 * vem da Central: ele chega num evento à parte, e o XML continua "autorizado".
 */
export function desenhoDoDocumento(doc: {
  modelo: string;
  situacaoSefaz: string | null;
  xml: { conteudo: string } | null;
}): ((pdf: jsPDF) => void) | null {
  if (!doc.xml) return null;
  if (doc.modelo === 'NFSE') {
    throw new NfeXmlInvalidoError('a NFS-e ainda não tem impressão.');
  }
  const cancelado = doc.situacaoSefaz === 'cancelada';
  if (doc.modelo === '55') {
    const nfe = extrairNfe(doc.xml.conteudo);
    nfe.cancelada ||= cancelado;
    return (pdf) => desenharDanfe(pdf, nfe);
  }
  const cte = extrairCte(doc.xml.conteudo);
  cte.cancelado = cancelado;
  return (pdf) => desenharDacte(pdf, cte);
}
