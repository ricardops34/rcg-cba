"use client";

import "leaflet/dist/leaflet.css";
import "leaflet.markercluster/dist/MarkerCluster.css";
import "leaflet.markercluster/dist/MarkerCluster.Default.css";
import "@geoman-io/leaflet-geoman-free/dist/leaflet-geoman.css";
import L from "@/components/mapa/leaflet-global";
import "leaflet.markercluster";
import "@geoman-io/leaflet-geoman-free";
import { useEffect, useMemo, useRef } from "react";
import { MapContainer, useMap } from "react-leaflet";
import type { LeadMapa } from "@plataforma/contracts";
import { CamadasBase } from "@/components/mapa/camadas-base";

export type PontoArea = [number, number];

/**
 * Balão quadrado com estrela (o mesmo formato do lead no Mapa de Clientes),
 * na cor do grupo. Aproximado (bairro/cidade, sem rua): mais apagado e com
 * contorno tracejado. Selecionado (na área desenhada): contorno escuro grosso.
 */
const icones = new Map<string, L.DivIcon>();
function iconeDoLead(cor: string, aproximado: boolean, selecionado: boolean) {
  const chave = `${cor}|${aproximado}|${selecionado}`;
  const pronto = icones.get(chave);
  if (pronto) return pronto;
  const contorno = selecionado
    ? 'stroke="#111827" stroke-width="3"'
    : aproximado
      ? `stroke="${cor}" stroke-width="1.5" stroke-dasharray="3 2"`
      : 'stroke="#fff" stroke-width="1.5"';
  const icone = L.divIcon({
    className: "",
    html: `<svg xmlns="http://www.w3.org/2000/svg" width="26" height="33" viewBox="0 0 26 33"><path d="M3 1h20a2 2 0 0 1 2 2v19a2 2 0 0 1-2 2h-6l-4 8-4-8H3a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2z" fill="${cor}" ${aproximado && !selecionado ? 'fill-opacity="0.45"' : ""} ${contorno}/><polygon points="13,5.5 15,10.2 20,10.6 16.2,13.9 17.4,18.8 13,16.2 8.6,18.8 9.8,13.9 6,10.6 11,10.2" fill="#fff"/></svg>`,
    iconSize: [26, 33],
    iconAnchor: [13, 32],
  });
  icones.set(chave, icone);
  return icone;
}

/** Enquadra os leads quando o conjunto muda (filtro novo), não a cada seleção. */
function Enquadrar({ chave, pontos }: { chave: string; pontos: [number, number][] }) {
  const map = useMap();
  const ultima = useRef<string | null>(null);
  useEffect(() => {
    if (!pontos.length || ultima.current === chave) return;
    ultima.current = chave;
    map.fitBounds(L.latLngBounds(pontos), { padding: [32, 32], maxZoom: 15 });
  }, [map, chave, pontos]);
  return null;
}

/**
 * Os leads, criados direto no Leaflet e agrupados (markercluster): com
 * milhares de pontos, um componente React por pin pesa. O clique devolve o
 * lead para o painel da tela, que é React.
 */
function CamadaLeads({
  leads,
  corDe,
  selecionados,
  destacadoId,
  onClique,
}: {
  leads: LeadMapa[];
  corDe: (l: LeadMapa) => string;
  selecionados: Set<string>;
  /** O lead aberto no painel: contorno escuro, como os da área. */
  destacadoId: string | null;
  onClique: (l: LeadMapa) => void;
}) {
  const map = useMap();
  const cliqueRef = useRef(onClique);
  useEffect(() => {
    cliqueRef.current = onClique;
  }, [onClique]);

  useEffect(() => {
    const grupo = L.markerClusterGroup({
      chunkedLoading: true,
      showCoverageOnHover: false,
      maxClusterRadius: 45,
      disableClusteringAtZoom: 17,
      spiderfyOnMaxZoom: true,
    });
    grupo.addLayers(
      leads.map((l) => {
        const m = L.marker([l.latitude, l.longitude], {
          icon: iconeDoLead(corDe(l), l.aproximada, selecionados.has(l.id) || l.id === destacadoId),
          zIndexOffset: l.id === destacadoId ? 1000 : 0,
          title: l.titulo,
        });
        m.on("click", () => cliqueRef.current(l));
        return m;
      }),
    );
    map.addLayer(grupo);
    return () => {
      map.removeLayer(grupo);
    };
  }, [map, leads, corDe, selecionados, destacadoId]);
  return null;
}

