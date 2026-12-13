"use client";

import { useQuery } from "@tanstack/react-query";
import { CloudDownload } from "lucide-react";
import type { SefazColetaServico, SefazColetaSituacao } from "@plataforma/contracts";
import { apiFetch } from "@/lib/api-client";
import { dataCivilBr } from "@/lib/data";
import { Badge } from "@/components/ui/badge";

const hora = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
    : "—";

const NOME_SERVICO: Record<SefazColetaServico["servico"], string> = { nfe: "NF-e", cte: "CT-e" };

/**
 * Situação da coleta na SEFAZ (Central de Notas, fase 3b), numa linha acima
 * da lista: se está ligada, com que certificado, quando consultou e quando
 * volta a consultar — a SEFAZ só deixa consultar de novo depois de 1 hora
 * quando não há documento novo.
 */
export function SefazColetaPainel() {
  const { data: s } = useQuery({
    queryKey: ["central-notas", "sefaz"],
    queryFn: () => apiFetch<SefazColetaSituacao>("/central-notas/sefaz"),
    refetchInterval: 5 * 60_000,
  });
  if (!s) return null;

  if (!s.ambiente) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <CloudDownload className="size-4" />
        Busca na SEFAZ desligada. Para trazer as notas emitidas contra a empresa, ligue o parâmetro
        SEFAZ_DFE_AMBIENTE em Administração &gt; Parâmetros.
      </p>
    );
  }
  if (!s.certificado) {
    return (
      <p className="flex items-center gap-2 text-sm text-destructive">
        <CloudDownload className="size-4" />
        Busca na SEFAZ ligada, mas sem certificado A1: envie em Administração &gt; Empresas &gt; Certificado.
      </p>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
      <span className="flex items-center gap-2">
        <CloudDownload className="size-4" />
        SEFAZ
        {s.ambiente === "homologacao" && <Badge variant="outline">Homologação</Badge>}
        {s.certificado.daMatriz && <span className="text-xs">(certificado da matriz)</span>}
      </span>
      {s.servicos.length === 0 && <span>Primeira consulta em alguns minutos.</span>}
      {s.servicos.map((c) => (
        <span key={c.servico} className={c.erro ? "text-destructive" : undefined}>
          {NOME_SERVICO[c.servico]}: {c.ultimaConsultaEm ? `consultada ${hora(c.ultimaConsultaEm)}` : "ainda não consultada"}
          {" · "}próxima {hora(c.proximaConsultaEm)}
          {c.erro ? ` · ${c.erro}` : ""}
        </span>
      ))}
      {s.dataInicial ? (
        <span>Emitidos a partir de {dataCivilBr(s.dataInicial)}</span>
      ) : (
        <span className="text-amber-700 dark:text-amber-400">
          Sem data inicial: traz tudo o que a SEFAZ ainda guarda (parâmetro SEFAZ_DFE_DATA_INICIAL)
        </span>
      )}
      <span>Certificado válido até {new Date(s.certificado.validoAte).toLocaleDateString("pt-BR")}</span>
    </div>
  );
}
