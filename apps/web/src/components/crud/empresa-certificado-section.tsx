"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ShieldCheck, Trash2, Upload } from "lucide-react";
import {
  CERTIFICADO_DIAS_ALERTA,
  type EmpresaCertificado,
} from "@plataforma/contracts";
import { ApiError, apiFetch, apiUpload } from "@/lib/api-client";
import { useAuthStore } from "@/stores/auth-store";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { confirmar } from "@/components/ui/confirmar";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";

const data = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");

function SituacaoValidade({ dias }: { dias: number }) {
  if (dias < 0) return <Badge variant="destructive">Vencido</Badge>;
  if (dias <= CERTIFICADO_DIAS_ALERTA) {
    return (
      <Badge className="bg-amber-500 text-white hover:bg-amber-500">
        Vence em {dias} {dias === 1 ? "dia" : "dias"}
      </Badge>
    );
  }
  return <Badge variant="secondary">Válido</Badge>;
}

/**
 * Certificado digital A1 da empresa (Central de Notas, fase 3a): é com ele
 * que a plataforma consulta a SEFAZ e baixa os XML das notas recebidas.
 *
 * Vive dentro do <form> da empresa e salva à parte, como o horário; por isso
 * todo botão aqui é `type="button"` — o evento do diálogo sobe pelo portal
 * até o formulário.
 */
export function EmpresaCertificadoSection({ empresaId }: { empresaId: string }) {
  const queryClient = useQueryClient();
  const podeEditar = useAuthStore((s) => s.hasPermission("empresas", "editar"));
  const queryKey = ["empresas", empresaId, "certificado"];
  const { data: certificado, isLoading } = useQuery({
    queryKey,
    queryFn: () =>
      apiFetch<EmpresaCertificado | null>(`/empresas/${empresaId}/certificado`),
  });

  const [aberto, setAberto] = useState(false);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [senha, setSenha] = useState("");

  const fechar = () => {
    setAberto(false);
    setArquivo(null);
    setSenha("");
  };

  const enviar = useMutation({
    mutationFn: () => {
      const fd = new FormData();
      fd.append("file", arquivo as File);
      fd.append("senha", senha);
      return apiUpload<EmpresaCertificado>(`/empresas/${empresaId}/certificado`, fd);
    },
    onSuccess: (salvo) => {
      queryClient.setQueryData(queryKey, salvo);
      toast.success("Certificado gravado");
      fechar();
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Não foi possível gravar o certificado"),
  });

  const remover = useMutation({
    mutationFn: () =>
      apiFetch(`/empresas/${empresaId}/certificado`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.setQueryData(queryKey, null);
      toast.success("Certificado removido");
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Não foi possível remover o certificado"),
  });

  const pedirRemocao = async () => {
    const ok = await confirmar({
      titulo: "Remover o certificado?",
      descricao:
        "A plataforma para de consultar a SEFAZ por esta empresa até um novo certificado ser enviado.",
      acao: "Remover",
      destrutiva: true,
    });
    if (ok) remover.mutate();
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <ShieldCheck className="w-4 h-4" />
            Certificado digital A1
          </h3>
          <FieldDescription>
            Usado para consultar na SEFAZ as notas emitidas contra a empresa. O certificado da
            matriz serve às filiais. O arquivo e a senha ficam cifrados e não podem ser baixados.
          </FieldDescription>
        </div>
        {podeEditar && (
          <div className="flex gap-2 shrink-0">
            <Button type="button" size="sm" onClick={() => setAberto(true)}>
              <Upload className="w-4 h-4" />
              {certificado ? "Trocar certificado" : "Enviar certificado"}
            </Button>
            {certificado && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void pedirRemocao()}
                disabled={remover.isPending}
              >
                <Trash2 className="w-4 h-4" />
                Remover
              </Button>
            )}
          </div>
        )}
      </div>

      {isLoading ? (
        <p className="text-sm text-muted-foreground">Carregando…</p>
      ) : !certificado ? (
        <p className="text-sm text-muted-foreground">Nenhum certificado enviado.</p>
      ) : (
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-sm">
          <div>
            <dt className="text-muted-foreground">Titular</dt>
            <dd className="font-medium">{certificado.titular}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">CNPJ</dt>
            <dd>{certificado.cnpj}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Validade</dt>
            <dd className="flex items-center gap-2">
              {data(certificado.validoDe)} a {data(certificado.validoAte)}
              <SituacaoValidade dias={certificado.diasParaVencer} />
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Emissor</dt>
            <dd>{certificado.emissor || "—"}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Enviado</dt>
            <dd>
              {new Date(certificado.enviadoEm).toLocaleString("pt-BR")}
              {certificado.enviadoPor ? ` por ${certificado.enviadoPor}` : ""}
            </dd>
          </div>
        </dl>
      )}

      <Dialog open={aberto} onOpenChange={(v) => (v ? setAberto(true) : fechar())}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Enviar certificado A1</DialogTitle>
            <DialogDescription>
              Arquivo .pfx ou .p12 do e-CNPJ desta empresa (ou da matriz). Substitui o atual.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <Field>
              <FieldLabel>Arquivo</FieldLabel>
              <Input
                type="file"
                accept=".pfx,.p12"
                onChange={(e) => setArquivo(e.target.files?.[0] ?? null)}
              />
            </Field>
            <Field>
              <FieldLabel>Senha do certificado</FieldLabel>
              <PasswordInput
                value={senha}
                autoComplete="new-password"
                onChange={(e) => setSenha(e.target.value)}
                onKeyDown={(e) => {
                  // Enter aqui submeteria o formulário da empresa (o diálogo é portal).
                  if (e.key === "Enter") {
                    e.preventDefault();
                    if (arquivo && senha) enviar.mutate();
                  }
                }}
              />
            </Field>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={fechar}>
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={() => enviar.mutate()}
              disabled={!arquivo || !senha || enviar.isPending}
            >
              {enviar.isPending ? "Conferindo…" : "Enviar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
