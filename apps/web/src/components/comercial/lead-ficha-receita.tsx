"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, RefreshCw } from "lucide-react";
import type { LeadReceita } from "@plataforma/contracts";
import { ApiError, apiFetch } from "@/lib/api-client";
import { useAuthStore } from "@/stores/auth-store";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

const data = (iso: string | null) =>
  iso ? new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString("pt-BR") : null;
const moeda = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const cnpjBr = (d: string) =>
  d.length === 14 ? `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}` : d;
const telBr = (d: string) =>
  d.length === 11
    ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
    : d.length === 10
      ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`
      : d;
const cnaeBr = (c: string) =>
  c.length === 7 ? `${c.slice(0, 4)}-${c.slice(4, 5)}/${c.slice(5)}` : c;

function Linha({ rotulo, valor }: { rotulo: string; valor: React.ReactNode }) {
  if (valor == null || valor === "") return null;
  return (
    <div className="grid grid-cols-[9rem_1fr] gap-2 py-0.5 text-sm">
      <span className="text-muted-foreground">{rotulo}</span>
      <span className="min-w-0 break-words">{valor}</span>
    </div>
  );
}

/**
 * Ficha da empresa do lead (pedido de 21/11/2026): tudo o que veio da Receita
 * — sócios, capital, regime, telefones, CNAEs. Lê o que já está guardado no
 * lead; "Buscar de novo" só quando a pessoa pede (a base é recarregada todo
 * mês e a empresa pode ter mudado).
 */
export function LeadFichaReceita({ leadId }: { leadId: string }) {
  const queryClient = useQueryClient();
  const podeEditar = useAuthStore((s) => s.hasPermission("leads", "editar"));
  const { data: f, isLoading } = useQuery({
    queryKey: ["leads", leadId, "receita"],
    queryFn: () => apiFetch<LeadReceita | null>(`/leads/${leadId}/receita`),
  });
  const atualizar = useMutation({
    mutationFn: () =>
      apiFetch<LeadReceita | null>(`/leads/${leadId}/atualizar-receita`, { method: "POST" }),
    onSuccess: (nova) => {
      queryClient.setQueryData(["leads", leadId, "receita"], nova);
      void queryClient.invalidateQueries({ queryKey: ["leads"] });
      toast.success("Dados da Receita atualizados.");
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Não foi possível consultar a Receita."),
  });

  if (isLoading) return <Skeleton className="h-64 w-full" />;
  if (!f)
    return (
      <p className="py-6 text-sm text-muted-foreground">
        Este lead ainda não está ligado à Receita. Informe o CNPJ na aba “CNPJ e endereço” e salve:
        os dados da empresa são buscados e aparecem aqui.
      </p>
    );

  return (
    <div className="max-h-[60vh] space-y-4 overflow-y-auto pr-1">
      <section>
        <Linha rotulo="CNPJ" valor={<span className="font-mono">{cnpjBr(f.cnpj)}</span>} />
        <Linha rotulo="Razão social" valor={f.razaoSocial} />
        <Linha rotulo="Nome fantasia" valor={f.nomeFantasia} />
        <Linha rotulo="Tipo" valor={f.matrizFilial} />
        <Linha
          rotulo="Situação"
          valor={[f.situacao, data(f.dataSituacao) && `desde ${data(f.dataSituacao)}`]
            .filter(Boolean)
            .join(" ")}
        />
        <Linha rotulo="Abertura" valor={data(f.abertura)} />
        <Linha rotulo="Natureza jurídica" valor={f.naturezaJuridica} />
        <Linha rotulo="Porte" valor={f.porte} />
        <Linha
          rotulo="Capital social"
          valor={f.capitalSocial != null ? moeda(f.capitalSocial) : null}
        />
        <Linha
          rotulo="MEI"
          valor={
            f.mei == null ? null : f.mei ? `Sim${f.dataOpcaoMei ? ` (desde ${data(f.dataOpcaoMei)})` : ""}` : "Não"
          }
        />
        <Linha
          rotulo="Simples Nacional"
          valor={
            f.simples == null
              ? null
              : f.simples
                ? `Sim${f.dataOpcaoSimples ? ` (desde ${data(f.dataOpcaoSimples)})` : ""}`
                : `Não${f.dataExclusaoSimples ? ` (excluído em ${data(f.dataExclusaoSimples)})` : ""}`
          }
        />
        <Linha
          rotulo="Regime tributário"
          valor={
            f.regimeTributario.length
              ? f.regimeTributario.map((r) => `${r.ano}: ${r.forma}`).join(" · ")
              : null
          }
        />
      </section>

      <section>
        <p className="mb-1 text-xs font-medium uppercase text-muted-foreground">Contato</p>
        <Linha
          rotulo="Telefones"
          valor={f.telefones.length ? f.telefones.map(telBr).join(" · ") : "Não informado"}
        />
        <Linha rotulo="E-mail" valor={f.email ?? "Não informado"} />
        <Linha rotulo="Endereço" valor={f.endereco} />
      </section>

      <section>
        <p className="mb-1 text-xs font-medium uppercase text-muted-foreground">
          Atividades (CNAE) · {f.cnaes.length}
        </p>
        <ul className="space-y-0.5 text-sm">
          {f.cnaes.map((c) => (
            <li key={c.codigo}>
              <span className="font-mono text-xs">{cnaeBr(c.codigo)}</span>{" "}
              {c.descricao}
              {c.principal && <span className="ml-1 text-xs text-primary">(principal)</span>}
            </li>
          ))}
        </ul>
      </section>

      <section>
        <p className="mb-1 text-xs font-medium uppercase text-muted-foreground">
          Sócios · {f.socios.length}
        </p>
        {f.socios.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Sem quadro societário (comum em empresário individual e MEI).
          </p>
        ) : (
          <ul className="space-y-1.5 text-sm">
            {f.socios.map((s) => (
              <li key={`${s.nome}-${s.documento}`}>
                <p className="font-medium">{s.nome}</p>
                <p className="text-xs text-muted-foreground">
                  {[
                    s.qualificacao,
                    s.dataEntrada && `desde ${data(s.dataEntrada)}`,
                    s.faixaEtaria,
                    s.documento && `CPF ${s.documento}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {podeEditar && (
        <div className="flex items-center gap-2 border-t pt-3">
          <Button
            variant="ghost"
            size="sm"
            disabled={atualizar.isPending}
            onClick={() => atualizar.mutate()}
          >
            {atualizar.isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <RefreshCw className="size-4" />
            )}
            Buscar de novo na Receita
          </Button>
          <span className="text-xs text-muted-foreground">
            Só se a empresa mudou: os dados acima já são os guardados.
          </span>
        </div>
      )}
    </div>
  );
}
