"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Truck } from "lucide-react";
import { toast } from "sonner";
import type { Transportadora } from "@plataforma/contracts";
import { useAuthStore } from "@/stores/auth-store";
import { apiFetch, ApiError } from "@/lib/api-client";
import { documentoFiscal } from "@/lib/formato";
import { FornecedorSheet } from "@/components/compras/fornecedor-sheet";
import { TransportadoraIntegracaoCard } from "@/components/compras/transportadora-integracao";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ResizableSheetContent } from "@/components/ui/resizable-sheet-content";
import { Sheet, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";

function Info({ label, value }: { label: string; value: string | null }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-sm">{value || "—"}</p>
    </div>
  );
}

/** Prazo de entrega: o único campo da plataforma; vazio usa o histórico. */
function PrazoEntrega({ t }: { t: Transportadora }) {
  const podeEditar = useAuthStore((s) => s.hasPermission)("transportadoras", "editar");
  const queryClient = useQueryClient();
  const atual = t.prazoEntregaDias ? String(t.prazoEntregaDias) : "";
  const [valor, setValor] = useState(atual);
  const invalido = valor !== "" && (Number(valor) < 1 || Number(valor) > 120);
  const salvar = useMutation({
    mutationFn: () =>
      apiFetch<Transportadora>(`/transportadoras/${t.id}/prazo`, {
        method: "PATCH",
        body: { prazoEntregaDias: valor === "" ? null : Number(valor) },
      }),
    onSuccess: () => {
      toast.success("Prazo salvo.");
      void queryClient.invalidateQueries({ queryKey: ["transportadoras"] });
      void queryClient.invalidateQueries({ queryKey: ["entregas"] });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Não foi possível salvar."),
  });
  return (
    <Card>
      <CardContent className="space-y-2">
        <FieldLabel htmlFor="prazo-entrega">Prazo de entrega (dias corridos)</FieldLabel>
        <div className="flex items-center gap-2">
          <Input
            id="prazo-entrega"
            className="w-28"
            inputMode="numeric"
            maxLength={3}
            placeholder="Histórico"
            value={valor}
            disabled={!podeEditar}
            onChange={(e) => setValor(e.target.value.replace(/\D/g, ""))}
          />
          {podeEditar && (
            <Button disabled={valor === atual || invalido || salvar.isPending} onClick={() => salvar.mutate()}>
              {salvar.isPending && <Loader2 className="size-4 animate-spin" />}
              Salvar
            </Button>
          )}
        </div>
        <FieldDescription className={invalido ? "text-destructive" : undefined}>
          {invalido
            ? "Informe de 1 a 120 dias."
            : "Da emissão da nota até a entrega. Vazio, vale o histórico: o dia até o qual chegaram 9 em cada 10 entregas dos últimos 180 dias."}
        </FieldDescription>
      </CardContent>
    </Card>
  );
}

export function TransportadoraSheet({
  id,
  onOpenChange,
}: {
  id: string | null;
  onOpenChange: (open: boolean) => void;
}) {
  const [fornecedorId, setFornecedorId] = useState<string | null>(null);
  const temPermissao = useAuthStore((s) => s.hasPermission);
  const { data: t, isLoading, isError } = useQuery({
    queryKey: ["transportadoras", id],
    queryFn: () => apiFetch<Transportadora>(`/transportadoras/${id}`),
    enabled: !!id,
  });

  return (
    <>
      <Sheet open={!!id} onOpenChange={onOpenChange}>
        <ResizableSheetContent defaultWidth={640}>
          <SheetHeader className="pr-12">
            <SheetTitle className="flex items-center gap-2">
              {t?.nome ?? "Transportadora"}
              {t && !t.ativo && <Badge variant="destructive">Inativa</Badge>}
            </SheetTitle>
          </SheetHeader>
          <div className="space-y-4 px-4 pb-4">
            {isLoading && <Skeleton className="h-64 w-full rounded-xl" />}
            {isError && <p className="text-sm text-muted-foreground">Transportadora não encontrada.</p>}
            {t && (
              <>
                {temPermissao("entregas", "visualizar") && (
                  <Button asChild variant="outline" size="sm">
                    <Link
                      href={`/administrativo/entregas?transportadora=${encodeURIComponent(
                        t.cnpjCpf ?? t.nome.toUpperCase(),
                      )}`}
                    >
                      <Truck className="size-4" /> Ver entregas
                    </Link>
                  </Button>
                )}
                <PrazoEntrega key={`${t.id}-${t.prazoEntregaDias}`} t={t} />
                <Card>
                  <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <Info label="Código do ERP" value={t.codigoErp} />
                    <Info label="CNPJ/CPF" value={documentoFiscal(t.cnpjCpf)} />
                    <Info label="Nome" value={t.nome} />
                    <Info label="Nome fantasia" value={t.nomeFantasia} />
                    <Info label="Inscrição estadual" value={t.inscricaoEstadual} />
                    <div>
                      <p className="text-xs text-muted-foreground">Fornecedor com o mesmo CNPJ</p>
                      {t.fornecedor ? (
                        temPermissao("fornecedores", "visualizar") ? (
                          <Button
                            variant="link"
                            className="h-auto p-0 text-left whitespace-normal"
                            onClick={() => setFornecedorId(t.fornecedor!.id)}
                          >
                            {t.fornecedor.codigoErp ? `${t.fornecedor.codigoErp} ` : ""}
                            {t.fornecedor.razaoSocial}
                          </Button>
                        ) : (
                          <p className="text-sm">{t.fornecedor.razaoSocial}</p>
                        )
                      ) : (
                        <p className="text-sm">—</p>
                      )}
                    </div>
                  </CardContent>
                </Card>
                <Card>
                  <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <Info label="Contato" value={t.contato} />
                    <Info label="Telefone" value={t.telefone} />
                    <Info label="E-mail" value={t.email} />
                    <Info label="Endereço" value={t.endereco} />
                    <Info label="Bairro" value={t.bairro} />
                    <Info label="CEP" value={t.cep} />
                    <Info label="Município" value={t.municipio} />
                    <Info label="UF" value={t.uf} />
                  </CardContent>
                </Card>
                {temPermissao("transportadoras", "editar") && (
                  <TransportadoraIntegracaoCard key={t.id} id={t.id} />
                )}
              </>
            )}
          </div>
        </ResizableSheetContent>
      </Sheet>
      <FornecedorSheet id={fornecedorId} onOpenChange={(aberto) => !aberto && setFornecedorId(null)} />
    </>
  );
}
