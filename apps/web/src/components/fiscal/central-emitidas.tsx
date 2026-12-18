"use client";

import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Download, FileText, Printer } from "lucide-react";
import type { NotaEmitida } from "@plataforma/contracts";
import { useResourceList } from "@/hooks/use-resource";
import { useTamanhoPagina } from "@/hooks/use-tamanho-pagina";
import { ApiError, apiArquivo, apiDownload } from "@/lib/api-client";
import { dataCivilBr } from "@/lib/data";
import { moeda } from "@/lib/formato";
import { imprimirPdf } from "@/lib/imprimir-pdf";
import { cn } from "@/lib/utils";
import { EntityTable, type ColumnDef } from "@/components/crud/entity-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { BadgeEntrega } from "@/components/comercial/entrega-nota";
import { NotaSaidaSheet } from "@/components/comercial/nota-saida-detalhe";
import { NotaEntradaSheet } from "@/components/compras/nota-entrada-detalhe";
import { DanfeVisualizacao } from "@/components/fiscal/documento-visualizacao";

type Emitida = NotaEmitida;

/** Caminho da nota na API: Nota de Saída ou Nota de Entrada (formulário próprio). */
const rota = (n: Emitida) => (n.origem === "saida" ? `/notas-saida/${n.id}` : `/notas-entrada/${n.id}`);

function tipoDaNota(n: Emitida) {
  if (n.origem === "saida") return n.tipo === "D" ? "Devolução de compra" : "Saída";
  return n.tipo === "D" ? "Devolução de venda" : "Entrada";
}

const SITUACAO_NFE: Record<string, { rotulo: string; variant: React.ComponentProps<typeof Badge>["variant"] }> = {
  autorizada: { rotulo: "Autorizada", variant: "success" },
  cancelada: { rotulo: "Cancelada", variant: "destructive" },
  denegada: { rotulo: "Denegada", variant: "destructive" },
};

function BotaoLinha({ rotulo, onClick, children }: { rotulo: string; onClick: () => void; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={rotulo}
          onClick={(e) => {
            e.stopPropagation();
            onClick();
          }}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{rotulo}</TooltipContent>
    </Tooltip>
  );
}

/**
 * NF-e emitidas pela empresa, na Central de Notas (usuário, 17/12/2026): as
 * Notas de Saída e as de Entrada de formulário próprio (devolução de venda
 * etc.) que já têm o XML autorizado, lidas direto de lá (sem cópia),
 * no mesmo padrão das recebidas — DANFE, XML, lote e o detalhe da nota. Pré-nota,
 * classificação e envio ao ERP não se aplicam: a nota já nasceu no ERP.
 */
