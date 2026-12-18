import { motivoUrlNaoPublica } from '../../common/external-http/url-publica';

const TEMPO_LIMITE_MS = 20_000;
const MAX_PAGINA = 512 * 1024;
/** Mesmo teto da foto que vem no aviso da transportadora. */
const MAX_FOTO = 5 * 1024 * 1024;
const HOST_SSW = 'ssw.inf.br';

export type FotoCanhoto = { conteudo: Buffer; extensao: 'jpg' | 'png' };

/**
 * O link do comprovante do SSW (`/2/comprovante?...`) abre uma página com a
 * foto em `<img src=".../cgi-local/ssw0637?...">`, que responde o JPEG sem
 * login. Só vale endereço do próprio SSW: o link vem da transportadora (aviso
 * ou rastreio) e não pode levar o servidor a outro lugar.
 */
export function ehComprovanteSsw(link: string | null | undefined): boolean {
  const u = urlDoSsw(link);
  return !!u && /^\/2\/comprovante$/i.test(u.pathname);
}

function urlDoSsw(link: string | null | undefined): URL | null {
  if (!link) return null;
  try {
    const u = new URL(link.trim());
    return u.protocol === 'https:' && u.hostname.toLowerCase() === HOST_SSW
      ? u
      : null;
  } catch {
    return null;
  }
}

/** Endereço da foto dentro da página do comprovante. */
export function fotoNaPagina(html: string): string | null {
  for (const m of html.matchAll(/<img[^>]+src\s*=\s*["']([^"']+)["']/gi)) {
    const src = m[1].replace(/&amp;/g, '&');
    const u = urlDoSsw(src);
    if (u && /\/cgi-local\/ssw\d+$/i.test(u.pathname)) return u.toString();
  }
  return null;
}

/** A foto, conferida pelos primeiros bytes. */
export function lerFoto(bytes: Buffer): FotoCanhoto | null {
  if (!bytes.length || bytes.length > MAX_FOTO) return null;
  const inicio = bytes.subarray(0, 4).toString('hex');
  if (inicio.startsWith('ffd8ff')) return { conteudo: bytes, extensao: 'jpg' };
  if (inicio === '89504e47') return { conteudo: bytes, extensao: 'png' };
  return null;
}

async function baixar(url: string, teto: number): Promise<Buffer | null> {
  if (!urlDoSsw(url)) return null;
  if (await motivoUrlNaoPublica(url).catch(() => 'sem endereço')) return null;
  const r = await fetch(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
  });
  if (!r.ok) return null;
  const tamanho = Number(r.headers.get('content-length') ?? 0);
  if (tamanho > teto) return null;
  const bytes = Buffer.from(await r.arrayBuffer());
  return bytes.length > teto ? null : bytes;
}

/**
 * Baixa a foto do canhoto a partir do link do comprovante do SSW. `null` se
 * o link não for do SSW, a página não tiver a foto ou o SSW não responder.
 * Não lança.
 */
export async function baixarCanhotoSsw(
  link: string,
): Promise<FotoCanhoto | null> {
  if (!ehComprovanteSsw(link)) return null;
  try {
    const pagina = await baixar(link.trim(), MAX_PAGINA);
    const foto = pagina && fotoNaPagina(pagina.toString('latin1'));
    if (!foto) return null;
    const bytes = await baixar(foto, MAX_FOTO);
    return bytes ? lerFoto(bytes) : null;
  } catch {
    return null;
  }
}
