"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  amarracaoProdutoCreateSchema,
  amarracaoProdutoUpdateSchema,
  type AmarracaoProduto,
  type AmarracaoTipo,
} from "@plataforma/contracts";
import { ApiError, apiFetch } from "@/lib/api-client";
import { codigoClienteErp } from "@/lib/codigo-cliente";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ProdutoCombobox } from "@/components/crud/produto-combobox";
import { ClienteCombobox } from "@/components/crud/cliente-combobox";
import { FornecedorCombobox } from "@/components/crud/fornecedor-combobox";

interface Props {
  aberta: boolean;
  onOpenChange: (aberta: boolean) => void;
  /** Amarração a alterar; sem ela, inclusão. */
  amarracao: AmarracaoProduto | null;
  /** Tipo inicial da inclusão (o filtro da tela). */
  tipoInicial: AmarracaoTipo;
  /**
   * Inclusão a partir de um item do XML (Central de Notas): parceiro, código
   * e descrição vêm do documento e ficam fixos — só falta o nosso produto.
   */
  doItem?: ItemDoXml | null;
  /** Depois de salvar (ex.: a Central relê o documento). */
  onSalva?: () => void;
}

export type ItemDoXml = {
  tipo: AmarracaoTipo;
  parceiro: { id: string; codigoErp: string | null; razaoSocial: string };
  codigo: string;
  descricao: string | null;
  /** Unidade do item no XML (uCom), para escolher 1ª ou 2ª unidade. */
  unidadeXml: string | null;
};

/**
 * Inclusão e alteração da amarração produto × fornecedor (SA5) ou × cliente
 * (SA7). O que se salva aqui fica "Aguardando ERP" até o ERP gravar.
 * Na alteração, parceiro e produto ficam fixos: trocá-los muda a chave no ERP.
 */