export function CentralEmitidas({
  search,
  periodo,
  vazio,
}: {
  search: string;
  periodo: { de: string; ate: string };
  vazio: string;
}) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useTamanhoPagina(20);
  const [sortBy, setSortBy] = useState("dtEmissao");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");
  const [aberta, setAberta] = useState<Emitida | null>(null);
  const [impresso, setImpresso] = useState<Emitida | null>(null);
  const [selecionados, setSelecionados] = useState<string[]>([]);
  const [processando, setProcessando] = useState(false);

  const { data, isLoading, error } = useResourceList<Emitida>("central-notas/emitidas", {
    page,
    pageSize,
    ...(search ? { search } : {}),
    ...(periodo.de ? { emissaoDe: periodo.de } : {}),
    ...(periodo.ate ? { emissaoAte: periodo.ate } : {}),
    sortBy,
    sortOrder,
  });

  const lote = async (acao: () => Promise<void>) => {
    setProcessando(true);
    try {
      await acao();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Não foi possível concluir a ação");
    } finally {
      setProcessando(false);
    }
  };

  const colunas: ColumnDef<Emitida>[] = [
    { header: "Emissão", sortKey: "dtEmissao", cell: (n) => <span className="tabular-nums">{dataCivilBr(n.dtEmissao)}</span> },
    {
      header: "Documento",
      sortKey: "numero",
      cell: (n) => (
        <span className="flex flex-col">
          <span className="font-mono text-xs">
            {n.numero}
            {n.serie ? `/${n.serie}` : ""}
          </span>
          <span className="text-xs text-muted-foreground">NF-e</span>
        </span>
      ),
    },
    {
      header: "Destinatário",
      cell: (n) => {
        const p = n.participante;
        return (
          <span className="flex flex-col">
            <span className="font-medium">{p ? p.nomeFantasia || p.razaoSocial : "—"}</span>
            <span className="text-xs text-muted-foreground">
              {p?.codigoErp ? <span className="font-mono">{p.codigoErp}</span> : null}
              {p?.fornecedor ? <span className="ml-2">fornecedor</span> : null}
            </span>
          </span>
        );
      },
    },
    {
      header: "Vl. Total",
      sortKey: "vlrBruto",
      className: "text-right",
      cell: (n) => <span className="tabular-nums">{moeda(n.vlrBruto)}</span>,
    },
    {
      header: "Tipo",
      cell: (n) => (
        <span className="text-xs">{tipoDaNota(n)}</span>
      ),
    },
    {
      header: "Situação",
      cell: (n) => {
        const s = SITUACAO_NFE[n.situacaoNfe ?? "autorizada"] ?? SITUACAO_NFE.autorizada;
        return (
          <span className="flex flex-wrap gap-1">
            <Badge variant={s.variant}>{s.rotulo}</Badge>
            {n.entregaSituacao && n.entregaSituacao !== "propria" && n.entregaSituacao !== "retira" && (
              <BadgeEntrega situacao={n.entregaSituacao} />
            )}
          </span>
        );
      },
    },
    { header: "Origem", cell: () => <span className="text-xs text-muted-foreground">Emissão própria</span> },
    {
      header: "",
      id: "acoes",
      className: "w-20 text-right",
      cell: (n) => (
        <span className="flex justify-end gap-1">
          <BotaoLinha rotulo="Ver DANFE" onClick={() => setImpresso(n)}>
            <FileText className="size-4" />
          </BotaoLinha>
          <BotaoLinha
            rotulo="Baixar XML"
            onClick={() =>
              void apiDownload(`${rota(n)}/xml`, `nfe-${n.chaveNfe ?? n.numero}.xml`).catch((e: unknown) =>
                toast.error(e instanceof ApiError ? e.message : "Não foi possível baixar o XML"),
              )
            }
          >
            <Download className="size-4" />
          </BotaoLinha>
        </span>
      ),
    },
  ];

  return (
    <>
      {selecionados.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 p-2">
          <span className="text-sm font-medium">{selecionados.length} selecionada(s)</span>
          <Button
            size="sm"
            variant="outline"
            disabled={processando}
            onClick={() =>
              lote(async () => {
                await apiDownload("/central-notas/emitidas/lote/xml", "xml.zip", { ids: selecionados });
              })
            }
          >
            <Download className="size-4" /> Baixar XML (zip)
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={processando}
            onClick={() =>
              lote(async () => {
                const { blob } = await apiArquivo("/central-notas/emitidas/lote/danfe", "danfes.pdf", { ids: selecionados });
                imprimirPdf(blob);
              })
            }
          >
            <Printer className="size-4" /> Imprimir DANFE
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setSelecionados([])}>
            Limpar seleção
          </Button>
        </div>
      )}

      <EntityTable
        columns={colunas}
        rows={data?.data ?? []}
        rowKey={(n) => n.id}
        onRowClick={setAberta}
        isLoading={isLoading}
        error={error}
        page={data?.page ?? page}
        pageSize={data?.pageSize ?? pageSize}
        total={data?.total ?? 0}
        totalPages={data?.totalPages ?? 1}
        onPageChange={setPage}
        onPageSizeChange={(n) => {
          setPageSize(n);
          setPage(1);
        }}
        emptyMessage={vazio}
        sortBy={sortBy}
        sortOrder={sortOrder}
        onSortChange={(key, order) => {
          setSortBy(key);
          setSortOrder(order);
        }}
        selectedKeys={selecionados}
        onSelectedKeysChange={setSelecionados}
        storageKey="cadastros-central-notas-emitidas"
      />

      <NotaSaidaSheet
        id={aberta?.origem === "saida" ? aberta.id : null}
        onOpenChange={(open) => !open && setAberta(null)}
      />
      <NotaEntradaSheet
        id={aberta?.origem === "entrada" ? aberta.id : null}
        onOpenChange={(open) => !open && setAberta(null)}
      />
      <Dialog open={!!impresso} onOpenChange={(open) => !open && setImpresso(null)}>
        <DialogContent className={cn("sm:max-w-4xl")}>
          {impresso && (
            <>
              <DialogHeader>
                <DialogTitle>DANFE {impresso.numero}</DialogTitle>
                <DialogDescription>
                  {impresso.participante?.razaoSocial ?? "—"}
                </DialogDescription>
              </DialogHeader>
              <DanfeVisualizacao
                documentoId={impresso.id}
                url={`${rota(impresso)}/danfe`}
                nomePadrao={`danfe-${impresso.numero}.pdf`}
              />
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
