import type { jsPDF } from 'jspdf';
import type { PrismaService } from '../../common/prisma/prisma.service';
import { desenharDanfe } from '../notas-saida/danfe-pdf';
import { extrairNfe } from '../notas-saida/nfe-xml';
import { extrairCte } from './cte-xml';
import { desenharDacte } from './dacte-pdf';
import {
  codigosDeMunicipio,
  extrairDanfse,
  type Municipios,
} from './danfse-dados';
import { desenharDanfse } from './danfse-pdf';

type Impresso = {
  modelo: string;
  situacaoSefaz: string | null;
  xml: { conteudo: string } | null;
};

/** Os nomes dos municípios que as NFS-e trazem só em código IBGE. */
export async function municipiosDosImpressos(
  db: Pick<PrismaService, 'municipio'>,
  docs: Impresso[],
): Promise<Municipios> {
  const codigos = new Set(
    docs.flatMap((d) =>
      d.modelo === 'NFSE' && d.xml ? codigosDeMunicipio(d.xml.conteudo) : [],
    ),
  );
  if (!codigos.size) return new Map();
  const rows = await db.municipio.findMany({
    where: { codigoIbge: { in: [...codigos] } },
    select: { codigoIbge: true, descricao: true },
  });
  return new Map(rows.map((m) => [m.codigoIbge!, m.descricao]));
}

/**
 * Como imprimir o documento recebido: DANFE na NF-e, DACTE no CT-e, DANFSe
 * na NFS-e. Null sem XML; XML ilegível ou de modelo não impresso (CT-e OS e
 * NFS-e do DANFSe Especial) lança `NfeXmlInvalidoError`. O cancelamento
 * vem da Central: ele chega num evento à parte, e o XML continua "autorizado".
 */
export function desenhoDoDocumento(
  doc: Impresso,
  municipios: Municipios,
): ((pdf: jsPDF) => void) | null {
  if (!doc.xml) return null;
  if (doc.modelo === 'NFSE') {
    const nfse = extrairDanfse(doc.xml.conteudo, municipios);
    nfse.marca =
      doc.situacaoSefaz === 'substituida'
        ? 'SUBSTITUÍDA'
        : doc.situacaoSefaz === 'cancelada'
          ? 'CANCELADA'
          : null;
    return (pdf) => desenharDanfse(pdf, nfse);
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
