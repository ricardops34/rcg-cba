"use client";

import { useRouter } from "next/navigation";
import { DocumentosDashboard } from "@/components/fiscal/documentos-dashboard";
import { useAuthStore } from "@/stores/auth-store";

/** Administrativo > Dashboard de Documentos: o clique no que falta leva à Central de Notas. */
export default function DashboardDocumentosPage() {
  const router = useRouter();
  const abreCentral = useAuthStore((s) => s.hasPermission("central-notas", "visualizar"));
  return (
    <DocumentosDashboard
      onALancar={
        abreCentral
          ? ({ de, ate, modelo }) =>
              router.push(
                `/cadastros/central-notas?${new URLSearchParams({ de, ate, ...(modelo ? { modelo } : {}) })}`,
              )
          : undefined
      }
    />
  );
}
