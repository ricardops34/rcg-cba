"use client";

import "leaflet/dist/leaflet.css";
import "leaflet.markercluster/dist/MarkerCluster.css";
import "leaflet.markercluster/dist/MarkerCluster.Default.css";
import L from "@/components/mapa/leaflet-global";
import "leaflet.markercluster";
import "leaflet.heat";
import { useEffect, useMemo, useRef, useState } from "react";
import { MapContainer, Marker, Popup, Tooltip, useMap } from "react-leaflet";
import { CamadasBase } from "@/components/mapa/camadas-base";
import {
  LEAD_SITUACAO_LABEL,
  LEAD_TEMPERATURA_LABEL,
  type PosicaoClienteMapaLead,
  type PosicaoClienteMapaPin,
} from "@plataforma/contracts";
import { dataCivilBr } from "@/lib/data";
import { COR_LEAD } from "./mapa-clientes-cores";

export type PinColorido = { pin: PosicaoClienteMapaPin; cor: string; rotuloGrupo: string };

const moeda = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/**
 * Pin em SVG (divIcon), sem as imagens padrão do Leaflet — elas dependem de
 * caminho de arquivo que o bundler do Next não resolve, e não mudam de cor.
 * Bloqueado leva um traço no lugar do ponto, para não depender só da cor.
 */
const icones = new Map<string, L.DivIcon>();
function iconeDoPin(cor: string, bloqueado: boolean, selecionado = false) {
  const chave = `${cor}|${bloqueado}|${selecionado}`;
  let icone = icones.get(chave);
  if (!icone) {
    const miolo = selecionado
      ? '<path d="M7.5 12.2l3 3 6-6" stroke="#fff" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>'
      : bloqueado
        ? '<rect x="7.5" y="10.5" width="9" height="3" rx="1" fill="#fff"/>'
        : '<circle cx="12" cy="12" r="3.5" fill="#fff"/>';
    // Selecionado para a rota: maior e com contorno escuro.
    const [w, h] = selecionado ? [30, 42] : [24, 34];
    icone = L.divIcon({
      className: "",
      html: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 24 34"><path d="M12 33s11-11.6 11-21A11 11 0 0 0 1 12c0 9.4 11 21 11 21z" fill="${cor}" stroke="${selecionado ? "#0f172a" : "#fff"}" stroke-width="${selecionado ? 2.2 : 1.5}"/>${miolo}</svg>`,
      iconSize: [w, h],
      iconAnchor: [w / 2, h - 1],
      popupAnchor: [0, -h + 4],
    });
    icones.set(chave, icone);
  }
  return icone;
}

/**
 * Lead tem outro formato (balão quadrado com estrela), não só outra cor: dá
 * para distinguir de cliente mesmo com as cores parecidas.
 */
function iconeDoLead(aproximado = false) {
  // Aproximado (bairro/cidade, lead sem rua): mesmo formato, mais apagado e
  // com contorno tracejado — mostra a região, não a porta.
  const contorno = aproximado
    ? `stroke="${COR_LEAD}" stroke-width="1.5" stroke-dasharray="3 2" fill-opacity="0.45"`
    : 'stroke="#fff" stroke-width="1.5"';
  return L.divIcon({
    className: "",
    html: `<svg xmlns="http://www.w3.org/2000/svg" width="26" height="33" viewBox="0 0 26 33"><path d="M3 1h20a2 2 0 0 1 2 2v19a2 2 0 0 1-2 2h-6l-4 8-4-8H3a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2z" fill="${COR_LEAD}" ${contorno}/><polygon points="13,5.5 15,10.2 20,10.6 16.2,13.9 17.4,18.8 13,16.2 8.6,18.8 9.8,13.9 6,10.6 11,10.2" fill="#fff"/></svg>`,
    iconSize: [26, 33],
    iconAnchor: [13, 32],
    popupAnchor: [0, -29],
  });
}

const ICONE_EMPRESA = L.divIcon({
  className: "",
  html: '<svg xmlns="http://www.w3.org/2000/svg" width="30" height="42" viewBox="0 0 24 34"><path d="M12 33s11-11.6 11-21A11 11 0 0 0 1 12c0 9.4 11 21 11 21z" fill="#0f172a" stroke="#fff" stroke-width="1.5"/><rect x="8" y="7.5" width="8" height="8" rx="1" fill="#fff"/></svg>',
  iconSize: [30, 42],
  iconAnchor: [15, 41],
  tooltipAnchor: [0, -36],
});

