import { ehComprovanteSsw } from './canhoto-ssw';
import { normalizar } from './entrega';

/**
 * E-mail de fatura que a transportadora manda pelo SSW ("Segue fatura nº ...
 * referente aos serviços de transporte realizados por <transportadora>"). A
 * lista "Imagem (jpg) dos Comprovantes de Entrega" traz, por CT-e, a nota e o
 * link do comprovante: `CGR029517-5 - NF 118391 <cliente>`.
 * (docs/planos/2026-12-17-canhoto-email-fatura-ssw.md)
 */
export type FaturaSsw = {
  transportadora: string | null;
  comprovantes: { nf: string; link: string }[];
};

/** Cabeçalhos de um bloco MIME, com as linhas dobradas juntadas. */
function cabecalhos(bloco: string) {
  const mapa = new Map<string, string>();
  for (const linha of bloco.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const m = /^([\w-]+):\s*(.*)$/.exec(linha);
    if (m && !mapa.has(m[1].toLowerCase())) {
      mapa.set(m[1].toLowerCase(), m[2].trim());
    }
  }
  return mapa;
}

function decodificar(corpo: string, cte: string, charset: string): string {
  let bytes: Buffer;
  if (/base64/i.test(cte)) {
    bytes = Buffer.from(corpo.replace(/\s/g, ''), 'base64');
  } else if (/quoted-printable/i.test(cte)) {
    const semQuebra = corpo.replace(/=\r?\n/g, '');
    bytes = Buffer.from(
      semQuebra.replace(/=([0-9A-F]{2})/gi, (_, h: string) =>
        String.fromCharCode(parseInt(h, 16)),
      ),
      'latin1',
    );
  } else {
    bytes = Buffer.from(corpo, 'latin1');
  }
  return bytes.toString(/utf-?8/i.test(charset) ? 'utf8' : 'latin1');
}

/** As partes de texto (HTML ou não) da mensagem, já decodificadas. */
export function partesDeTexto(fonte: string, nivel = 0): string[] {
  if (nivel > 5) return [];
  const sep = /\r?\n\r?\n/.exec(fonte);
  if (!sep) return [];
  const cab = cabecalhos(fonte.slice(0, sep.index));
  const corpo = fonte.slice(sep.index + sep[0].length);
  const tipo = cab.get('content-type') ?? 'text/plain';
  const fronteira = /boundary="?([^";]+)"?/i.exec(tipo)?.[1];
  if (/^multipart\//i.test(tipo) && fronteira) {
    return corpo
      .split(`--${fronteira}`)
      .slice(1)
      .filter((p) => !p.startsWith('--'))
      .flatMap((p) => partesDeTexto(p.replace(/^\r?\n/, ''), nivel + 1));
  }
  if (!/^text\//i.test(tipo)) return [];
  const charset = /charset="?([^";]+)"?/i.exec(tipo)?.[1] ?? '';
  return [
    decodificar(corpo, cab.get('content-transfer-encoding') ?? '', charset),
  ];
}

const semTags = (html: string) =>
  html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();

/** Lê a fatura de uma mensagem; `null` se não for o e-mail de fatura do SSW. */
export function lerFaturaSsw(fonte: string): FaturaSsw | null {
  const html = partesDeTexto(fonte).find((p) => /<a\s/i.test(p));
  if (!html) return null;
  const comprovantes: FaturaSsw['comprovantes'] = [];
  const vistos = new Set<string>();
  for (const m of html.matchAll(
    /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
  )) {
    const link = m[1].replace(/&amp;/g, '&').trim();
    const nf = /\bNF\s*:?\s*0*(\d{1,9})\b/i.exec(semTags(m[2]))?.[1];
    if (!nf || !ehComprovanteSsw(link) || vistos.has(nf)) continue;
    vistos.add(nf);
    comprovantes.push({ nf, link });
  }
  if (!comprovantes.length) return null;
  const transportadora =
    /realizados por\s+(.+?)\s*(?:\.|Para imprimir|$)/i
      .exec(semTags(html))?.[1]
      ?.slice(0, 120) ?? null;
  return { transportadora, comprovantes };
}

/** Palavras que não identificam a transportadora. */
const GENERICAS = new Set([
  'TRANSPORTES',
  'TRANSPORTE',
  'TRANSP',
  'TRANSPORTADORA',
  'EXPRESSO',
  'RODOVIARIO',
  'RODOVIARIOS',
  'CARGAS',
  'LOGISTICA',
  'LTDA',
  'EIRELI',
  'ME',
  'SA',
  'S',
  'A',
  'E',
  'DE',
  'DA',
  'DO',
]);

const palavras = (nome: string | null) =>
  normalizar(nome)
    .replace(/[^A-Z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter((p) => p.length >= 2 && !GENERICAS.has(p));

/**
 * O nome que a transportadora usa no e-mail ("Ms Fama Transportes") bate com
 * o da nota ("MS FAMA TRANSPORTES LTDA")? Todas as palavras que identificam o
 * do e-mail precisam estar no da nota.
 */
export function mesmaTransportadora(
  doEmail: string | null,
  daNota: string | null,
): boolean {
  const chave = palavras(doEmail);
  const nota = new Set(palavras(daNota));
  return chave.length > 0 && chave.every((p) => nota.has(p));
}
