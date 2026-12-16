"use client";

import { useState } from "react";
import { FileUp, Loader2 } from "lucide-react";
import { toast } from "sonner";
import type { DocumentoRecebidoUploadResultado } from "@plataforma/contracts";
import { ApiError, apiUpload } from "@/lib/api-client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const SITUACAO: Record<
  DocumentoRecebidoUploadResultado["situacao"],
  { label: string; variant: "default" | "secondary" | "outline" | "destructive" }
> = {
  incluido: { label: "Incluído", variant: "default" },
  completado: { label: "XML completado", variant: "secondary" },
  ja_existia: { label: "Já existia", variant: "outline" },
  recusado: { label: "Recusado", variant: "destructive" },
};

/** Até 50 XML (NF-e, CT-e ou NFS-e nacional) por envio; cada arquivo volta com a situação e o motivo. */
export function EnviarXmlDialog({
  open,
  onOpenChange,
  onEnviado,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEnviado: () => void;
}) {
  const [arquivos, setArquivos] = useState<File[]>([]);
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState<DocumentoRecebidoUploadResultado[] | null>(null);

  const fechar = (aberto: boolean) => {
    if (enviando) return;
    if (!aberto) {
      setArquivos([]);
      setResultado(null);
    }
    onOpenChange(aberto);
  };

  const enviar = async () => {
    if (!arquivos.length) return;
    setEnviando(true);
    try {
      const form = new FormData();
      arquivos.forEach((a) => form.append("files", a));
      const r = await apiUpload<DocumentoRecebidoUploadResultado[]>("/central-notas/upload", form);
      setResultado(r);
      const novos = r.filter((x) => x.situacao === "incluido" || x.situacao === "completado").length;
      if (novos) onEnviado();
      toast.success(`${novos} de ${r.length} arquivo(s) entraram na Central`);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Não foi possível enviar os arquivos");
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={fechar}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Enviar XML</DialogTitle>
          <DialogDescription>
            NF-e, CT-e ou NFS-e nacional emitidos contra a empresa, até 50 arquivos .xml por vez. Documento que já está na Central não
            duplica.
          </DialogDescription>
        </DialogHeader>

        {!resultado ? (
          <Input
            type="file"
            accept=".xml,text/xml,application/xml"
            multiple
            disabled={enviando}
            onChange={(e) => setArquivos(Array.from(e.target.files ?? []).slice(0, 50))}
          />
        ) : (
          <div className="max-h-96 overflow-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Arquivo</TableHead>
                  <TableHead>Situação</TableHead>
                  <TableHead>Motivo</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {resultado.map((r, i) => (
                  <TableRow key={`${r.arquivo}-${i}`}>
                    <TableCell className="font-mono text-xs">{r.arquivo}</TableCell>
                    <TableCell>
                      <Badge variant={SITUACAO[r.situacao].variant}>{SITUACAO[r.situacao].label}</Badge>
                    </TableCell>
                    <TableCell className="text-xs">{r.mensagem}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}

        <DialogFooter>
          {!resultado ? (
            <>
              <Button variant="outline" onClick={() => fechar(false)} disabled={enviando}>
                Cancelar
              </Button>
              <Button onClick={enviar} disabled={!arquivos.length || enviando}>
                {enviando ? <Loader2 className="size-4 animate-spin" /> : <FileUp className="size-4" />}
                Enviar {arquivos.length ? `(${arquivos.length})` : ""}
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="outline"
                onClick={() => {
                  setResultado(null);
                  setArquivos([]);
                }}
              >
                Enviar outros
              </Button>
              <Button onClick={() => fechar(false)}>Fechar</Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
