"use client";

import { cn } from "@/lib/utils";
import { useQuery } from "@tanstack/react-query";
import type { NotaSaida, NotaSaidaItem } from "@plataforma/contracts";
import { apiFetch } from "@/lib/api-client";
import { dataCivilBr } from "@/lib/data";
import { regraDescontoLabel } from "@/lib/regra-desconto";
import { useAuthStore } from "@/stores/auth-store";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Sheet, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ResizableSheetContent } from "@/components/ui/resizable-sheet-content";
import { EntregaDetalhe } from "@/components/comercial/entrega-nota";
import { EntregaVendaTrilha, etapaNotaEmitida, useEntregaVenda } from "@/components/comercial/entrega-venda-trilha";
import { NotaTransportadoraAcoes } from "@/components/comercial/nota-transportadora";
import { SegundaViaNota } from "@/components/comercial/segunda-via";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { moeda } from "@/lib/formato";

export type NotaSaidaDetalhe = NotaSaida & {
  cliente?: { id: string; codigoErp: string | null; razaoSocial: string } | null;
  fornecedor?: { id: string; codigoErp: string | null; razaoSocial: string } | null;
  vendedor?: { id: string; nome: string; nomeReduzido: string | null } | null;
  condicaoPagamento?: { id: string; descricao: string } | null;
  itens: Array<
    NotaSaidaItem & {
      produto?: { id: string; codigoErp: string; descricao: string; unidade: string | null } | null;
    }
  >;
};

const percentual = (v: number | null | undefined) =>
  v != null ? `${v.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%` : "—";
function Info({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-sm break-words">{value ?? "—"}</p>
    </div>
  );
}

