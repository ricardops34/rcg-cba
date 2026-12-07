"use client";

import { useState } from "react";
import { EMAIL_ENVIADO_TIPO_LABEL, type EmailEnviado } from "@plataforma/contracts";
import { EmailSituacao, EmailSituacaoLegenda } from "@/components/comercial/email-situacao";
import { EntityTable, type ColumnDef } from "@/components/crud/entity-table";
import { useResourceList } from "@/hooks/use-resource";
import { useTamanhoPagina } from "@/hooks/use-tamanho-pagina";

const dataHora = (v: string) => new Date(v).toLocaleString("pt-BR");

const colunas: ColumnDef<EmailEnviado>[] = [
  { header: "Enviado em", sortKey: "createdAt", cell: (e) => dataHora(e.createdAt) },
  { header: "Tipo", cell: (e) => EMAIL_ENVIADO_TIPO_LABEL[e.tipo] },
  {
    header: "Assunto",
    className: "whitespace-normal",
    cell: (e) => <span className="block max-w-80">{e.assunto}</span>,
  },
  { header: "E-mail", cell: (e) => e.destino ?? "—" },
  { header: "Enviado por", cell: (e) => e.autorNome ?? "Automático" },
  { header: "Situação", cell: (e) => <EmailSituacao e={e} /> },
];

/** Aba E-mails da Posição de Cliente: o que foi enviado, lido e respondido (07/12/2026). */
export function PosicaoClienteEmails({ clienteId }: { clienteId: string }) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useTamanhoPagina(20);
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
  const { data, isLoading, error } = useResourceList<EmailEnviado>(
    `emails-enviados/cliente/${clienteId}`,
    { page, pageSize, sortBy: "createdAt", sortOrder },
  );

  return (
    <div className="space-y-3">
      <EntityTable
        columns={colunas}
        rows={data?.data ?? []}
        rowKey={(e) => e.id}
        isLoading={isLoading}
        error={error}
        page={data?.page ?? page}
        pageSize={data?.pageSize ?? pageSize}
        total={data?.total ?? 0}
        totalPages={data?.totalPages ?? 1}
        onPageChange={setPage}
        onPageSizeChange={(n) => {
          setPageSize(n);
          setPage(1);
        }}
        emptyMessage="Nenhum e-mail enviado a este cliente."
        storageKey="posicao-cliente-emails"
        sortBy="createdAt"
        sortOrder={sortOrder}
        onSortChange={(_, ordem) => setSortOrder(ordem)}
        mobileCard={(e) => (
          <div className="space-y-1">
            <p className="text-sm font-medium">{e.assunto}</p>
            <p className="text-xs text-muted-foreground">
              {EMAIL_ENVIADO_TIPO_LABEL[e.tipo]} · {dataHora(e.createdAt)}
            </p>
            <p className="text-xs break-all text-muted-foreground">{e.destino ?? "—"}</p>
            <EmailSituacao e={e} />
          </div>
        )}
      />
      <EmailSituacaoLegenda />
    </div>
  );
}
