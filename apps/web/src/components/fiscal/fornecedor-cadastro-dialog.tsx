"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { documentoFornecedorCadastroSchema, type DocumentoEmitenteCadastro } from "@plataforma/contracts";
import { ApiError, apiFetch } from "@/lib/api-client";
import { documentoFiscal } from "@/lib/formato";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";

function Linha({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="grid grid-cols-[9rem_1fr] gap-2 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span>{value || "—"}</span>
    </div>
  );
}

/**
 * Cadastrar pela Central o fornecedor que ainda não existe (12/12/2026): os
 * dados vêm do XML e vão ao ERP, que gera o código (SA2) e devolve. Só e-mail
 * e telefone podem ser completados aqui — o resto é o que o XML diz. O que o
 * XML não traz vem da consulta do CNPJ na Receita (15/12/2026).
 */
export function FornecedorCadastroDialog({
  documentoId,
  aberta,
  onOpenChange,
  onCadastrado,
}: {
  documentoId: string;
  aberta: boolean;
  onOpenChange: (aberta: boolean) => void;
  onCadastrado: () => void;
}) {
  const { data: e, isLoading, error } = useQuery({
    queryKey: ["central-notas", documentoId, "emitente"],
    queryFn: () => apiFetch<DocumentoEmitenteCadastro>(`/central-notas/${documentoId}/fornecedor`),
    enabled: aberta,
  });

  return (
    <Dialog open={aberta} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Cadastrar fornecedor</DialogTitle>
          <DialogDescription>
            Dados lidos do XML e completados pela Receita. O cadastro vai ao ERP, que gera o código; até lá o fornecedor fica como
            &quot;Aguardando ERP&quot;.
          </DialogDescription>
        </DialogHeader>
        {isLoading ? (
          <div className="space-y-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-5 w-full" />
            ))}
          </div>
        ) : error || !e ? (
          <p className="text-sm text-destructive">
            {error instanceof ApiError ? error.message : "Não foi possível ler o emitente do XML."}
          </p>
        ) : (
          // key: o formulário renasce com os valores do XML a cada documento.
          <Formulario key={documentoId} documentoId={documentoId} e={e} onCadastrado={onCadastrado} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function Formulario({
  documentoId,
  e,
  onCadastrado,
}: {
  documentoId: string;
  e: DocumentoEmitenteCadastro;
  onCadastrado: () => void;
}) {
  const [email, setEmail] = useState(e.email ?? "");
  const [telefone, setTelefone] = useState(e.telefone ?? "");
  const [salvando, setSalvando] = useState(false);

  const cadastrar = async () => {
    const dados = documentoFornecedorCadastroSchema.safeParse({
      email: email.trim() || null,
      telefone: telefone.trim() || null,
    });
    if (!dados.success) {
      toast.error(dados.error.issues[0]?.message ?? "Dados inválidos");
      return;
    }
    setSalvando(true);
    try {
      const r = await apiFetch<{ fornecedorId: string; documentosLigados: number }>(
        `/central-notas/${documentoId}/fornecedor`,
        { method: "POST", body: dados.data },
      );
      toast.success(
        r.documentosLigados > 1
          ? `Fornecedor cadastrado e ligado a ${r.documentosLigados} documentos; aguardando o ERP`
          : "Fornecedor cadastrado; aguardando o ERP",
      );
      onCadastrado();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Não foi possível cadastrar o fornecedor");
    } finally {
      setSalvando(false);
    }
  };

  const municipio = [e.municipio, e.uf].filter(Boolean).join(" / ");
  const situacao = e.receita?.situacaoCadastral ?? null;
  const irregular = !!situacao && situacao.toUpperCase() !== "ATIVA";
  return (
    <>
      <div className="space-y-1.5">
        <Linha label="Razão social" value={e.razaoSocial} />
        <Linha label="Nome fantasia" value={e.nomeFantasia} />
        <Linha label={e.tipoPessoa === "fisica" ? "CPF" : "CNPJ"} value={documentoFiscal(e.cnpjCpf)} />
        <Linha label="Inscrição estadual" value={e.inscricaoEstadual} />
        <Linha label="Endereço" value={[e.endereco, e.complemento].filter(Boolean).join(" — ")} />
        <Linha label="Bairro" value={e.bairro} />
        <Linha label="Município" value={municipio} />
        <Linha label="CEP" value={e.cep} />
        {e.tipoPessoa === "juridica" && (
          <Linha label="Situação na Receita" value={situacao ?? "Não foi possível consultar"} />
        )}
      </div>
      {irregular && (
        <p className="text-sm text-destructive">
          Este CNPJ não está ativo na Receita. Confira com o fornecedor antes de cadastrar.
        </p>
      )}
      {!!e.receita?.completados.length && (
        <p className="text-xs text-muted-foreground">
          Completado pela Receita: {e.receita.completados.join(", ")}.
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <FieldLabel htmlFor="forn-email">E-mail</FieldLabel>
          <Input id="forn-email" type="email" value={email} maxLength={120} onChange={(ev) => setEmail(ev.target.value)} />
        </div>
        <div className="space-y-1">
          <FieldLabel htmlFor="forn-telefone">Telefone</FieldLabel>
          <Input id="forn-telefone" value={telefone} maxLength={20} onChange={(ev) => setTelefone(ev.target.value)} />
        </div>
      </div>
      <DialogFooter>
        <Button onClick={() => void cadastrar()} disabled={salvando}>
          {salvando && <Loader2 className="mr-1 size-4 animate-spin" />}
          Cadastrar e enviar ao ERP
        </Button>
      </DialogFooter>
    </>
  );
}
