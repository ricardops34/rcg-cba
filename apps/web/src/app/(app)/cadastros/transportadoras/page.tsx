"use client";

import { useState } from "react";
import type { Transportadora } from "@plataforma/contracts";
import type { ColumnDef } from "@/components/crud/entity-table";
import { StatusDot } from "@/components/crud/status-dot";
import { CadastroFiscalLista } from "@/components/fiscal/cadastro-fiscal-lista";
import { TransportadoraSheet } from "@/components/compras/transportadora-sheet";
import { documentoFiscal } from "@/lib/formato";

const colunas: ColumnDef<Transportadora>[] = [
  { header: "Código", sortKey: "codigoErp", cell: (t) => <span className="font-mono text-xs">{t.codigoErp || "—"}</span> },
  {
    header: "Transportadora",
    sortKey: "nome",
    cell: (t) => (
      <span className="flex flex-col">
        <span className="font-medium">{t.nome}</span>
        {t.nomeFantasia && t.nomeFantasia !== t.nome && (
          <span className="text-xs text-muted-foreground">{t.nomeFantasia}</span>
        )}
      </span>
    ),
  },
  { header: "CNPJ/CPF", sortKey: "cnpjCpf", cell: (t) => <span className="tabular-nums">{documentoFiscal(t.cnpjCpf)}</span> },
  {
    header: "Município",
    sortKey: "municipio",
    cell: (t) => (t.municipio ? `${t.municipio}${t.uf ? ` - ${t.uf}` : ""}` : "—"),
  },
  {
    header: "Fornecedor",
    cell: (t) =>
      t.fornecedor ? <span className="font-mono text-xs">{t.fornecedor.codigoErp || t.fornecedor.razaoSocial}</span> : "—",
  },
  {
    header: "Prazo",
    sortKey: "prazoEntregaDias",
    cell: (t) => (t.prazoEntregaDias ? `${t.prazoEntregaDias} dia(s)` : <span className="text-muted-foreground">Histórico</span>),
  },
  { header: "Status", sortKey: "ativo", cell: (t) => <StatusDot active={t.ativo} /> },
];

// Espelho da SA4: entra e sai por /integracao/transportadoras. Aqui só o prazo
// de entrega se edita.
export default function TransportadorasPage() {
  const [id, setId] = useState<string | null>(null);
  return (
    <>
      <CadastroFiscalLista<Transportadora>
        recurso="transportadoras"
        colunas={colunas}
        vazio="Nenhuma transportadora. O cadastro chega pela integração com o ERP."
        storageKey="cadastros-transportadoras"
        onRowClick={(t) => setId(t.id)}
      />
      <TransportadoraSheet id={id} onOpenChange={(aberto) => !aberto && setId(null)} />
    </>
  );
}
