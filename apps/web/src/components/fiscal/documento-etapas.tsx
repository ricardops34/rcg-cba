"use client";

import { CircleHelp, FileCheck2, FileCode2, FilePen, Send, ShieldCheck, type LucideIcon } from "lucide-react";
import type { DocumentoRecebido } from "@plataforma/contracts";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

type Estado = "ok" | "pendente" | "erro" | "neutro";
type ChaveEtapa = "xml" | "ciencia" | "erp" | "prenota" | "nota";

const COR: Record<Estado, string> = {
  ok: "text-success",
  pendente: "text-warning",
  erro: "text-destructive",
  neutro: "text-muted-foreground/35",
};

/**
 * As etapas, na ordem da coluna e da legenda. As três primeiras são feitas na
 * plataforma; as do ERP acontecem só lá, e aqui se mostra o que ele informou
 * (usuário, 16/12/2026).
 */
const ETAPAS: { chave: ChaveEtapa; rotulo: string; Icone: LucideIcon; noErp?: boolean }[] = [
  { chave: "xml", rotulo: "XML", Icone: FileCode2 },
  { chave: "ciencia", rotulo: "Ciência", Icone: ShieldCheck },
  { chave: "erp", rotulo: "Enviada ao ERP", Icone: Send },
  { chave: "prenota", rotulo: "Pré-nota", Icone: FilePen, noErp: true },
  { chave: "nota", rotulo: "Nota classificada ou lançada", Icone: FileCheck2, noErp: true },
];

/**
 * Situação de cada etapa do documento; neutro = não iniciada ou não se aplica.
 * O que veio do ERP já está na importação de lá: a Ciência e o envio contam
 * como feitos (usuário, 15/12/2026). Pré-nota e nota, não — estar na
 * importação ainda não é estar lançado.
 */
function situacoes(d: DocumentoRecebido): Record<ChaveEtapa, { estado: Estado; dica: string }> {
  const doErp = d.origem === "erp";
  // Frete e serviço são lançados direto, sem pré-nota (usuário, 15/12/2026).
  const temPreNota = d.modelo === "55";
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
            : doErp && d.modelo === "55"
              ? { estado: "ok", dica: "Não foi preciso: a nota veio do ERP" }
              : { estado: "neutro", dica: "Não se aplica a este documento" },
    // Com a nota lá, pré-nota ou lançada, o documento está no ERP, seja qual for
    // o caminho ou um envio antigo com erro (usuário, 16/12/2026).
    erp: d.notaEntrada
      ? { estado: "ok", dica: `Já está no ERP, documento ${d.notaEntrada.numero}` }
      : d.envioErp === "erro"
        ? { estado: "erro", dica: d.envioErpMensagem ?? "O ERP recusou o documento" }
        : d.envioErp === "gravado"
          ? { estado: "ok", dica: "Enviado" }
          : d.envioErp === "pendente"
            ? { estado: "pendente", dica: "Na fila, aguardando o ERP buscar" }
            : doErp
              ? { estado: "ok", dica: "O documento veio do ERP: já está lá" }
              : {
                estado: "neutro",
                dica:
                  d.papelFrete === "compra"
                    ? "Não se aplica: frete de compra é lançado no ERP"
                    : d.modelo === "NFSE"
                      ? "Não se aplica: a NFS-e é lançada no ERP"
                      : "Ainda não enviada pela Central",
              },
    // O fluxo no ERP (usuário, 13/12/2026): o XML enviado vira pré-nota, que é
    // classificada e vira nota. É o mesmo cadastro lá: classificada quer dizer
    // completa, e por isso sempre tem a pré-nota feita (usuário, 15/12/2026).
    // Sem a informação da TES, a nota que existe lá
    // vale como classificada.
    prenota: !temPreNota
      ? { estado: "neutro", dica: "Não se aplica: este documento é lançado direto no ERP" }
      : d.notaEntrada
      ? {
          estado: "ok",
          dica:
            d.notaEntrada.classificacao === "pre_nota"
              ? `No ERP, documento ${d.notaEntrada.numero}`
              : `Feita: o documento ${d.notaEntrada.numero} já está classificado no ERP`,
        }
      : { estado: "pendente", dica: "o ERP ainda não informou a pré-nota" },
    nota: !d.notaEntrada
      ? temPreNota
        ? { estado: "neutro", dica: "Só depois da pré-nota" }
        : { estado: "pendente", dica: "o ERP ainda não informou o lançamento" }
      : d.notaEntrada.classificacao === "pre_nota"
        ? { estado: "pendente", dica: "Pré-nota: falta classificar no ERP" }
        : {
            estado: "ok",
            dica: temPreNota ? "Classificada no ERP" : `Lançado no ERP, documento ${d.notaEntrada.numero}`,
          },
  };
}

/**
 * As etapas como ícones coloridos, cada uma sempre na mesma posição — a não
 * iniciada ou que não se aplica fica cinza. O nome e as cores estão na `LegendaEtapas`; o
 * detalhe, na dica do ícone.
 */
export function EtapasDocumento({ d }: { d: DocumentoRecebido }) {
  const s = situacoes(d);
  return (
    <span className="flex items-center gap-2">
      {ETAPAS.map(({ chave, rotulo: nome, Icone, noErp }) => {
        const etapa = s[chave];
        const rotulo = noErp ? `No ERP, ${nome.toLowerCase()}` : nome;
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

/** Legenda da coluna Etapas, num botão ao lado dos filtros para não ocupar linha. */
export function LegendaEtapas() {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="font-normal">
          <CircleHelp className="size-4" />
          Etapas
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 space-y-3 p-4 text-sm">
        {[false, true].map((noErp) => (
          <div key={String(noErp)} className="space-y-1">
            <p className="text-xs font-medium text-muted-foreground">
              {noErp ? "No ERP (só acompanhamento)" : "Na plataforma"}
            </p>
            {ETAPAS.filter((e) => !!e.noErp === noErp).map(({ chave, rotulo, Icone }) => (
              <p key={chave} className="flex items-center gap-2">
                <Icone className="size-4 text-muted-foreground" /> {rotulo}
              </p>
            ))}
          </div>
        ))}
        <div className="space-y-1 border-t pt-3">
          {(
            [
              ["ok", "Feito"],
              ["pendente", "Pendente"],
              ["erro", "Com erro"],
              ["neutro", "Não iniciada ou não se aplica"],
            ] as const
          ).map(([estado, rotulo]) => (
            <p key={estado} className="flex items-center gap-2">
              <span className={cn("mx-0.5 size-3 rounded-full bg-current", COR[estado])} /> {rotulo}
            </p>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
