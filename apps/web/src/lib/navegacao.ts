import { toast } from "sonner";
import { ApiError } from "@/lib/api-client";

/**
 * Links que abrem a navegação no celular (docs/planos/2026-11-30-rotas-osrm-waze.md).
 * Quais aparecem é da empresa: GEO_NAVEGAR_GOOGLE e GEO_NAVEGAR_WAZE, que
 * chegam em `GeocodificacaoEmpresaLocal.navegacao`.
 */
export type PontoNavegacao = [latitude: number, longitude: number];

const p = (x: PontoNavegacao) => `${x[0]},${x[1]}`;

/**
 * Google Maps com paradas. O link aceita poucas paradas intermediárias,
 * então a rota vai em trechos de até 10 pontos.
 */
export function linksGoogleMaps(pontos: PontoNavegacao[]): string[] {
  const trechos: string[] = [];
  for (let i = 0; i < pontos.length - 1; i += 9) {
    const trecho = pontos.slice(i, i + 10);
    const [origem, ...resto] = trecho;
    const destino = resto[resto.length - 1];
    const meio = resto.slice(0, -1);
    trechos.push(
      `https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=${p(origem)}&destination=${p(destino)}` +
        (meio.length ? `&waypoints=${meio.map(p).join("|")}` : ""),
    );
  }
  return trechos;
}

/** Google Maps de um ponto a outro. */
export const linkGoogleMapsTrecho = (origem: PontoNavegacao, destino: PontoNavegacao) =>
  `https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=${p(origem)}&destination=${p(destino)}`;

/**
 * Waze navegando até um destino, saindo de onde o celular está. O link do
 * Waze não aceita paradas intermediárias: numa rota, é um link por parada.
 */
export const linkWaze = (destino: PontoNavegacao) =>
  `https://waze.com/ul?ll=${p(destino)}&navigate=yes`;

/**
 * Erro da rotina de rota na tela. 409 é configuração (integração de rotas
 * não configurada, rotas desligadas): aviso, não falha. O resto — motor fora
 * do ar, limite de paradas — é erro com o motivo. Nunca há rota substituta.
 */
export function avisarErroRota(err: unknown) {
  if (err instanceof ApiError && err.status === 409) toast.warning(err.message);
  else toast.error(err instanceof ApiError ? err.message : "Não foi possível calcular a rota");
}