/** Corpo do detalhe de uma nota de saída — usado tanto na página cheia quanto na cortina. */
export function NotaSaidaDetalheContent({
  nota,
  onSelecionarProduto,
}: {
  nota: NotaSaidaDetalhe;
  /** Clique no item abre o produto (na Posição de Cliente, a cortina do produto). */
  onSelecionarProduto?: (produtoId: string) => void;
}) {
  const abrirProduto = (it: { produto?: { id: string } | null }) =>
    onSelecionarProduto && it.produto ? () => onSelecionarProduto(it.produto!.id) : undefined;
  // Valores de comissão são restritos (o perfil Vendedor não vê) — a API já
  // devolve nulo pra quem não pode, e aqui a coluna some junto.
  const podeVerComissao = useAuthStore((s) => s.hasPermission)("comissao", "visualizar");
  const temEntrega = !!(nota.entregaSituacao || nota.transportadoraNome);
  const entrega = useEntregaVenda(temEntrega ? `/notas-saida/${nota.id}/entrega` : null);
  return (
    <div className="space-y-4">
      <Card className="@container">
        <CardContent className="grid grid-cols-2 gap-x-3 gap-y-4 @sm:gap-4 @xl:grid-cols-4">
          <Info label="Emissão" value={dataCivilBr(nota.dtEmissao)} />
          <Info label="Espécie" value={nota.especieFiscal || "—"} />
          {nota.tipo === "D" ? (
            // Devolução de compra: o destinatário é o fornecedor
            <Info label="Fornecedor (devolução de compra)" value={nota.fornecedor?.razaoSocial ?? "—"} />
          ) : (
            <Info label="Cliente" value={nota.cliente?.razaoSocial ?? "—"} />
          )}
          <Info
            label="Vendedor"
            value={nota.vendedor ? nota.vendedor.nomeReduzido || nota.vendedor.nome : "—"}
          />
          <Info label="Condição de pagamento" value={nota.condicaoPagamento?.descricao ?? "—"} />
          <Info label="Vlr. mercadoria" value={moeda(nota.vlrMercadoria)} />
          <Info label="Vlr. itens" value={moeda(nota.vlrItens)} />
          <Info label="Vlr. bruto" value={moeda(nota.vlrBruto)} />
          <Info label="Desconto" value={moeda(nota.vlrDesconto)} />
          <Info label="ICMS" value={moeda(nota.vlrIcms)} />
          <Info label="IPI" value={moeda(nota.vlrIpi)} />
          <Info label="Frete" value={moeda(nota.vlrFrete)} />
          {nota.chaveNfe && (
            <div className="col-span-2 lg:col-span-4">
              <p className="text-xs text-muted-foreground">Chave NFe</p>
              <p className="font-mono text-xs">{nota.chaveNfe}</p>
            </div>
          )}
        </CardContent>
      </Card>

      {(nota.entregaSituacao || nota.transportadoraNome) && (
        <Card>
          <CardContent>
            <p className="mb-3 text-sm font-medium">Entrega</p>
            {/* Com transportadora a acompanhar, a régua do orçamento; senão (própria,
                retirada, rastreio desligado), quem entrega e a situação. */}
            {entrega.data?.acompanhar ? (
              <EntregaVendaTrilha data={entrega.data} primeira={etapaNotaEmitida} />
            ) : (
              <EntregaDetalhe entrega={nota} />
            )}
            {nota.transportadoraNome && <NotaTransportadoraAcoes notaId={nota.id} />}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent>
          <p className="mb-3 text-sm font-medium">Itens ({nota.itens.length})</p>
          <div className="space-y-2 md:hidden">
            {nota.itens.map((it) => (
              <div
                key={it.id}
                onClick={abrirProduto(it)}
                className={cn(
                  "space-y-1 rounded-lg border px-3 py-2.5",
                  abrirProduto(it) && "cursor-pointer active:bg-muted/60",
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm break-words">
                      {it.item ? <span className="text-muted-foreground">{it.item}. </span> : null}
                      {it.produto?.descricao ?? "—"}
                    </p>
                    <p className="font-mono text-xs text-muted-foreground">{it.produto?.codigoErp}</p>
                  </div>
                  <span className="shrink-0 text-sm font-semibold tabular-nums">{moeda(it.vlrTotal)}</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  {it.quantidade.toLocaleString("pt-BR")}
                  {it.produto?.unidade ? ` ${it.produto.unidade}` : ""} × {moeda(it.vlrUnitario)}
                  {it.vlrDesconto ? ` · desc. ${moeda(it.vlrDesconto)}` : ""}
                </p>
                <p className="text-xs text-muted-foreground">
                  {[
                    podeVerComissao && it.percComissao != null ? `comissão ${percentual(it.percComissao)}` : null,
                    it.regraDesconto ? regraDescontoLabel(it.regraDesconto) : null,
                    it.cfop ? `CFOP ${it.cfop}` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
            ))}
          </div>
          <div className="overflow-x-auto max-md:hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>#</TableHead>
                  <TableHead>Produto</TableHead>
                  <TableHead className="text-right">Qtd</TableHead>
                  <TableHead className="text-right">Vlr. unit.</TableHead>
                  <TableHead className="text-right">Desconto</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  {podeVerComissao && (
                    <TableHead className="text-right">% Comissão</TableHead>
                  )}
                  <TableHead>Regra de desconto</TableHead>
                  <TableHead>CFOP</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {nota.itens.map((it) => (
                  <TableRow
                    key={it.id}
                    onClick={abrirProduto(it)}
                    className={abrirProduto(it) ? "cursor-pointer" : undefined}
                  >
                    <TableCell className="text-muted-foreground">{it.item ?? "—"}</TableCell>
                    <TableCell>
                      <p>{it.produto?.descricao ?? "—"}</p>
                      <p className="font-mono text-xs text-muted-foreground">
                        {it.produto?.codigoErp}
                      </p>
                    </TableCell>
                    <TableCell className="text-right">
                      {it.quantidade.toLocaleString("pt-BR")}
                      {it.produto?.unidade && (
                        <span className="text-xs text-muted-foreground"> {it.produto.unidade}</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right">{moeda(it.vlrUnitario)}</TableCell>
                    <TableCell className="text-right">{moeda(it.vlrDesconto)}</TableCell>
                    <TableCell className="text-right">{moeda(it.vlrTotal)}</TableCell>
                    {podeVerComissao && (
                      <TableCell className="text-right">{percentual(it.percComissao)}</TableCell>
                    )}
                    <TableCell className="text-xs">{regraDescontoLabel(it.regraDesconto)}</TableCell>
                    <TableCell className="font-mono text-xs">{it.cfop || "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

/**
 * Cortina lateral com o detalhe da nota — usada dentro da Posição de Cliente
 * pra não perder a busca/scroll/aba de quem está consultando a posição.
 */
export function NotaSaidaSheet({
  id,
  onOpenChange,
  onSelecionarProduto,
}: {
  id: string | null;
  onOpenChange: (open: boolean) => void;
  onSelecionarProduto?: (produtoId: string) => void;
}) {
  const { data: nota, isLoading, isError } = useQuery({
    queryKey: ["notas-saida", id],
    queryFn: () => apiFetch<NotaSaidaDetalhe>(`/notas-saida/${id}`),
    enabled: !!id,
  });

  return (
    <Sheet open={!!id} onOpenChange={onOpenChange}>
      <ResizableSheetContent defaultWidth={720}>
        <SheetHeader className="flex-row items-center justify-between gap-2 pr-12">
          <SheetTitle className="flex items-center gap-2">
            {nota ? (
              <>
                Nota {nota.numero}
                {nota.serie ? `/${nota.serie}` : ""}
                {nota.comodato && <Badge variant="outline">Comodato</Badge>}
                {!nota.ativo && <Badge variant="destructive">Inativa</Badge>}
              </>
            ) : (
              "Nota fiscal de saída"
            )}
          </SheetTitle>
          {/* DANFE e XML (17/11/2026): os mesmos botões da listagem; sem o XML
              do ERP ficam desabilitados, com o motivo. */}
          {nota && <SegundaViaNota notaId={nota.id} numero={nota.numero} temXml={nota.temXml} />}
        </SheetHeader>
        <div className="px-4 pb-4">
          {isLoading && (
            <div className="space-y-4">
              <Skeleton className="h-32 w-full rounded-xl" />
              <Skeleton className="h-64 w-full rounded-xl" />
            </div>
          )}
          {isError && <p className="text-sm text-muted-foreground">Nota de saída não encontrada.</p>}
          {nota && <NotaSaidaDetalheContent nota={nota} onSelecionarProduto={onSelecionarProduto} />}
        </div>
      </ResizableSheetContent>
    </Sheet>
  );
}
