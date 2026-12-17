"use client";

import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Loader2, Truck } from "lucide-react";
import { toast } from "sonner";
import type { FreteCotacao, FreteCotar, FreteOrcamento } from "@plataforma/contracts";
import { apiFetch } from "@/lib/api-client";
import { dataCivilBr } from "@/lib/data";
import { moeda } from "@/lib/formato";
import { decimalDigitado } from "@/lib/numero-digitado";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

/** Só aparece quando alguma transportadora está com a cotação ligada. */
export function OrcamentoCotarFrete({ orcamentoId }: { orcamentoId: string }) {
  const [aberto, setAberto] = useState(false);
  const { data, refetch, isFetching } = useQuery({
    queryKey: ["orcamentos", orcamentoId, "frete"],
    queryFn: () => apiFetch<FreteOrcamento>(`/orcamentos/${orcamentoId}/frete`),
  });
  if (!data?.transportadoras.length) return null;
  return (
    <>
      <Button
        type="button"
        variant="outline"
        disabled={isFetching}
        // O orçamento pode ter sido salvo com outros itens desde a abertura.
        onClick={() => void refetch().then(() => setAberto(true))}
      >
        <Truck className="size-4" />
        Cotar frete
      </Button>
      {aberto && <CotarDialog orcamentoId={orcamentoId} dados={data} onFechar={() => setAberto(false)} />}
    </>
  );
}

const campo = (n: number) => (n ? String(n).replace(".", ",") : "");

function CotarDialog({
  orcamentoId,
  dados,
  onFechar,
}: {
  orcamentoId: string;
  dados: FreteOrcamento;
  onFechar: () => void;
}) {
  const [cep, setCep] = useState(dados.cepDestino ?? "");
  const [valor, setValor] = useState(campo(dados.valor));
  const [peso, setPeso] = useState(campo(dados.pesoKg));
  const [volumes, setVolumes] = useState("1");
  const carga: FreteCotar = {
    cepDestino: cep,
    valor: decimalDigitado(valor),
    pesoKg: decimalDigitado(peso),
    volumes: Number(volumes),
  };
  const valido = /^\d{8}$/.test(cep) && carga.valor > 0 && carga.pesoKg > 0 && carga.volumes >= 1;
  const cotar = useMutation({
    mutationFn: () =>
      apiFetch<FreteCotacao[]>(`/orcamentos/${orcamentoId}/frete`, { method: "POST", body: carga }),
    onError: (e: Error) => toast.error(e.message),
  });
  const cotacoes = [...(cotar.data ?? [])].sort(
    (a, b) => (a.total ?? Number.MAX_VALUE) - (b.total ?? Number.MAX_VALUE),
  );

  return (
    <Dialog open onOpenChange={(a) => !a && onFechar()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Cotar frete</DialogTitle>
          <DialogDescription>
            Parte do orçamento salvo, com o frete por conta da empresa. O resultado é só para consulta: não muda
            o orçamento.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="space-y-1.5">
            <FieldLabel htmlFor="cf-cep">CEP de destino</FieldLabel>
            <Input
              id="cf-cep"
              inputMode="numeric"
              value={cep}
              onChange={(e) => setCep(e.target.value.replace(/\D/g, "").slice(0, 8))}
            />
          </div>
          <div className="space-y-1.5">
            <FieldLabel htmlFor="cf-valor">Valor (R$)</FieldLabel>
            <Input
              id="cf-valor"
              inputMode="decimal"
              maxLength={15}
              value={valor}
              onChange={(e) => setValor(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <FieldLabel htmlFor="cf-peso">Peso (kg)</FieldLabel>
            <Input
              id="cf-peso"
              inputMode="decimal"
              maxLength={12}
              value={peso}
              onChange={(e) => setPeso(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <FieldLabel htmlFor="cf-volumes">Volumes</FieldLabel>
            <Input
              id="cf-volumes"
              inputMode="numeric"
              maxLength={5}
              value={volumes}
              onChange={(e) => setVolumes(e.target.value.replace(/\D/g, ""))}
            />
          </div>
        </div>
        {dados.produtosSemPeso > 0 && (
          <FieldDescription>
            {dados.produtosSemPeso === 1
              ? "1 produto está sem peso no cadastro"
              : `${dados.produtosSemPeso} produtos estão sem peso no cadastro`}
            : confira o peso antes de cotar.
          </FieldDescription>
        )}
        {cotacoes.length > 0 && (
          <div className="space-y-2">
            {cotacoes.map((c) => (
              <div key={c.transportadoraId} className="rounded-lg border px-3 py-2.5">
                <div className="flex items-start justify-between gap-3 text-sm">
                  <span className="min-w-0 break-words">{c.nome}</span>
                  {c.total !== null && (
                    <span className="shrink-0 font-semibold tabular-nums">{moeda(c.total)}</span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  {c.total === null
                    ? (c.mensagem ?? "Não cotou.")
                    : [
                        c.prazoDias !== null
                          ? `Prazo de ${c.prazoDias} ${c.prazoDias === 1 ? "dia" : "dias"}`
                          : null,
                        c.previsao ? `previsão ${dataCivilBr(c.previsao)}` : null,
                        ...c.componentes.map((p) => `${p.nome} ${moeda(p.valor)}`),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                </p>
              </div>
            ))}
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onFechar}>
            Fechar
          </Button>
          <Button type="button" disabled={!valido || cotar.isPending} onClick={() => cotar.mutate()}>
            {cotar.isPending && <Loader2 className="size-4 animate-spin" />}
            Cotar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
