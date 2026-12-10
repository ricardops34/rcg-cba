"use client";

import type { Natureza } from "@plataforma/contracts";
import type { ColumnDef } from "@/components/crud/entity-table";
import { StatusDot } from "@/components/crud/status-dot";
import { CadastroFiscalLista } from "@/components/fiscal/cadastro-fiscal-lista";

const TIPO: Record<string, string> = { R: "Receita", D: "Despesa" };

// Espelho read-only da SED (Central de Notas): entra e sai por /integracao/naturezas.
export default function NaturezasPage() {
  const colunas: ColumnDef<Natureza>[] = [
    { header: "Código", sortKey: "codigoErp", cell: (n) => <span className="font-mono text-xs">{n.codigoErp || "—"}</span> },
    { header: "Descrição", sortKey: "descricao", cell: (n) => <span className="font-medium">{n.descricao}</span> },
    { header: "Tipo", sortKey: "tipo", cell: (n) => (n.tipo ? TIPO[n.tipo] ?? n.tipo : "—") },
    { header: "Status", sortKey: "ativo", cell: (n) => <StatusDot active={n.ativo} /> },
  ];
  return <CadastroFiscalLista<Natureza> recurso="naturezas" colunas={colunas} vazio="Nenhuma natureza." />;
}
