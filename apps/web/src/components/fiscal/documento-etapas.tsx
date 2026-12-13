"use client";

import { FileCheck2, FileCode2, Send, ShieldCheck, Stamp, type LucideIcon } from "lucide-react";
import type { DocumentoRecebido } from "@plataforma/contracts";
import { cn } from "@/lib/utils";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

type Estado = "ok" | "pendente" | "erro";
type ChaveEtapa = "xml" | "ciencia" | "erp" | "lancada" | "classificada";

const COR: Record<Estado, string> = {
  ok: "text-success",
  pendente: "text-warning",
  erro: "text-destructive",
};

/** As etapas, na ordem da coluna e da legenda. */
const ETAPAS: { chave: ChaveEtapa; rotulo: string; Icone: LucideIcon }[] = [
  { chave: "xml", rotulo: "XML", Icone: FileCode2 },
  { chave: "ciencia", rotulo: "Ciência", Icone: ShieldCheck },
  { chave: "erp", rotulo: "Enviada ao ERP", Icone: Send },
  { chave: "lancada", rotulo: "Lançada", Icone: FileCheck2 },
  { chave: "classificada", rotulo: "Classificada", Icone: Stamp },
];

/** Situação de cada etapa do documento; ausente = não se aplica a ele. */
function situacoes(d: DocumentoRecebido): Partial<Record<ChaveEtapa, { estado: Estado; dica: string }>> {
  return {
    xml: d.temXml
      ? { estado: "ok", dica: "XML completo recebido" }
      : { estado: "pendente", dica: d.motivoSemXml ?? "Só o resumo; o XML ainda não chegou" },
    ciencia:
      d.manifestacao === "erro"
        ? { estado: "erro", dica: d.manifestacaoErro ?? "A SEFAZ recusou a Ciência" }
        : d.manifestacao === "enviada"
          ? { estado: "ok", dica: "Ciência da Operação registrada" }
          : d.manifestacao === "pendente"
            ? { estado: "pendente", dica: "Ciência da Operação a enviar" }
            : undefined,
    erp:
      d.envioErp === "erro"
        ? { estado: "erro", dica: d.envioErpMensagem ?? "O ERP recusou o documento" }
        : d.envioErp === "gravado"
          ? { estado: "ok", dica: d.envioErpMensagem ?? "XML gravado no ERP" }
          : d.envioErp === "pendente"
            ? { estado: "pendente", dica: "Na fila, aguardando o ERP buscar" }
            : undefined,
    lancada: d.notaEntrada
      ? { estado: "ok", dica: `Nota de entrada ${d.notaEntrada.numero}` }
      : { estado: "pendente", dica: "Sem nota de entrada no ERP" },
    classificada:
      d.notaEntrada?.classificacao === "classificada"
        ? { estado: "ok", dica: "Classificada no ERP" }
        : d.notaEntrada?.classificacao === "pre_nota"
          ? { estado: "pendente", dica: "Pré-nota: falta classificar no ERP" }
          : undefined,
  };
}

/**
 * As etapas como ícones coloridos, cada uma sempre na mesma posição — a que
 * não se aplica fica vazia. O nome e as cores estão na `LegendaEtapas`; o
 * detalhe, na dica do ícone.
 */
export function EtapasDocumento({ d }: { d: DocumentoRecebido }) {
  const s = situacoes(d);
  return (
    <span className="flex items-center gap-2">
      {ETAPAS.map(({ chave, rotulo, Icone }) => {
        const etapa = s[chave];
        if (!etapa) return <span key={chave} className="size-4 shrink-0" />;
        return (
          <Tooltip key={chave}>
            <TooltipTrigger asChild>
              <span role="img" aria-label={`${rotulo}: ${etapa.dica}`} className={cn("shrink-0", COR[etapa.estado])}>
                <Icone className="size-4" />
              </span>
            </TooltipTrigger>
            <TooltipContent className="max-w-xs">
              {rotulo}: {etapa.dica}
            </TooltipContent>
          </Tooltip>
        );
      })}
    </span>
  );
}

/** Legenda única da coluna Etapas, acima da lista, como a da Posição de Cliente. */
export function LegendaEtapas() {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
      <span className="font-medium">Etapas:</span>
      {ETAPAS.map(({ chave, rotulo, Icone }) => (
        <span key={chave} className="flex items-center gap-1">
          <Icone className="size-4" /> {rotulo}
        </span>
      ))}
      <span className="font-medium">Cores:</span>
      {(
        [
          ["ok", "feito"],
          ["pendente", "pendente"],
          ["erro", "com erro"],
        ] as const
      ).map(([estado, rotulo]) => (
        <span key={estado} className="flex items-center gap-1">
          <span className={cn("size-2.5 rounded-full bg-current", COR[estado])} /> {rotulo}
        </span>
      ))}
    </div>
  );
}
