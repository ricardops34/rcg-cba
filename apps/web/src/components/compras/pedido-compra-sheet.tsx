"use client";

import { useQuery } from "@tanstack/react-query";
import type { PedidoCompra } from "@plataforma/contracts";
import { apiFetch } from "@/lib/api-client";
import { dataCivilBr } from "@/lib/data";
import { moeda, numero } from "@/lib/formato";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Sheet, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ResizableSheetContent } from "@/components/ui/resizable-sheet-content";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SITUACAO_PEDIDO_COMPRA_LABEL, SITUACAO_PEDIDO_COMPRA_VARIANT } from "./pedido-compra-status";

function Info({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-sm">{value || "—"}</p>
    </div>
  );
}

/** Detalhe do pedido de compra (espelho da SC7) numa cortina, com os itens. */
export function PedidoCompraSheet({ id, onOpenChange }: { id: string | null; onOpenChange: (open: boolean) => void }) {
  const { data: p, isLoading, isError } = useQuery({
    queryKey: ["pedidos-compra", id],
    queryFn: () => apiFetch<PedidoCompra>(`/pedidos-compra/${id}`),
    enabled: !!id,
  });

  return (
    <Sheet open={!!id} onOpenChange={onOpenChange}>
      <ResizableSheetContent defaultWidth={900}>
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            {p ? (
              <>
                Pedido {p.numero}
                <Badge variant={SITUACAO_PEDIDO_COMPRA_VARIANT[p.situacao]}>{SITUACAO_PEDIDO_COMPRA_LABEL[p.situacao]}</Badge>
                {p.liberado === false && <Badge variant="destructive">Bloqueado na alçada</Badge>}
              </>
            ) : (
              "Pedido de compra"
            )}
          </SheetTitle>
        </SheetHeader>
        <div className="space-y-4 px-4 pb-4">
          {isLoading && <Skeleton className="h-64 w-full rounded-xl" />}
          {isError && <p className="text-sm text-muted-foreground">Pedido não encontrado.</p>}
          {p && (
            <>
              <Card>
                <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <Info
                    label="Fornecedor"
                    value={p.fornecedor ? `${p.fornecedor.codigoErp ?? ""} — ${p.fornecedor.razaoSocial}` : null}
                  />
                  <Info label="Emissão" value={dataCivilBr(p.dtEmissao)} />
                  <Info label="Vl. Total" value={moeda(p.vlrTotal)} />
                  <Info
                    label="Condição de pagamento"
                    value={
                      p.condicaoPagamento
                        ? `${p.condicaoPagamento.codigoErp ?? ""} — ${p.condicaoPagamento.descricao}`
                        : null
                    }
                  />
                  <Info label="Observação" value={p.observacao} />
                </CardContent>
              </Card>

              <div className="space-y-2">
                <p className="text-sm font-semibold">Itens</p>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Item</TableHead>
                      <TableHead>Código</TableHead>
                      <TableHead>Descrição</TableHead>
                      <TableHead className="text-right">Qtd.</TableHead>
                      <TableHead className="text-right">Entregue</TableHead>
                      <TableHead className="text-right">Saldo</TableHead>
                      <TableHead className="text-right">Vl. Unit.</TableHead>
                      <TableHead className="text-right">Vl. Total</TableHead>
                      <TableHead>Entrega</TableHead>
                      <TableHead>C. Custo</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(p.itens ?? []).map((i) => (
                      <TableRow key={i.id}>
                        <TableCell className="font-mono text-xs">{i.item ?? "—"}</TableCell>
                        <TableCell className="font-mono text-xs">{i.produto?.codigoErp ?? "—"}</TableCell>
                        <TableCell>
                          {i.produto?.descricao ?? "—"}
                          {i.residuo && <Badge variant="outline" className="ml-2">Resíduo</Badge>}
                          {i.encerrado && <Badge variant="outline" className="ml-2">Encerrado</Badge>}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{numero(i.quantidade)}</TableCell>
                        <TableCell className="text-right tabular-nums">{numero(i.quantidadeEntregue)}</TableCell>
                        <TableCell className="text-right tabular-nums font-medium">{numero(i.saldo)}</TableCell>
                        <TableCell className="text-right tabular-nums">{moeda(i.precoUnitario)}</TableCell>
                        <TableCell className="text-right tabular-nums">{moeda(i.vlrTotal)}</TableCell>
                        <TableCell className="tabular-nums">{dataCivilBr(i.dtEntrega)}</TableCell>
                        <TableCell className="text-xs">{i.centroCusto?.descricao ?? "—"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </div>
      </ResizableSheetContent>
    </Sheet>
  );
}
