"use client";

import type { CentroCusto } from "@plataforma/contracts";
import type { ColumnDef } from "@/components/crud/entity-table";
import { StatusDot } from "@/components/crud/status-dot";
import { CadastroFiscalLista } from "@/components/fiscal/cadastro-fiscal-lista";

const CLASSE: Record<string, string> = { "1": "Sintético", "2": "Analítico" };

// Espelho read-only da CTT (Central de Notas): entra e sai por /integracao/centros-custo.
export default function CentrosCustoPage() {
  const colunas: ColumnDef<CentroCusto>[] = [
    { header: "Código", sortKey: "codigoErp", cell: (c) => <span className="font-mono text-xs">{c.codigoErp || "—"}</span> },
    { header: "Descrição", sortKey: "descricao", cell: (c) => <span className="font-medium">{c.descricao}</span> },
    { header: "Classe", sortKey: "classe", cell: (c) => (c.classe ? CLASSE[c.classe] ?? c.classe : "—") },
    { header: "Status", sortKey: "ativo", cell: (c) => <StatusDot active={c.ativo} /> },
  ];
  return (
    <CadastroFiscalLista<CentroCusto>
      recurso="centros-custo"
      colunas={colunas}
      vazio="Nenhum centro de custo."
    />
  );
}
