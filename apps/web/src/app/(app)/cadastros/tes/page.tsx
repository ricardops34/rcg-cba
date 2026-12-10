"use client";

import type { Tes } from "@plataforma/contracts";
import type { ColumnDef } from "@/components/crud/entity-table";
import { StatusDot } from "@/components/crud/status-dot";
import { CadastroFiscalLista } from "@/components/fiscal/cadastro-fiscal-lista";

const simNao = (v: boolean | null) => (v == null ? "—" : v ? "Sim" : "Não");

const PODER3: Record<string, string> = { R: "Remessa", D: "Devolução", N: "Não" };

// Espelho read-only da SF4 (Central de Notas): entra e sai por /integracao/tes.
export default function TesPage() {
  const colunas: ColumnDef<Tes>[] = [
    { header: "Código", sortKey: "codigoErp", cell: (t) => <span className="font-mono text-xs">{t.codigoErp || "—"}</span> },
    { header: "Tipo", sortKey: "tipo", cell: (t) => (t.tipo === "E" ? "Entrada" : "Saída") },
    { header: "Descrição", sortKey: "descricao", cell: (t) => <span className="font-medium">{t.descricao}</span> },
    { header: "CFOP", sortKey: "cfop", cell: (t) => <span className="font-mono text-xs">{t.cfop || "—"}</span> },
    { header: "Calcula ICMS", cell: (t) => simNao(t.calculaIcms) },
    { header: "Credita ICMS", cell: (t) => simNao(t.creditaIcms) },
    { header: "Calcula IPI", cell: (t) => simNao(t.calculaIpi) },
    { header: "Credita IPI", cell: (t) => simNao(t.creditaIpi) },
    { header: "Gera duplicata", cell: (t) => simNao(t.geraDuplicata) },
    { header: "Atualiza estoque", cell: (t) => simNao(t.atualizaEstoque) },
    { header: "Poder de terceiros", cell: (t) => (t.poderTerceiros ? PODER3[t.poderTerceiros] ?? t.poderTerceiros : "—") },
    { header: "Finalidade", cell: (t) => <span className="text-xs">{t.finalidade || "—"}</span> },
    { header: "Status", sortKey: "ativo", cell: (t) => <StatusDot active={t.ativo} /> },
  ];

  return (
    <CadastroFiscalLista<Tes>
      recurso="tes"
      colunas={colunas}
      vazio="Nenhuma TES."
      storageKey="cadastros-tes"
      filtroExtra={{
        rotulo: "Tipo",
        param: "tipo",
        opcoes: [
          { valor: "E", rotulo: "Entrada" },
          { valor: "S", rotulo: "Saída" },
        ],
      }}
    />
  );
}
