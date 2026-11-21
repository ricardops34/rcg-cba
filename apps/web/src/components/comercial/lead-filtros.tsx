"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import type { LeadFiltrosOpcoes } from "@plataforma/contracts";
import { apiFetch } from "@/lib/api-client";
import { FilterMultiSelect } from "@/components/crud/filter-multi-select";

const cnaeBr = (c: string) =>
  c.length === 7 ? `${c.slice(0, 4)}-${c.slice(4, 5)}/${c.slice(5)}` : c;

/**
 * Filtros de CNAE (principal) e município dos leads — Leads e Mapa de Leads
 * (pedido de 21/11/2026). As opções são só as que existem nos leads que o
 * usuário vê, com a quantidade (GET /leads/filtros).
 */
export function LeadFiltroCnaeMunicipio({
  cnaes,
  onCnaes,
  municipios,
  onMunicipios,
  larguraCnae = "w-72",
  larguraMunicipio = "w-52",
}: {
  cnaes: string[];
  onCnaes: (v: string[]) => void;
  municipios: string[];
  onMunicipios: (v: string[]) => void;
  larguraCnae?: string;
  larguraMunicipio?: string;
}) {
  const { data } = useQuery({
    queryKey: ["leads", "filtros"],
    queryFn: () => apiFetch<LeadFiltrosOpcoes>("/leads/filtros"),
    staleTime: 60_000,
  });
  const opcoesCnae = useMemo(
    () =>
      (data?.cnaes ?? []).map((c) => ({
        value: c.codigo,
        label: `${c.descricao ?? cnaeBr(c.codigo)} (${c.total})`,
        searchText: `${c.codigo} ${cnaeBr(c.codigo)}`,
      })),
    [data],
  );
  const opcoesMunicipio = useMemo(
    () =>
      (data?.municipios ?? []).map((m) => ({
        value: m.municipio,
        label: `${m.municipio}${m.uf ? ` - ${m.uf}` : ""} (${m.total})`,
      })),
    [data],
  );
  return (
    <>
      <div className="space-y-1">
        <p className="text-xs text-muted-foreground">Atividade (CNAE)</p>
        <div className={larguraCnae}>
          <FilterMultiSelect
            value={cnaes}
            onChange={onCnaes}
            options={opcoesCnae}
            placeholder="Todas"
            searchPlaceholder="Buscar por código ou descrição…"
          />
        </div>
      </div>
      <div className="space-y-1">
        <p className="text-xs text-muted-foreground">Município</p>
        <div className={larguraMunicipio}>
          <FilterMultiSelect
            value={municipios}
            onChange={onMunicipios}
            options={opcoesMunicipio}
            placeholder="Todos"
            searchPlaceholder="Buscar município…"
          />
        </div>
      </div>
    </>
  );
}