export function AmarracaoDialog({ aberta, onOpenChange, amarracao, tipoInicial, doItem = null, onSalva }: Props) {
  const [ocupado, setOcupado] = useState(false);
  return (
    <Dialog open={aberta} onOpenChange={(a) => !ocupado && onOpenChange(a)}>
      <DialogContent className="sm:max-w-lg">
        {/* A chave remonta o formulário a cada abertura: o estado nasce da
            amarração escolhida, sem efeito copiando props. */}
        {aberta && (
          <AmarracaoForm
            key={amarracao?.id ?? (doItem ? `item-${doItem.parceiro.id}-${doItem.codigo}` : `novo-${tipoInicial}`)}
            amarracao={amarracao}
            tipoInicial={doItem?.tipo ?? tipoInicial}
            doItem={doItem}
            onSalva={onSalva}
            onFechar={() => onOpenChange(false)}
            onOcupado={setOcupado}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function AmarracaoForm({
  amarracao,
  tipoInicial,
  doItem,
  onSalva,
  onFechar,
  onOcupado,
}: {
  amarracao: AmarracaoProduto | null;
  tipoInicial: AmarracaoTipo;
  doItem: ItemDoXml | null;
  onSalva?: () => void;
  onFechar: () => void;
  onOcupado: (ocupado: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [tipo, setTipo] = useState<AmarracaoTipo>(amarracao?.tipo ?? tipoInicial);
  const [fornecedorId, setFornecedorId] = useState<string | null>(
    amarracao?.fornecedor?.id ?? (doItem?.tipo === "fornecedor" ? doItem.parceiro.id : null),
  );
  const [clienteId, setClienteId] = useState<string | null>(
    amarracao?.cliente?.id ?? (doItem?.tipo === "cliente" ? doItem.parceiro.id : null),
  );
  const [produto, setProduto] = useState<{ id: string; unidade?: string | null; segundaUnidade?: string | null } | null>(
    amarracao?.produto ?? null,
  );
  const [codigo, setCodigo] = useState(amarracao?.codigoParceiro ?? doItem?.codigo ?? "");
  const [descricao, setDescricao] = useState(amarracao?.descricaoParceiro ?? doItem?.descricao ?? "");
  const [unidadeNfe, setUnidadeNfe] = useState<"1" | "2">(amarracao?.unidadeNfe ?? "1");

  const corpo = amarracao
    ? amarracaoProdutoUpdateSchema.safeParse({
        codigoParceiro: codigo,
        descricaoParceiro: descricao.trim() || null,
        ...(tipo === "fornecedor" ? { unidadeNfe } : {}),
      })
    : amarracaoProdutoCreateSchema.safeParse({
        tipo,
        fornecedorId: tipo === "fornecedor" ? fornecedorId : null,
        clienteId: tipo === "cliente" ? clienteId : null,
        produtoId: produto?.id ?? "",
        codigoParceiro: codigo,
        descricaoParceiro: descricao.trim() || null,
        unidadeNfe: tipo === "fornecedor" ? unidadeNfe : null,
      });

  const salvar = useMutation({
    mutationFn: () =>
      amarracao
        ? apiFetch(`/amarracoes-produto/${amarracao.id}`, { method: "PATCH", body: corpo.data })
        : apiFetch("/amarracoes-produto", { method: "POST", body: corpo.data }),
    onMutate: () => onOcupado(true),
    onSettled: () => onOcupado(false),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["amarracoes-produto"] });
      toast.success("Amarração salva — aguardando o ERP gravar");
      onSalva?.();
      onFechar();
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : "Erro ao salvar a amarração"),
  });

  const parceiroFixo = amarracao?.fornecedor ?? amarracao?.cliente ?? doItem?.parceiro;
  // Na SA5 o código do fornecedor está na chave única: depois de gravada no
  // ERP, trocar o código seria outra amarração. Vindo do XML, o código é o do
  // item — outro não casaria com a nota.
  const codigoFixo = (!!amarracao?.chave && amarracao.tipo === "fornecedor") || !!doItem;
  const temSegunda = !!produto?.segundaUnidade;

  return (
    <>
        <DialogHeader>
          <DialogTitle>{amarracao ? "Alterar amarração" : "Nova amarração"}</DialogTitle>
          <DialogDescription>
            O código do produto no {tipo === "fornecedor" ? "fornecedor" : "cliente"} é o que vem no XML da nota. A
            amarração vai para o ERP depois de salva.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (corpo.success && !salvar.isPending) salvar.mutate();
          }}
        >
          {!amarracao && !doItem && (
            <div className="space-y-2">
              <FieldLabel>Tipo</FieldLabel>
              <Select value={tipo} onValueChange={(v) => setTipo(v as AmarracaoTipo)}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="fornecedor">Produto × fornecedor (compra)</SelectItem>
                  <SelectItem value="cliente">Produto × cliente (devolução)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-2">
            <FieldLabel>{tipo === "fornecedor" ? "Fornecedor" : "Cliente"}</FieldLabel>
            {parceiroFixo ? (
              <p className="text-sm">
                <span className="font-mono text-xs">
                  {tipo === "cliente" ? codigoClienteErp(parceiroFixo.codigoErp) : parceiroFixo.codigoErp}
                </span>{" "}
                — {parceiroFixo.razaoSocial}
              </p>
            ) : tipo === "fornecedor" ? (
              <FornecedorCombobox value={fornecedorId} onChange={(f) => setFornecedorId(f?.id ?? null)} />
            ) : (
              <ClienteCombobox value={clienteId} onChange={setClienteId} />
            )}
          </div>

          <div className="space-y-2">
            <FieldLabel>Produto</FieldLabel>
            {amarracao ? (
              <p className="text-sm">
                <span className="font-mono text-xs">{amarracao.produto.codigoErp}</span> —{" "}
                {amarracao.produto.descricao}
              </p>
            ) : (
              <ProdutoCombobox
                value={produto?.id ?? null}
                onChange={(p) => {
                  setProduto(p);
                  if (!p?.segundaUnidade) setUnidadeNfe("1");
                }}
              />
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <FieldLabel htmlFor="amarracao-codigo">
                Código no {tipo === "fornecedor" ? "fornecedor" : "cliente"}
              </FieldLabel>
              <Input
                id="amarracao-codigo"
                value={codigo}
                maxLength={60}
                onChange={(e) => setCodigo(e.target.value)}
                className="font-mono"
                disabled={codigoFixo}
              />
              {codigoFixo && !doItem && (
                <p className="text-xs text-muted-foreground">
                  Faz parte da chave no ERP. Para outro código, inclua uma amarração nova.
                </p>
              )}
            </div>
            {tipo === "fornecedor" && (
              <div className="space-y-2">
                <FieldLabel>Unidade na NF-e</FieldLabel>
                <Select value={unidadeNfe} onValueChange={(v) => setUnidadeNfe(v as "1" | "2")}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="1">1ª unidade{produto?.unidade ? ` (${produto.unidade})` : ""}</SelectItem>
                    {temSegunda && <SelectItem value="2">2ª unidade ({produto?.segundaUnidade})</SelectItem>}
                  </SelectContent>
                </Select>
                {doItem?.unidadeXml && (
                  <p className="text-xs text-muted-foreground">No XML: {doItem.unidadeXml}</p>
                )}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <FieldLabel htmlFor="amarracao-descricao">Descrição no {tipo === "fornecedor" ? "fornecedor" : "cliente"}</FieldLabel>
            <Input
              id="amarracao-descricao"
              value={descricao}
              maxLength={250}
              onChange={(e) => setDescricao(e.target.value)}
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onFechar} disabled={salvar.isPending}>
              Cancelar
            </Button>
            <Button type="submit" disabled={!corpo.success || salvar.isPending}>
              {salvar.isPending ? "Salvando..." : "Salvar"}
            </Button>
          </DialogFooter>
        </form>
    </>
  );
}
