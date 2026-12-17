import { motivoUrlNaoPublica } from '../../common/external-http/url-publica';

const TEMPO_LIMITE_MS = 20_000;
const MAX_RESPOSTA = 8 * 1024 * 1024;

export type RespostaServico =
  | { ok: true; status: number; texto: string }
  /** `semResposta`: pode ter chegado lá; quem pede coleta precisa saber. */
  | { ok: false; motivo: string; semResposta: boolean };

/**
 * POST para um serviço de transportadora. Não lança. O endereço vem
 * de um cadastro, então não pode alcançar a rede interna (SEC-20).
 */
export async function postarNoServico(
  url: string,
  corpo: string,
  cabecalhos: Record<string, string>,
): Promise<RespostaServico> {
  const recusa = await motivoUrlNaoPublica(url).catch(
    () => 'endereço do serviço não encontrado',
  );
  if (recusa) return { ok: false, motivo: recusa, semResposta: false };
  try {
    const resposta = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      headers: cabecalhos,
      body: corpo,
      signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
    });
    const bytes = Buffer.from(await resposta.arrayBuffer());
    if (bytes.length > MAX_RESPOSTA) {
      return {
        ok: false,
        motivo: 'resposta grande demais',
        semResposta: true,
      };
    }
    // Os webservices SOAP respondem em ISO-8859-1; a API, em UTF-8.
    const latin1 = /8859-1/i.test(
      (resposta.headers.get('content-type') ?? '') +
        bytes.subarray(0, 120).toString('latin1'),
    );
    return {
      ok: true,
      status: resposta.status,
      texto: bytes.toString(latin1 ? 'latin1' : 'utf8'),
    };
  } catch (e) {
    return {
      ok: false,
      motivo:
        e instanceof Error && e.name === 'TimeoutError'
          ? 'O serviço da transportadora demorou para responder'
          : 'Não foi possível falar com o serviço da transportadora',
      semResposta: true,
    };
  }
}
