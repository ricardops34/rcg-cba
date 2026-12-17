import { request } from 'node:https';
import {
  enderecoPermitido,
  type ChaveServicoExterno,
  type FonteEndereco,
} from '@plataforma/contracts';
import { RAIZES_SEFAZ } from '../../modules/central-notas/sefaz/sefaz-raizes';
import { motivoUrlNaoPublica } from '../external-http/url-publica';

const TEMPO_LIMITE_MS = 30_000;
const MAX_PAGINA = 4 * 1024 * 1024;
const MAX_SALTOS = 6;

type Resposta = {
  status: number;
  destino: string | null;
  cookies: string[];
  texto: string;
};

/** GET com as raízes da SEFAZ, que o Node sozinho não traz todas. */
async function buscar(url: string, cookie: string): Promise<Resposta> {
  const recusa = await motivoUrlNaoPublica(url);
  if (recusa) throw new Error(recusa);
  return new Promise((resolve, reject) => {
    const req = request(
      url,
      {
        method: 'GET',
        ca: RAIZES_SEFAZ,
        agent: false,
        timeout: TEMPO_LIMITE_MS,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; plataforma-comercial/1.0)',
          Accept: 'text/html,text/xml,*/*',
          ...(cookie ? { Cookie: cookie } : {}),
        },
      },
      (res) => {
        const partes: Buffer[] = [];
        let total = 0;
        res.on('data', (p: Buffer) => {
          total += p.length;
          if (total > MAX_PAGINA)
            req.destroy(new Error('página grande demais'));
          else partes.push(p);
        });
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            destino: res.headers.location ?? null,
            cookies: (res.headers['set-cookie'] ?? []).map(
              (c) => c.split(';')[0],
            ),
            texto: Buffer.concat(partes).toString('utf8'),
          }),
        );
        res.on('error', reject);
      },
    );
    req.on('timeout', () => req.destroy(new Error('a página não respondeu')));
    req.on('error', reject);
    req.end();
  });
}

/** Página oficial. O portal da NF-e só abre com o cookie que ele mesmo dá. */
export async function lerPagina(pagina: string): Promise<string> {
  let url = pagina;
  const cookies = new Map<string, string>();
  const origem = new URL(pagina).hostname;
  for (let salto = 0; salto <= MAX_SALTOS; salto++) {
    const r = await buscar(url, [...cookies.values()].join('; '));
    for (const c of r.cookies) cookies.set(c.split('=')[0], c);
    if (r.status >= 300 && r.status < 400 && r.destino) {
      const proxima = new URL(r.destino, url);
      // Redirecionado para outro site: não é mais a página oficial.
      if (proxima.hostname !== origem) {
        throw new Error('a página oficial mudou de site');
      }
      url = proxima.href;
      continue;
    }
    if (r.status !== 200) {
      throw new Error(`a página oficial respondeu HTTP ${r.status}`);
    }
    return r.texto;
  }
  throw new Error('a página oficial não abriu');
}

/**
 * O serviço está no ar nesse endereço? Recusar por falta de certificado também
 * é resposta: com HTTP 403, ou encerrando a conexão com um alerta TLS.
 */
export async function respondeEm(url: string): Promise<boolean> {
  return buscar(url, '').then(
    (r) => r.status < 500 && r.status !== 404,
    (e: NodeJS.ErrnoException) => /ALERT/.test(e.code ?? ''),
  );
}

/**
 * O endereço que a página oficial informa, ou `null` se não dá para saber com
 * segurança (nenhum, mais de um, ou fora do domínio do serviço).
 */
export function acharEndereco(
  chave: ChaveServicoExterno,
  fonte: FonteEndereco,
  texto: string,
): string | null {
  const achados = candidatos(fonte, texto)
    .map((u) => u.trim().replace(/\?wsdl$/i, ''))
    .filter((u) => enderecoPermitido(chave, u));
  const unicos = [...new Set(achados)];
  return unicos.length === 1 ? unicos[0] : null;
}

function candidatos(fonte: FonteEndereco, texto: string): string[] {
  const todos = (re: RegExp, t = texto) => [...t.matchAll(re)];
  switch (fonte.tipo) {
    case 'portal': {
      // Uma tabela por autorizador; a nossa é a do Ambiente Nacional.
      const inicio = texto.indexOf('name="AN"');
      if (inicio < 0) return [];
      const fim = texto.indexOf('</table>', inicio);
      const linhas = todos(
        /<td[^>]*>([^<]*)<\/td>\s*<td[^>]*>([^<]*)<\/td>\s*<td[^>]*>([^<]*)<\/td>/g,
        texto.slice(inicio, fim < 0 ? undefined : fim),
      )
        .filter((l) => l[1].trim() === fonte.servico)
        .map((l) => ({ versao: Number(l[2]) || 0, url: l[3] }));
      const maior = Math.max(...linhas.map((l) => l.versao));
      return linhas.filter((l) => l.versao === maior).map((l) => l.url);
    }
    case 'endpoint':
      return todos(
        /<h2[^>]*>\s*Endpoint\s*<\/h2>\s*<a[^>]*>\s*(https:\/\/[^<\s]+)/gi,
      ).map((m) => m[1]);
    case 'wsdl':
      return todos(/<\w+:address\s+location="(https:\/\/[^"]+)"/gi).map(
        (m) => m[1],
      );
    case 'nfse':
      return todos(
        /(https:\/\/[\w.-]+\/contribuintes\/)docs\/index(?:\.html)?/gi,
      )
        .map((m) => `${m[1]}DFe/`)
        .filter((u) => u.includes('producaorestrita') === fonte.restrita);
  }
}
