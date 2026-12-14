"use client";

import type { ReactNode } from "react";
import type { NotaNoErp } from "@plataforma/contracts";
import { dataCivilBr } from "@/lib/data";
import { moeda, numero } from "@/lib/formato";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type CodigoDescricao = { codigo: string; descricao: string | null } | null;

function Info({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-sm">{value || "—"}</p>
    </div>
  );
}

const emTexto = (c: CodigoDescricao) => (c ? [c.codigo, c.descricao].filter(Boolean).join(" — ") : null);

/** Código em cima e descrição embaixo, numa célula. */
function Codigo({ valor }: { valor: CodigoDescricao }) {
  if (!valor) return <>—</>;
  return (
    <>
      <span className="font-mono text-xs">{valor.codigo}</span>
      {valor.descricao && <span className="block text-xs text-muted-foreground">{valor.descricao}</span>}
    </>
  );
}

function SituacaoParcela({ valor, saldo }: { valor: number; saldo: number }) {
  if (saldo <= 0) return <Badge variant="success">Paga</Badge>;
  return <Badge variant={saldo < valor ? "warning" : "outline"}>{saldo < valor ? "Paga em parte" : "Em aberto"}</Badge>;
}

/** A nota lançada, como o ERP devolveu: classificação, financeiro, impostos e itens. */
export function NotaNoErpDetalhe({ nota }: { nota: NotaNoErp }) {
  const semTes = nota.itens.length > 0 && nota.itens.every((i) => !i.tes);
  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Info label="Entrada" value={dataCivilBr(nota.dtEntrada)} />
          <Info label="Condição de pagamento" value={emTexto(nota.condicaoPagamento)} />
          <Info label="Natureza financeira" value={emTexto(nota.natureza)} />
          <Info
            label="Contas a pagar"
            value={
              nota.geraDuplicata === null
                ? null
                : nota.geraDuplicata
                  ? `Gerou${nota.duplicata ? ` — título ${nota.duplicata}` : ""}`
                  : "Não gerou"
            }
          />
          <Info label="ICMS" value={moeda(nota.vlrIcms)} />
          <Info label="ICMS-ST" value={moeda(nota.vlrIcmsSt)} />
          <Info label="IPI" value={moeda(nota.vlrIpi)} />
          <Info label="Frete" value={moeda(nota.vlrFrete)} />
          <Info label="Desconto" value={moeda(nota.vlrDesconto)} />
          <Info label="Vl. Total" value={moeda(nota.vlrBruto)} />
        </CardContent>
      </Card>

      {nota.parcelas && nota.parcelas.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-semibold">Contas a pagar</p>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Parcela</TableHead>
                <TableHead>Vencimento</TableHead>
                <TableHead>Natureza</TableHead>
                <TableHead className="text-right">Valor</TableHead>
                <TableHead className="text-right">Saldo</TableHead>
                <TableHead>Baixa</TableHead>
                <TableHead>Situação</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {nota.parcelas.map((p, i) => (
                <TableRow key={`${p.parcela}-${i}`}>
                  <TableCell className="font-mono text-xs">{p.parcela || "Única"}</TableCell>
                  <TableCell className="tabular-nums">{dataCivilBr(p.vencimentoReal ?? p.vencimento)}</TableCell>
                  <TableCell>
                    <Codigo valor={p.natureza} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{moeda(p.valor)}</TableCell>
                  <TableCell className="text-right tabular-nums">{moeda(p.saldo)}</TableCell>
                  <TableCell className="tabular-nums">{dataCivilBr(p.dtBaixa)}</TableCell>
                  <TableCell>
                    <SituacaoParcela valor={p.valor} saldo={p.saldo} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {semTes && <p className="text-xs text-muted-foreground">O ERP ainda não enviou a TES dos itens desta nota.</p>}

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Item</TableHead>
            <TableHead>Código</TableHead>
            <TableHead>Descrição</TableHead>
            <TableHead>Cód. Fornecedor</TableHead>
            <TableHead>TES</TableHead>
            <TableHead>CFOP</TableHead>
            <TableHead>Centro de custo</TableHead>
            <TableHead>Armazém</TableHead>
            <TableHead>Pedido</TableHead>
            <TableHead className="text-right">Qtd.</TableHead>
            <TableHead className="text-right">Vl. Unit.</TableHead>
            <TableHead className="text-right">Vl. Total</TableHead>
            <TableHead className="text-right">ICMS</TableHead>
            <TableHead className="text-right">ICMS-ST</TableHead>
            <TableHead className="text-right">IPI</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {nota.itens.map((i) => (
            <TableRow key={i.id}>
              <TableCell className="font-mono text-xs">{i.item ?? "—"}</TableCell>
              <TableCell className="font-mono text-xs">{i.produto?.codigoErp ?? "—"}</TableCell>
              <TableCell>{i.produto?.descricao ?? "—"}</TableCell>
              <TableCell className="font-mono text-xs">{i.codigoParceiro ?? "—"}</TableCell>
              <TableCell>
                <Codigo valor={i.tes} />
              </TableCell>
              <TableCell className="font-mono text-xs">{i.cfop ?? "—"}</TableCell>
              <TableCell>
                <Codigo valor={i.centroCusto} />
              </TableCell>
              <TableCell>
                <Codigo valor={i.armazem} />
              </TableCell>
              <TableCell className="font-mono text-xs">
                {i.pedidoCompra ? `${i.pedidoCompra}${i.itemPedidoCompra ? `/${i.itemPedidoCompra}` : ""}` : "—"}
              </TableCell>
              <TableCell className="text-right tabular-nums">{numero(i.quantidade)}</TableCell>
              <TableCell className="text-right tabular-nums">{moeda(i.vlrUnitario)}</TableCell>
              <TableCell className="text-right tabular-nums">{moeda(i.vlrTotal)}</TableCell>
              <TableCell className="text-right tabular-nums">{moeda(i.vlrIcms)}</TableCell>
              <TableCell className="text-right tabular-nums">{moeda(i.vlrIcmsSt)}</TableCell>
              <TableCell className="text-right tabular-nums">{moeda(i.vlrIpi)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
