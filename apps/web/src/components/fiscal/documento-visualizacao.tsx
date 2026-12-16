"use client";

import { useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Copy, Download, ExternalLink, Printer } from "lucide-react";
import { toast } from "sonner";
import { ApiError, apiArquivo, apiDownload } from "@/lib/api-client";
import { imprimirPdf } from "@/lib/imprimir-pdf";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

const erroDe = (e: unknown, padrao: string) => (e instanceof ApiError ? e.message : padrao);

/**
 * Indenta o XML para leitura: uma tag por linha, dois espaços por nível.
 * Só para mostrar — o download continua sendo o arquivo original.
 */
export function formatarXml(xml: string): string {
  let nivel = 0;
  return xml
    .replace(/>\s+</g, "><")
    .replace(/></g, ">\n<")
    .split("\n")
    .map((linha) => {
      const fecha = /^<\//.test(linha);
      const abreSemFechar = /^<[^!?/][^>]*[^/]>$/.test(linha) || /^<[^!?/>]>$/.test(linha);
      if (fecha) nivel = Math.max(nivel - 1, 0);
      const saida = "  ".repeat(nivel) + linha;
      if (abreSemFechar) nivel++;
      return saida;
    })
    .join("\n");
}

/** O DANFE ou DACTE gerado do XML, aberto dentro da cortina (Central de Notas). */
export function DanfeVisualizacao({ documentoId, nomePadrao }: { documentoId: string; nomePadrao: string }) {
  const { data, isLoading, error } = useQuery({
    queryKey: ["central-notas", documentoId, "danfe"],
    queryFn: () => apiArquivo(`/central-notas/${documentoId}/danfe`, nomePadrao),
    staleTime: 5 * 60_000,
  });
  const url = useMemo(() => (data ? URL.createObjectURL(data.blob) : null), [data]);
  useEffect(() => () => (url ? URL.revokeObjectURL(url) : undefined), [url]);

  if (isLoading) return <Skeleton className="h-[70vh] w-full rounded-xl" />;
  if (error) return <p className="text-sm text-destructive">{erroDe(error, "Não foi possível gerar o documento")}</p>;
  if (!data || !url) return null;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" size="sm" onClick={() => imprimirPdf(data.blob)}>
          <Printer className="size-4" /> Imprimir
        </Button>
        <Button variant="outline" size="sm" onClick={() => window.open(url, "_blank", "noopener")}>
          <ExternalLink className="size-4" /> Abrir em outra aba
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            apiDownload(`/central-notas/${documentoId}/danfe`, nomePadrao).catch((e: unknown) =>
              toast.error(erroDe(e, "Não foi possível baixar o documento")),
            )
          }
        >
          <Download className="size-4" /> Baixar PDF
        </Button>
      </div>
      <iframe title="Documento" src={url} className="h-[70vh] w-full rounded-md border" />
    </div>
  );
}

/** O XML do documento, indentado; copiar e baixar só para quem exporta. */
export function XmlVisualizacao({
  documentoId,
  nomePadrao,
  podeBaixar,
}: {
  documentoId: string;
  nomePadrao: string;
  podeBaixar: boolean;
}) {
  const { data, isLoading, error } = useQuery({
    queryKey: ["central-notas", documentoId, "xml-texto"],
    queryFn: async () => {
      const { blob } = await apiArquivo(`/central-notas/${documentoId}/xml`, nomePadrao);
      const original = await blob.text();
      return { original, formatado: formatarXml(original) };
    },
    staleTime: 5 * 60_000,
  });

  if (isLoading) return <Skeleton className="h-[60vh] w-full rounded-xl" />;
  if (error) return <p className="text-sm text-destructive">{erroDe(error, "Não foi possível carregar o XML")}</p>;
  if (!data) return null;
  return (
    <div className="space-y-2">
      {podeBaixar && (
        <div className="flex justify-end gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              navigator.clipboard
                .writeText(data.original)
                .then(() => toast.success("XML copiado"))
                .catch(() => toast.error("Não foi possível copiar"))
            }
          >
            <Copy className="size-4" /> Copiar
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              apiDownload(`/central-notas/${documentoId}/xml`, nomePadrao).catch((e: unknown) =>
                toast.error(erroDe(e, "Não foi possível baixar o XML")),
              )
            }
          >
            <Download className="size-4" /> Baixar XML
          </Button>
        </div>
      )}
      <pre className="max-h-[60vh] overflow-auto rounded-md border bg-muted/40 p-3 font-mono text-xs leading-relaxed whitespace-pre">
        {data.formatado}
      </pre>
    </div>
  );
}
