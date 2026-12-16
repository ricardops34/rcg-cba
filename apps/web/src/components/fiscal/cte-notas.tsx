"use client";

import { useState } from "react";
import type { NotaTransportada } from "@plataforma/contracts";
import { dataCivilBr } from "@/lib/data";
import { moeda, percentual } from "@/lib/formato";
import { useAuthStore } from "@/stores/auth-store";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BadgeEntrega } from "@/components/comercial/entrega-nota";
import { NotaSaidaSheet } from "@/components/comercial/nota-saida-detalhe";
import { NotaEntradaSheet } from "@/components/compras/nota-entrada-detalhe";

/** As NF-e que o CT-e transporta e quanto o frete pesa sobre elas. */
export function CteNotas({ notas, valorFrete }: { notas: NotaTransportada[]; valorFrete: number }) {
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const [aberta, setAberta] = useState<NotaTransportada | null>(null);
  if (notas.length === 0) {
    return <p className="text-sm text-muted-foreground">O CT-e não cita NF-e.</p>;
  }

  const total = notas.reduce((s, n) => s + (n.valor ?? 0), 0);
  // Com nota fora da plataforma, o percentual sairia maior do que é.
  const completo = notas.every((n) => n.valor !== null) && total > 0;
  const abre = (n: NotaTransportada) =>
    (n.origem === "saida" && hasPermission("notas-saida", "visualizar")) ||
    (n.origem === "entrada" && hasPermission("notas-entrada", "visualizar"));

  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold">NF-e transportadas ({notas.length})</p>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Nota</TableHead>
            <TableHead>Cliente ou fornecedor</TableHead>
            <TableHead>Emissão</TableHead>
            <TableHead className="text-right">Valor</TableHead>
            <TableHead>Situação</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {notas.map((n) => (
            <TableRow key={n.chave}>
              <TableCell title={n.chave}>
                {abre(n) ? (
                  <Button type="button" variant="link" className="h-auto p-0" onClick={() => setAberta(n)}>
                    {n.numero}/{n.serie}
                  </Button>
                ) : (
                  `${n.numero}/${n.serie}`
                )}
              </TableCell>
              <TableCell>{n.parceiro ?? "—"}</TableCell>
              <TableCell>{n.dtEmissao ? dataCivilBr(n.dtEmissao) : "—"}</TableCell>
              <TableCell className="text-right">{n.valor === null ? "—" : moeda(n.valor)}</TableCell>
              <TableCell>
                {n.origem === "saida" ? (
                  <BadgeEntrega situacao={n.entregaSituacao} />
                ) : n.origem === "entrada" ? (
                  <Badge variant="success">Lançada</Badge>
                ) : n.origem === "central" ? (
                  <Badge variant="secondary">Não lançada</Badge>
                ) : (
                  <span className="text-muted-foreground">Não está na plataforma</span>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <p className="text-sm">
        {completo ? (
          <>
            Frete de {moeda(valorFrete)} sobre {moeda(total)} em notas:{" "}
            <span className="font-semibold">{percentual((valorFrete / total) * 100)}</span>
          </>
        ) : (
          <span className="text-muted-foreground">
            Percentual do frete não calculado: falta o valor de alguma nota.
          </span>
        )}
      </p>
      <NotaSaidaSheet
        rotinaExportar="central-notas"
        id={aberta?.origem === "saida" ? aberta.id : null}
        onOpenChange={(o) => !o && setAberta(null)}
      />
      <NotaEntradaSheet
        id={aberta?.origem === "entrada" ? aberta.id : null}
        onOpenChange={(o) => !o && setAberta(null)}
      />
    </div>
  );
}
