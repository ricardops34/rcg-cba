import type { ReactNode } from "react";

/** Rótulo e valor no detalhe do documento; vazio vira travessão. */
export function Info({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-sm">{value || "—"}</p>
    </div>
  );
}
