"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import {
  OPORTUNIDADE_TIPOS,
  OPORTUNIDADE_TIPO_LABEL,
  type OportunidadeTipo,
  type OportunidadesCarteira,
} from "@plataforma/contracts";
import { ApiError, apiFetch } from "@/lib/api-client";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { PosicaoClienteSheet } from "@/components/comercial/posicao-cliente-sheet";
import { VendedoresMultiSelect } from "@/components/crud/vendedores-multi-select";
import { useVendedoresEscopo } from "@/hooks/use-vendedores-escopo";
import { moeda } from "@/lib/formato";
import { dataCivilBr } from "@/lib/data";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

/**
 * Comercial > Oportunidades da Carteira (03/12/2026).
 *
 * A lista dos clientes que o resumo por e-mail só conta: por proteção de
 * dados (LGPD), o nome do cliente não vai por e-mail — fica aqui, atrás do
 * login e do recorte de carteira (o vendedor vê a dele, a supervisão a
 * equipe; quem decide é a API). Mesmos critérios do e-mail.
 */

const data = (v: string | null) => dataCivilBr(v);
const num = (v: number | null) => (v == null ? "—" : v.toLocaleString("pt-BR"));

const VALOR_LABEL: Record<OportunidadeTipo, string> = {
  chance: "Potencial (1 compra)",
  risco: "Comprava por mês",
  comodato: "",
};

export default function OportunidadesCarteiraPage() {
  const inicial = useSearchParams().get("aba");
  const [tipo, setTipo] = useState<OportunidadeTipo>(
    (OPORTUNIDADE_TIPOS as readonly string[]).includes(inicial ?? "")
      ? (inicial as OportunidadeTipo)
      : "chance",
  );
  const [vendedorIds, setVendedorIds] = useState<string[]>([]);
  // O cliente abre a posição em cortina, nunca o cadastro para edição
  // (pedido de 04/12/2026); o cadastro se vê de dentro da posição.
  const [posicaoId, setPosicaoId] = useState<string | null>(null);

  // Mesmo filtro de vendedor das outras telas (docs/padrao-telas.md): busca,
  // vários de uma vez e a quantidade de clientes de cada um.
  const vendedores = useVendedoresEscopo().data?.data ?? [];
  const lista = useQuery({
    queryKey: ["oportunidades-carteira", tipo, vendedorIds],
    queryFn: () =>
      apiFetch<OportunidadesCarteira>("/oportunidades-carteira", {
        query: { tipo, vendedorIds: vendedorIds.length ? vendedorIds.join(",") : undefined },
      }),
    retry: false,
  });
  const r = lista.data;
  const total = (r?.clientes ?? []).reduce((s, c) => s + (c.valor ?? 0), 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Tabs value={tipo} onValueChange={(v) => setTipo(v as OportunidadeTipo)}>
          <TabsList>
            {OPORTUNIDADE_TIPOS.map((t) => (
              <TabsTrigger key={t} value={t}>
                {OPORTUNIDADE_TIPO_LABEL[t]}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        {vendedores.length > 1 && (
          <div className="w-64 space-y-1">
            <p className="text-xs text-muted-foreground">Vendedor</p>
            <VendedoresMultiSelect
              value={vendedorIds}
              onChange={setVendedorIds}
              placeholder="Toda a carteira"
            />
          </div>
        )}
      </div>

      {r && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <Badge variant="secondary" className="text-sm">
            {r.clientes.length} cliente{r.clientes.length === 1 ? "" : "s"}
          </Badge>
          {tipo !== "comodato" && (
            <span className="text-muted-foreground">
              {VALOR_LABEL[tipo]}: <strong className="text-foreground">{moeda(total)}</strong>
              {tipo === "risco" && " por mês"}
            </span>
          )}
          {lista.isFetching && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
        </div>
      )}

      <Card>
        <CardContent className="overflow-x-auto p-0">
          {lista.error ? (
            <p className="p-6 text-sm text-muted-foreground">
              {lista.error instanceof ApiError
                ? lista.error.message
                : "Não foi possível carregar a lista."}
            </p>
          ) : !r ? (
            <div className="space-y-2 p-4">
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-8 w-full" />
            </div>
          ) : !r.clientes.length ? (
            <p className="p-6 text-sm text-muted-foreground">Nenhum cliente neste critério.</p>
          ) : tipo === "comodato" ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Código</TableHead>
                  <TableHead>Razão Social</TableHead>
                  <TableHead>Município</TableHead>
                  <TableHead>Vendedor</TableHead>
                  <TableHead>Última compra</TableHead>
                  <TableHead className="text-right">Dias sem comprar</TableHead>
                  <TableHead>Situação</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {r.clientes.map((c) => (
                  <TableRow
                    key={c.clienteId}
                    className="cursor-pointer"
                    title="Abrir a posição do cliente"
                    onClick={() => setPosicaoId(c.clienteId)}
                  >
                    <TableCell className="font-mono text-xs">{c.codigoErp || "—"}</TableCell>
                    <TableCell className="whitespace-normal">
                      <span className="block max-w-72 font-medium">{c.nome}</span>
                    </TableCell>
                    <TableCell>
                      {c.municipio ? `${c.municipio}${c.uf ? ` - ${c.uf}` : ""}` : "—"}
                    </TableCell>
                    <TableCell>{c.vendedorNome ?? "—"}</TableCell>
                    <TableCell>{data(c.ultimaCompra)}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {num(c.diasSemComprar)}
                    </TableCell>
                    <TableCell className="space-x-1">
                      {c.semCompra && <Badge variant="outline">Sem compra</Badge>}
                      {c.semAplicaveis && (
                        <Badge variant="outline">Sem os produtos do equipamento</Badge>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Código</TableHead>
                  <TableHead>Razão Social</TableHead>
                  <TableHead>Município</TableHead>
                  <TableHead>Vendedor</TableHead>
                  <TableHead>Última compra</TableHead>
                  <TableHead className="text-right">Dias sem comprar</TableHead>
                  <TableHead className="text-right">Compra a cada</TableHead>
                  <TableHead className="text-right">Compras em 12 meses</TableHead>
                  <TableHead className="text-right">Valor em 12 meses</TableHead>
                  <TableHead className="text-right">{VALOR_LABEL[tipo]}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {r.clientes.map((c) => (
                  <TableRow
                    key={c.clienteId}
                    className="cursor-pointer"
                    title="Abrir a posição do cliente"
                    onClick={() => setPosicaoId(c.clienteId)}
                  >
                    <TableCell className="font-mono text-xs">{c.codigoErp || "—"}</TableCell>
                    <TableCell className="whitespace-normal">
                      <span className="block max-w-72 font-medium">{c.nome}</span>
                    </TableCell>
                    <TableCell>
                      {c.municipio ? `${c.municipio}${c.uf ? ` - ${c.uf}` : ""}` : "—"}
                    </TableCell>
                    <TableCell>{c.vendedorNome ?? "—"}</TableCell>
                    <TableCell>{data(c.ultimaCompra)}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {num(c.diasSemComprar)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {c.ciclo == null ? "—" : `${c.ciclo} dias`}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{num(c.compras)}</TableCell>
                    <TableCell className="text-right tabular-nums">{moeda(c.valor12m)}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">
                      {moeda(c.valor)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {r?.criterio && <p className="text-xs text-muted-foreground">{r.criterio}</p>}
      <PosicaoClienteSheet clienteId={posicaoId} onOpenChange={(aberto) => !aberto && setPosicaoId(null)} />
    </div>
  );
}
