"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { toast } from "sonner";
import type { AniversarianteImportarResultado } from "@plataforma/contracts";
import { ApiError, apiFetch } from "@/lib/api-client";
import { baixarModelo, lerPlanilha, type PlanilhaLida } from "@/lib/aniversariantes";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

export function AniversariantesImportarDialog({ onFechar }: { onFechar: () => void }) {
  const queryClient = useQueryClient();
  const [lida, setLida] = useState<PlanilhaLida | null>(null);

  const importar = useMutation({
    mutationFn: () =>
      apiFetch<AniversarianteImportarResultado>("/aniversariantes/importar", {
        method: "POST",
        body: { linhas: lida!.linhas },
      }),
    onSuccess: (r) => {
      toast.success(
        `${r.criados} cadastrado(s), ${r.atualizados} atualizado(s)` +
          (r.mantidos.length ? ` e ${r.mantidos.length} já tinham a data no sistema` : ""),
      );
      void queryClient.invalidateQueries({ queryKey: ["aniversariantes"] });
      void queryClient.invalidateQueries({ queryKey: ["inicio", "aniversariantes"] });
      onFechar();
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Erro ao importar a planilha"),
  });

  const escolher = async (arquivo: File | undefined) => {
    setLida(null);
    if (!arquivo) return;
    try {
      setLida(await lerPlanilha(arquivo));
    } catch {
      setLida({ linhas: [], erros: ["Não foi possível ler o arquivo. Salve a planilha como .xlsx."] });
    }
  };

  return (
    <Dialog open onOpenChange={(v) => !v && !importar.isPending && onFechar()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Importar aniversariantes</DialogTitle>
          <DialogDescription>
            Colunas Nome, Data (dia/mês) e Setor. O ano, se vier, não é enviado. Nome igual ao de um usuário ou
            vendedor fica ligado a ele; quem já tem a data no sistema não muda.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <Button type="button" variant="outline" onClick={() => void baixarModelo()}>
            <Download className="size-4" /> Baixar modelo
          </Button>
          <div className="space-y-2">
            <FieldLabel htmlFor="aniv-planilha">Planilha (.xlsx)</FieldLabel>
            <Input
              id="aniv-planilha"
              type="file"
              accept=".xlsx"
              disabled={importar.isPending}
              onChange={(e) => void escolher(e.target.files?.[0])}
            />
          </div>
          {lida && (
            <div className="space-y-1 text-sm">
              <p>{lida.linhas.length} linha(s) para importar.</p>
              {lida.erros.length > 0 && (
                <ul className="max-h-40 overflow-y-auto text-xs text-destructive">
                  {lida.erros.map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={importar.isPending} onClick={onFechar}>
            Cancelar
          </Button>
          <Button type="button" disabled={!lida?.linhas.length || importar.isPending} onClick={() => importar.mutate()}>
            {importar.isPending ? "Importando..." : "Importar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