/** Desenho da área (Geoman): polígono, fechado com duplo clique. */
function Desenho({
  ativo,
  onArea,
}: {
  ativo: boolean;
  onArea: (pontos: PontoArea[]) => void;
}) {
  const map = useMap();
  const areaRef = useRef(onArea);
  useEffect(() => {
    areaRef.current = onArea;
  }, [onArea]);
  useEffect(() => {
    if (!ativo) return;
    const aoCriar = (e: { layer: L.Layer }) => {
      const anel = (e.layer as L.Polygon).getLatLngs()[0] as L.LatLng[];
      e.layer.remove();
      areaRef.current(anel.map((p) => [p.lat, p.lng]));
    };
    map.on("pm:create", aoCriar);
    map.doubleClickZoom.disable();
    map.pm.enableDraw("Polygon", { finishOn: "dblclick" });
    return () => {
      map.off("pm:create", aoCriar);
      map.pm.disableDraw();
      map.doubleClickZoom.enable();
    };
  }, [map, ativo]);
  return null;
}

/** Clique na lista: o mapa vai até o lead (zoom de rua, sem agrupamento). */
function IrPara({ foco }: { foco: { latitude: number; longitude: number; chave: number } | null }) {
  const map = useMap();
  useEffect(() => {
    if (!foco) return;
    map.flyTo([foco.latitude, foco.longitude], 17, { duration: 0.8 });
  }, [map, foco]);
  return null;
}

/** A área escolhida, desenhada por cima enquanto há seleção. */
function AreaSelecionada({ area }: { area: PontoArea[] | null }) {
  const map = useMap();
  useEffect(() => {
    if (!area) return;
    const camada = L.polygon(area, {
      color: "#111827",
      weight: 2,
      dashArray: "6 4",
      fillOpacity: 0.06,
      interactive: false,
    }).addTo(map);
    return () => {
      camada.remove();
    };
  }, [map, area]);
  return null;
}

export default function MapaLeadsLeaflet({
  leads,
  chaveFiltro,
  corDe,
  selecionados,
  destacadoId,
  foco,
  desenhando,
  area,
  onClique,
  onArea,
}: {
  leads: LeadMapa[];
  /** Muda quando o filtro muda: o mapa se reenquadra. */
  chaveFiltro: string;
  corDe: (l: LeadMapa) => string;
  selecionados: Set<string>;
  destacadoId: string | null;
  foco: { latitude: number; longitude: number; chave: number } | null;
  desenhando: boolean;
  area: PontoArea[] | null;
  onClique: (l: LeadMapa) => void;
  onArea: (pontos: PontoArea[]) => void;
}) {
  const pontos = useMemo(
    () => leads.map((l) => [l.latitude, l.longitude] as [number, number]),
    [leads],
  );
  return (
    <MapContainer center={[-15.78, -47.93]} zoom={4} className="size-full" scrollWheelZoom>
      <CamadasBase />
      <Enquadrar chave={chaveFiltro} pontos={pontos} />
      <CamadaLeads
        leads={leads}
        corDe={corDe}
        selecionados={selecionados}
        destacadoId={destacadoId}
        onClique={onClique}
      />
      <IrPara foco={foco} />
      <Desenho ativo={desenhando} onArea={onArea} />
      <AreaSelecionada area={area} />
    </MapContainer>
  );
}