/**
 * Enquadra os pontos quando os dados mudam (filtro novo). Recebe todos os
 * pontos, não só os visíveis: esconder um grupo pela legenda não mexe no zoom.
 */
function Enquadrar({ pontos }: { pontos: Array<[number, number]> }) {
  const map = useMap();
  useEffect(() => {
    if (!pontos.length) return;
    map.fitBounds(L.latLngBounds(pontos), { padding: [32, 32], maxZoom: 15 });
  }, [map, pontos]);
  return null;
}

/**
 * Os pins dos clientes, criados direto no Leaflet: com mais de mil, um
 * componente React por pin pesa, e o agrupamento (markercluster) é uma camada
 * do Leaflet. O clique abre o balão, que é React (ver `Selecionado`).
 */
function CamadaClientes({
  itens,
  agrupar,
  selecionados,
  onClique,
}: {
  itens: PinColorido[];
  agrupar: boolean;
  selecionados: Set<string> | null;
  onClique: (pin: PosicaoClienteMapaPin) => void;
}) {
  const map = useMap();
  const cliqueRef = useRef(onClique);
  useEffect(() => {
    cliqueRef.current = onClique;
  }, [onClique]);

  useEffect(() => {
    const camada: L.LayerGroup = agrupar
      ? L.markerClusterGroup({
          chunkedLoading: true,
          showCoverageOnHover: false,
          maxClusterRadius: 50,
          disableClusteringAtZoom: 17,
          spiderfyOnMaxZoom: true,
        })
      : L.layerGroup();
    const marcadores = itens.map(({ pin, cor }) => {
      const m = L.marker([pin.latitude, pin.longitude], {
        icon: iconeDoPin(cor, pin.bloqueado, !!selecionados?.has(pin.id)),
        title: pin.razaoSocial,
      });
      m.on("click", () => cliqueRef.current(pin));
      return m;
    });
    if (agrupar) (camada as L.MarkerClusterGroup).addLayers(marcadores);
    else marcadores.forEach((m) => camada.addLayer(m));
    map.addLayer(camada);
    return () => {
      map.removeLayer(camada);
    };
  }, [map, itens, agrupar, selecionados]);
  return null;
}

/** A rota no mapa: caminho (ou retas), paradas numeradas e o ponto de partida. */
export type RotaNoMapa = {
  origem: [number, number];
  retornar: boolean;
  paradas: Array<{ latitude: number; longitude: number; rotulo: string; feita?: boolean }>;
  /** Caminho pelas ruas; sem ele, retas entre as paradas. */
  caminho: Array<[number, number]> | null;
};

