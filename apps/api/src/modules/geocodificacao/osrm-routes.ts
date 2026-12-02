import { motivoUrlNaoPublica } from '../../common/external-http/url-publica';
import type { PontoRota, ResultadoRoutes } from './google-routes';

/**
 * Rota pelo OSRM (OpenStreetMap, gratuito, sem trânsito em tempo real) — a
 * alternativa ao Google em GEO_ROTAS_MOTOR (30/11/2026,
 * docs/planos/2026-11-30-rotas-osrm-waze.md). Devolve o mesmo formato de
 * `calcularRotaGoogle`, para quem chama não precisar saber qual motor rodou.
 * Não lança: falha vira `{ ok: false, motivo }` em português.
 *
 * - Ordem fixa: serviço `route`.
 * - Otimizar a ordem: serviço `trip` (caixeiro-viajante), com a partida fixa
 *   e, sem retorno, o destino também fixo. Com retorno (destino = origem), o
 *   `trip` circular volta sozinho ao ponto de partida.
 *
 * A geometria sai como polyline de precisão 5, a mesma codificação do Google:
 * o mapa desenha as duas do mesmo jeito.
 */
export async function calcularRotaOsrm(
  urlBase: string,
  origem: PontoRota,
  destino: PontoRota,
  intermediarios: PontoRota[] = [],
  otimizar = false,
): Promise<ResultadoRoutes> {
  const base = urlBase.replace(/\/+$/, '');
  const circular =
    origem.latitude === destino.latitude &&
    origem.longitude === destino.longitude;
  const usarTrip = otimizar && intermediarios.length > 1;

  // OSRM recebe longitude,latitude.
  const coord = (p: PontoRota) => `${p.longitude},${p.latitude}`;
  const pontos =
    usarTrip && circular
      ? [origem, ...intermediarios]
      : [origem, ...intermediarios, destino];
  const caminho = pontos.map(coord).join(';');
  const comum = 'overview=full&geometries=polyline';
  const url = usarTrip
    ? `${base}/trip/v1/driving/${caminho}?${comum}&source=first&` +
      (circular ? 'roundtrip=true' : 'destination=last&roundtrip=false')
    : `${base}/route/v1/driving/${caminho}?${comum}`;

  const recusa = await motivoUrlNaoPublica(base);
  if (recusa) return { ok: false, motivo: `servidor OSRM: ${recusa}` };

  try {
    const resposta = await fetch(url, {
      headers: { 'User-Agent': 'plataforma-comercial/rotas' },
      signal: AbortSignal.timeout(20_000),
    });
    const corpo = (await resposta.json().catch(() => null)) as {
      code?: string;
      message?: string;
      routes?: Array<{
        distance?: number;
        duration?: number;
        geometry?: string;
      }>;
      trips?: Array<{
        distance?: number;
        duration?: number;
        geometry?: string;
      }>;
      waypoints?: Array<{ waypoint_index?: number }>;
    } | null;
    const rota = usarTrip ? corpo?.trips?.[0] : corpo?.routes?.[0];
    if (!resposta.ok || corpo?.code !== 'Ok' || !rota) {
      return {
        ok: false,
        motivo: explicarErroOsrm(
          corpo?.code ?? `HTTP ${resposta.status}`,
          corpo?.message ?? 'sem rota',
        ),
      };
    }

    let ordemIntermediarios: number[] | null = null;
    if (usarTrip) {
      // `waypoints[i].waypoint_index` é a posição do ponto de entrada i na
      // viagem. Os intermediários são as entradas 1..n.
      const posicoes = intermediarios.map(
        (_, i) => corpo.waypoints?.[i + 1]?.waypoint_index,
      );
      if (posicoes.every((p) => typeof p === 'number')) {
        ordemIntermediarios = intermediarios
          .map((_, i) => i)
          .sort((a, b) => posicoes[a] - posicoes[b]);
      }
    }

    return {
      ok: true,
      distanciaMetros: rota.distance != null ? Math.round(rota.distance) : null,
      duracaoSegundos: rota.duration != null ? Math.round(rota.duration) : null,
      polilinha: rota.geometry ?? null,
      ordemIntermediarios,
    };
  } catch (erro) {
    return {
      ok: false,
      motivo: `sem resposta do servidor OSRM (${(erro as Error).message})`,
    };
  }
}

/** O que fazer quando o OSRM recusa, em português. */
export function explicarErroOsrm(codigo: string, mensagem: string): string {
  if (codigo === 'NoRoute' || codigo === 'NoTrips') {
    return 'não há caminho pelas ruas entre os pontos';
  }
  if (codigo === 'NoSegment') {
    return 'algum ponto está longe de qualquer rua no mapa do servidor OSRM';
  }
  if (codigo === 'TooBig') return 'pontos demais para o servidor OSRM';
  if (codigo === 'HTTP 429') {
    return 'o servidor OSRM limitou os pedidos (o de demonstração aceita 1 por segundo)';
  }
  return `${codigo}: ${mensagem}`;
}
