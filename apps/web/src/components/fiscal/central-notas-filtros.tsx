"use client";

import { useId, useState } from "react";
import type { DocumentoRecebidoAtencao, DocumentoRecebidoLancamentoFiltro } from "@plataforma/contracts";
import { FiltersSheet } from "@/components/crud/filters-sheet";
import { FornecedorCombobox } from "@/components/crud/fornecedor-combobox";
import { ORIGEM_DOCUMENTO_LABEL } from "@/components/fiscal/documento-recebido-status";
import { FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

/** Filtros da cortina da Central de Notas; vazio = sem filtro. */
export type FiltrosCentral = {
  idade: "" | Extract<DocumentoRecebidoAtencao, "ate_7" | "de_8_a_30" | "acima_30">;
  lancamento: string;
  fornecedorId: string;
  uf: string;
  origem: string;
  xml: string;
  emissaoDe: string;
  emissaoAte: string;
  recebidoDe: string;
  recebidoAte: string;
  valorDe: string;
  valorAte: string;
};

export const SEM_FILTROS_CENTRAL: FiltrosCentral = {
  idade: "",
  lancamento: "",
  fornecedorId: "",
  uf: "",
  origem: "",
  xml: "",
  emissaoDe: "",
  emissaoAte: "",
  recebidoDe: "",
  recebidoAte: "",
  valorDe: "",
  valorAte: "",
};

const LANCAMENTO_LABEL: Record<DocumentoRecebidoLancamentoFiltro, string> = {
  pronto: "Pronto para lançar (tudo amarrado)",
  falta_amarrar: "Falta amarrar item",
  sem_fornecedor: "Emitente sem cadastro",
  com_pedido: "Cita pedido de compra",
};

const IDADE_LABEL: Record<Exclude<FiltrosCentral["idade"], "">, string> = {
  ate_7: "Até 7 dias",
  de_8_a_30: "8 a 30 dias",
  acima_30: "Acima de 30 dias",
};

const UFS = "AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO".split(" ");

/** Select com a opção "Todos" (valor vazio). */
function CampoSelect({
  rotulo,
  valor,
  onChange,
  opcoes,
}: {
  rotulo: string;
  valor: string;
  onChange: (v: string) => void;
  opcoes: Record<string, string>;
}) {
  const id = useId();
  return (
    <div className="space-y-2">
      <FieldLabel htmlFor={id}>{rotulo}</FieldLabel>
      <Select value={valor || "todos"} onValueChange={(v) => onChange(v === "todos" ? "" : v)}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="todos">Todos</SelectItem>
          {Object.entries(opcoes).map(([v, texto]) => (
            <SelectItem key={v} value={v}>
              {texto}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/** De/até na mesma linha, com um rótulo só. */
function CampoEntre({
  rotulo,
  tipo,
  de,
  ate,
  onChange,
}: {
  rotulo: string;
  tipo: "date" | "number";
  de: string;
  ate: string;
  onChange: (de: string, ate: string) => void;
}) {
  const extras = tipo === "number" ? { step: "0.01", inputMode: "decimal" as const } : {};
  return (
    <div className="space-y-2">
      <FieldLabel>{rotulo}</FieldLabel>
      <div className="grid grid-cols-2 gap-2">
        <Input
          type={tipo}
          aria-label={`${rotulo} — de`}
          value={de}
          min={tipo === "number" ? 0 : undefined}
          max={ate || undefined}
          onChange={(e) => onChange(e.target.value, ate)}
          {...extras}
        />
        <Input
          type={tipo}
          aria-label={`${rotulo} — até`}
          value={ate}
          min={de || (tipo === "number" ? 0 : undefined)}
          onChange={(e) => onChange(de, e.target.value)}
          {...extras}
        />
      </div>
    </div>
  );
}

/** Botão Filtros da Central de Notas e a cortina com os campos. */
export function CentralNotasFiltros({
  filtros,
  onAplicar,
}: {
  filtros: FiltrosCentral;
  onAplicar: (f: FiltrosCentral) => void;
}) {
  const [rascunho, setRascunho] = useState(filtros);
  const mudar = (campos: Partial<FiltrosCentral>) => setRascunho((r) => ({ ...r, ...campos }));

  return (
    <FiltersSheet
      active={Object.values(filtros).some((v) => v !== "")}
      onOpen={() => setRascunho(filtros)}
      onApply={() => onAplicar(rascunho)}
      onClear={() => onAplicar(SEM_FILTROS_CENTRAL)}
    >
      <CampoSelect
        rotulo="Idade dos não lançados"
        valor={rascunho.idade}
        onChange={(v) => mudar({ idade: v as FiltrosCentral["idade"] })}
        opcoes={IDADE_LABEL}
      />
      <CampoSelect
        rotulo="Lançamento"
        valor={rascunho.lancamento}
        onChange={(v) => mudar({ lancamento: v })}
        opcoes={LANCAMENTO_LABEL}
      />
      <div className="space-y-2">
        <FieldLabel>Fornecedor</FieldLabel>
        <FornecedorCombobox
          value={rascunho.fornecedorId || null}
          onChange={(f) => mudar({ fornecedorId: f?.id ?? "" })}
          placeholder="Todos"
        />
      </div>
      <CampoEntre
        rotulo="Emitido entre"
        tipo="date"
        de={rascunho.emissaoDe}
        ate={rascunho.emissaoAte}
        onChange={(emissaoDe, emissaoAte) => mudar({ emissaoDe, emissaoAte })}
      />
      <CampoEntre
        rotulo="Chegou entre"
        tipo="date"
        de={rascunho.recebidoDe}
        ate={rascunho.recebidoAte}
        onChange={(recebidoDe, recebidoAte) => mudar({ recebidoDe, recebidoAte })}
      />
      <CampoEntre
        rotulo="Valor entre"
        tipo="number"
        de={rascunho.valorDe}
        ate={rascunho.valorAte}
        onChange={(valorDe, valorAte) => mudar({ valorDe, valorAte })}
      />
      <CampoSelect
        rotulo="UF do emitente"
        valor={rascunho.uf}
        onChange={(uf) => mudar({ uf })}
        opcoes={Object.fromEntries(UFS.map((u) => [u, u]))}
      />
      <CampoSelect
        rotulo="Origem"
        valor={rascunho.origem}
        onChange={(origem) => mudar({ origem })}
        opcoes={ORIGEM_DOCUMENTO_LABEL}
      />
      <CampoSelect
        rotulo="XML"
        valor={rascunho.xml}
        onChange={(xml) => mudar({ xml })}
        opcoes={{ com: "Com XML", sem: "Sem XML" }}
      />
    </FiltersSheet>
  );
}