function iconeNumero(n: number, feita: boolean) {
  return L.divIcon({
    className: "",
    html: `<div style="width:24px;height:24px;border-radius:9999px;background:${feita ? "#16a34a" : "#0f172a"};color:#fff;font:600 12px/24px system-ui;text-align:center;border:2px solid #fff;box-shadow:0 1px 3px rgba(0,0,0,.4)">${n}</div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
    tooltipAnchor: [0, -12],
  });
}

const ICONE_ORIGEM = L.divIcon({
  className: "",
  html: '<div style="width:18px;height:18px;border-radius:4px;background:#2563eb;border:3px solid #fff;box-shadow:0 1px 3px rgba(0,0,0,.4)"></div>',
  iconSize: [18, 18],
  iconAnchor: [9, 9],
});

function CamadaRota({ rota }: { rota: RotaNoMapa }) {
  const map = useMap();
  useEffect(() => {
    const grupo = L.featureGroup();
    const pontos: Array<[number, number]> = [
      rota.origem,
      ...rota.paradas.map((p) => [p.latitude, p.longitude] as [number, number]),
      ...(rota.retornar ? [rota.origem] : []),
    ];
    L.polyline(rota.caminho ?? pontos, {
      color: "#2563eb",
      weight: rota.caminho ? 5 : 3,
      opacity: 0.8,
      dashArray: rota.caminho ? undefined : "8 8",
    }).addTo(grupo);
    L.marker(rota.origem, { icon: ICONE_ORIGEM, zIndexOffset: 900 })
      .bindTooltip("Partida")
      .addTo(grupo);
    rota.paradas.forEach((p, i) =>
      L.marker([p.latitude, p.longitude], {
        icon: iconeNumero(i + 1, !!p.feita),
        zIndexOffset: 1000,
      })
        .bindTooltip(p.rotulo)
        .addTo(grupo),
    );
    grupo.addTo(map);
    map.fitBounds(grupo.getBounds(), { padding: [40, 40], maxZoom: 16 });
    return () => {
      grupo.remove();
    };
  }, [map, rota]);
  return null;
}

/**
 * Mapa de calor (leaflet.heat): cada cliente pesa 1 (concentração) ou o
 * faturamento do período em escala de raiz (faturamento) — sem a raiz, um
 * cliente grande apagaria todos os outros.
 */
function CamadaCalor({
  itens,
  por,
}: {
  itens: PinColorido[];
  por: "clientes" | "faturamento";
}) {
  const map = useMap();
  useEffect(() => {
    const maior = Math.max(1, ...itens.map((i) => i.pin.vendaPeriodo));
    const pontos = itens
      .filter((i) => por === "clientes" || i.pin.vendaPeriodo > 0)
      .map(({ pin }) => [
        pin.latitude,
        pin.longitude,
        por === "clientes" ? 1 : Math.sqrt(pin.vendaPeriodo / maior),
      ]);
    const heatLayer = (L as unknown as {
      heatLayer: (p: number[][], o: Record<string, unknown>) => L.Layer;
    }).heatLayer;
    const camada = heatLayer(pontos, {
      radius: 22,
      blur: 18,
      maxZoom: 15,
      max: por === "clientes" ? 3 : 1,
      minOpacity: 0.3,
    });
    camada.addTo(map);
    return () => {
      camada.remove();
    };
  }, [map, itens, por]);
  return null;
}

function diasDesde(iso: string) {
  return Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
}

/**
 * O mapa em si (Leaflet + OpenStreetMap). Carregado só no navegador — ver
 * `MapaClientesDialog`, que o importa com `ssr: false`.
 */
export default function MapaClientesLeaflet({
  itens,
  leads,
  pontos,
  agrupar,
  calor,
  empresa,
  onAbrirPosicao,
  selecao,
  rota,
}: {
  /** Montando rota: o clique inclui/tira o cliente em vez de abrir o balão. */
  selecao?: { ids: Set<string>; onAlternar?: (pin: PosicaoClienteMapaPin) => void } | null;
  rota?: RotaNoMapa | null;
  itens: PinColorido[];
  leads: PosicaoClienteMapaLead[];
  pontos: Array<[number, number]>;
  agrupar: boolean;
  /** Mapa de calor no lugar dos pins dos clientes; nulo = pins. */
  calor: "clientes" | "faturamento" | null;
  empresa: { nome: string; latitude: number; longitude: number } | null;
  onAbrirPosicao: (clienteId: string) => void;
}) {
  const iconeLead = useMemo(() => iconeDoLead(), []);
  const iconeLeadAproximado = useMemo(() => iconeDoLead(true), []);
  const [selecionado, setSelecionado] = useState<PosicaoClienteMapaPin | null>(null);
  const grupoDe = useMemo(
    () => new Map(itens.map((i) => [i.pin.id, { cor: i.cor, rotulo: i.rotuloGrupo }])),
    [itens],
  );
  const grupoSelecionado = selecionado ? grupoDe.get(selecionado.id) : undefined;

  return (
    <MapContainer center={[-15.78, -47.93]} zoom={4} className="size-full" scrollWheelZoom>
      <CamadasBase />
      <Enquadrar pontos={pontos} />
      {calor ? (
        <CamadaCalor itens={itens} por={calor} />
      ) : (
        <CamadaClientes
          itens={itens}
          agrupar={agrupar}
          selecionados={selecao?.ids ?? null}
          onClique={selecao?.onAlternar ?? setSelecionado}
        />
      )}
      {rota && <CamadaRota rota={rota} />}

      {empresa && (
        <Marker position={[empresa.latitude, empresa.longitude]} icon={ICONE_EMPRESA} zIndexOffset={1000}>
          <Tooltip>{empresa.nome}</Tooltip>
        </Marker>
      )}

      {selecionado && (
        <Popup
          position={[selecionado.latitude, selecionado.longitude]}
          offset={[0, -30]}
          eventHandlers={{ remove: () => setSelecionado(null) }}
        >
          <div className="min-w-56 space-y-1 text-xs">
            <p className="font-mono text-muted-foreground">{selecionado.codigoErp ?? "sem código"}</p>
            <p className="text-sm font-semibold leading-tight">{selecionado.razaoSocial}</p>
            {selecionado.nomeFantasia && selecionado.nomeFantasia !== selecionado.razaoSocial && (
              <p className="text-muted-foreground">{selecionado.nomeFantasia}</p>
            )}
            {selecionado.municipio && (
              <p className="text-muted-foreground">
                {selecionado.municipio}
                {selecionado.uf ? ` - ${selecionado.uf}` : ""}
                {" · "}
                {selecionado.tipoPessoa === "fisica" ? "Pessoa física" : "Pessoa jurídica"}
              </p>
            )}
            <p>
              Vendedor: <strong>{selecionado.vendedorNome ?? "sem vendedor"}</strong>
            </p>
            <p>
              Última compra:{" "}
              {selecionado.ultimaCompra ? (
                <strong>
                  {dataCivilBr(selecionado.ultimaCompra)} ({diasDesde(selecionado.ultimaCompra)} dias)
                </strong>
              ) : (
                <strong>nunca comprou</strong>
              )}
            </p>
            <p>
              Venda no período: <strong>{moeda(selecionado.vendaPeriodo)}</strong>
            </p>
            {selecionado.cnaeDescricao && (
              <p className="text-muted-foreground">
                {selecionado.cnaeCodigo} {selecionado.cnaeDescricao}
              </p>
            )}
            {grupoSelecionado && (
              <p className="flex items-center gap-1.5">
                <span
                  className="inline-block size-2.5 rounded-full"
                  style={{ background: grupoSelecionado.cor }}
                />
                {grupoSelecionado.rotulo}
              </p>
            )}
            <button
              type="button"
              className="mt-1 font-medium text-primary hover:underline"
              onClick={() => onAbrirPosicao(selecionado.id)}
            >
              Abrir posição do cliente
            </button>
          </div>
        </Popup>
      )}

      {leads.map((l) => (
        <Marker
          key={`lead-${l.id}`}
          position={[l.latitude, l.longitude]}
          icon={l.aproximada ? iconeLeadAproximado : iconeLead}
          title={l.empresaInformada ?? l.nome ?? l.telefone ?? undefined}
        >
          <Popup>
            <div className="min-w-48 space-y-1 text-xs">
              <p className="font-medium" style={{ color: COR_LEAD }}>
                Lead · {LEAD_TEMPERATURA_LABEL[l.temperatura]} · {LEAD_SITUACAO_LABEL[l.situacao]}
              </p>
              <p className="text-sm font-semibold leading-tight">
                {l.empresaInformada || l.nome || "Sem nome"}
              </p>
              {l.empresaInformada && l.nome && <p className="text-muted-foreground">{l.nome}</p>}
              {l.telefone && <p className="font-mono text-muted-foreground">{l.telefone}</p>}
              {l.municipio && (
                <p className="text-muted-foreground">
                  {l.municipio}
                  {l.uf ? ` - ${l.uf}` : ""}
                </p>
              )}
              {l.aproximada && (
                <p className="text-amber-700 dark:text-amber-400">
                  Localização aproximada (bairro ou cidade): a Receita não informa a rua.
                </p>
              )}
              {l.interesse && <p>{l.interesse}</p>}
              <p className="text-muted-foreground">
                {l.vendedorNome ? `Com ${l.vendedorNome}` : "Sem vendedor (na fila)"}
              </p>
              <a
                href={`/comercial/leads?lead=${l.id}`}
                className="mt-1 inline-block font-medium text-primary hover:underline"
              >
                Abrir leads
              </a>
            </div>
          </Popup>
        </Marker>
      ))}
    </MapContainer>
  );
}
