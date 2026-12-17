"use client";

import { useQuery } from "@tanstack/react-query";
import { CloudDownload } from "lucide-react";
import type { SefazColetaServico, SefazColetaSituacao } from "@plataforma/contracts";
import { apiFetch } from "@/lib/api-client";
import { dataCivilBr } from "@/lib/data";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

const hora = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
    : "—";

const NOME_SERVICO: Record<SefazColetaServico["servico"], string> = { nfe: "NF-e", cte: "CT-e", nfse: "NFS-e" };

/** Certificado vencendo: avisa com um mês, tempo de renovar o A1. */
const AVISO_CERTIFICADO_MS = 30 * 86_400_000;

type Tom = "ok" | "atencao" | "erro" | "desligada";
const COR: Record<Tom, string> = {
  ok: "bg-success",
  atencao: "bg-warning",
  erro: "bg-destructive",
  desligada: "bg-muted-foreground/35",
};

/** O que o botão mostra sem abrir: o problema, se houver, ou a última consulta. */
function resumir(s: SefazColetaSituacao): { tom: Tom; texto: string } {
  if (!s.ambiente) return { tom: "desligada", texto: "desligada" };
  if (!s.certificado) return { tom: "erro", texto: "sem certificado" };
  if (s.servicos.some((c) => c.erro)) return { tom: "erro", texto: "com erro" };
  const falta = new Date(s.certificado.validoAte).getTime() - Date.now();
  if (falta < 0) return { tom: "erro", texto: "certificado vencido" };
  if (falta < AVISO_CERTIFICADO_MS) return { tom: "atencao", texto: "certificado vencendo" };
  if (!s.dataInicial) return { tom: "atencao", texto: "sem data inicial" };
  const ultima = s.servicos
    .flatMap((c) => c.ultimaConsultaEm ?? [])
    .sort()
    .at(-1);
  return { tom: "ok", texto: ultima ? hora(ultima) : "aguardando" };
}

/**
 * Situação da coleta na SEFAZ (Central de Notas, fase 3b) num botão ao lado
 * dos filtros: a cor e o texto dizem se há problema; o resto — certificado,
 * quando consultou e quando volta a consultar — abre ao clicar. A SEFAZ só
 * deixa consultar de novo depois de 1 hora quando não há documento novo.
 */
export function SefazColetaPainel() {
  const { data: s } = useQuery({
    queryKey: ["central-notas", "sefaz"],
    queryFn: () => apiFetch<SefazColetaSituacao>("/central-notas/sefaz"),
    refetchInterval: 5 * 60_000,
  });
  if (!s) return null;
  const { tom, texto } = resumir(s);

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="font-normal">
          <CloudDownload className="size-4" />
          SEFAZ
          <span className={cn("size-2 rounded-full", COR[tom])} />
          <span className={tom === "erro" ? "text-destructive" : "text-muted-foreground"}>{texto}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 space-y-2 p-4 text-sm">
        {!s.ambiente ? (
          <p>
            Busca na SEFAZ desligada. Para trazer as notas emitidas contra a empresa, ligue o parâmetro
            SEFAZ_DFE_AMBIENTE em Administração &gt; Parâmetros.
          </p>
        ) : !s.certificado ? (
          <p className="text-destructive">
            Busca na SEFAZ ligada, mas sem certificado A1: envie em Administração &gt; Empresas &gt; Certificado.
          </p>
        ) : (
          <>
            <p className="flex items-center gap-2 font-medium">
              Busca na SEFAZ
              {s.ambiente === "homologacao" && <Badge variant="outline">Homologação</Badge>}
            </p>
            {s.servicos.length === 0 && <p>Primeira consulta em alguns minutos.</p>}
            {s.servicos.map((c) => (
              <div key={c.servico}>
                <p>
                  <span className="font-medium">{NOME_SERVICO[c.servico]}:</span>{" "}
                  {c.ultimaConsultaEm ? `consultada ${hora(c.ultimaConsultaEm)}` : "ainda não consultada"}
                </p>
                <p className="text-xs text-muted-foreground">Próxima: {hora(c.proximaConsultaEm)}</p>
                {c.erro && <p className="text-xs text-destructive">{c.erro}</p>}
              </div>
            ))}
            {!s.nfse && (
              <p className="text-muted-foreground">
                NFS-e: busca no portal nacional desligada (parâmetro SEFAZ_DFE_NFSE)
              </p>
            )}
            {s.dataInicial ? (
              <p>Emitidos a partir de {dataCivilBr(s.dataInicial)}</p>
            ) : (
              <p className="text-warning">
                Sem data inicial: traz tudo o que a SEFAZ ainda guarda (parâmetro SEFAZ_DFE_DATA_INICIAL)
              </p>
            )}
            <p>
              Certificado{s.certificado.daMatriz ? " da matriz" : ""} válido até{" "}
              {new Date(s.certificado.validoAte).toLocaleDateString("pt-BR")}
            </p>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}
