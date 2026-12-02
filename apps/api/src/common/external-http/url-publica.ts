import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { ipv4Reservado, urlHttpsPublica } from '@plataforma/contracts';

/**
 * Trava na hora da chamada para endereços que a empresa configura e o servidor
 * chama (SEC-20: Nominatim, Geocoding, OSRM). O schema da tela já recusa rede
 * interna, mas o mesmo parâmetro pode ser gravado pela tela genérica de
 * Parâmetros, e um domínio público pode apontar para IP interno: aqui vale o
 * IP resolvido.
 *
 * Devolve o motivo da recusa, em português, ou `null` se pode chamar.
 */
export async function motivoUrlNaoPublica(
  endereco: string,
): Promise<string | null> {
  if (!urlHttpsPublica(endereco)) {
    return 'endereço recusado: use https em endereço público (rede interna não é aceita)';
  }
  const host = new URL(endereco).hostname;
  try {
    const enderecos = await lookup(host, { all: true, verbatim: true });
    if (
      enderecos.length === 0 ||
      enderecos.some((e) => ipReservado(e.address))
    ) {
      return 'endereço recusado: o nome aponta para a rede interna';
    }
  } catch {
    // Nome que não resolve: o fetch falharia do mesmo jeito; a mensagem dele
    // é mais útil para quem configura.
    return null;
  }
  return null;
}

function ipReservado(ip: string): boolean {
  if (isIP(ip) === 4) return ipv4Reservado(ip);
  const v6 = ip.toLowerCase();
  const mapeado = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v6);
  if (mapeado) return ipv4Reservado(mapeado[1]);
  return (
    v6 === '::' ||
    v6 === '::1' ||
    v6.startsWith('fe8') ||
    v6.startsWith('fe9') ||
    v6.startsWith('fea') ||
    v6.startsWith('feb') ||
    v6.startsWith('fc') ||
    v6.startsWith('fd')
  );
}

/**
 * Mesmo endereço de serviço, ignorando espaços, barras no fim e caixa. Base da
 * regra "a chave guardada só segue para o endereço em que foi cadastrada"
 * (SEC-18 WhatsApp, SEC-21 agente, GEO_URL).
 */
export function mesmoEndereco(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  const normalizar = (u: string | null | undefined) =>
    (u ?? '').trim().replace(/\/+$/, '').toLowerCase();
  return normalizar(a) === normalizar(b);
}
