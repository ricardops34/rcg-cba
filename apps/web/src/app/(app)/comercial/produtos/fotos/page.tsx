"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  Produto,
  ProdutoFotoCriterio,
  ProdutoFotoImportacaoItem,
} from "@plataforma/contracts";
import { ArrowLeft, Images, RefreshCw, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { ApiError, apiFetch, apiUpload, assetUrl } from "@/lib/api-client";
import { padronizarFotosProduto } from "@/lib/padronizar-foto";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ProdutoCombobox } from "@/components/crud/produto-combobox";
import { confirmar } from "@/components/ui/confirmar";

type FotoPendente = {
  id: string;
  url: string;
  miniaturaUrl?: string | null;
  nomeArquivo: string;
};

export default function ProdutoFotosPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [criterio, setCriterio] = useState<ProdutoFotoCriterio>("codigo_erp");
  const [resultado, setResultado] = useState<ProdutoFotoImportacaoItem[]>([]);
  const [selecionados, setSelecionados] = useState<
    Record<string, Produto | null>
  >({});

  const pendentes = useQuery({
    queryKey: ["produto-fotos", "pendentes"],
    queryFn: () => apiFetch<FotoPendente[]>("/produto-fotos/pendentes"),
  });

  const importar = useMutation({
    mutationFn: async (arquivos: File[]) => {
      // Em lotes: a API aceita até 100 arquivos por envio e o proxy do Next
      // corta o corpo em 100 MB. Lotes pequenos ficam bem abaixo dos dois.
      const itens: ProdutoFotoImportacaoItem[] = [];
      const padronizadas = await padronizarFotosProduto(arquivos);
      for (const lote of dividirEmLotes(padronizadas)) {
        const form = new FormData();
        lote.forEach((arquivo) => form.append("files", arquivo));
        itens.push(
          ...(await apiUpload<ProdutoFotoImportacaoItem[]>(
            `/produto-fotos/importar?criterio=${criterio}`,
            form,
          )),
        );
      }
      return itens;
    },
    onSuccess: (itens) => {
      setResultado(itens);
      void queryClient.invalidateQueries({
        queryKey: ["produto-fotos", "pendentes"],
      });
      const vinculadas = itens.filter(
        (item) => item.situacao === "vinculada",
      ).length;
      toast.success(
        `${vinculadas} de ${itens.length} foto(s) associada(s) automaticamente`,
      );
    },
    onError: (erro) =>
      toast.error(
        erro instanceof ApiError ? erro.message : "Falha ao importar fotos",
      ),
  });

  const vincular = async (fotoId: string) => {
    const produto = selecionados[fotoId];
    if (!produto) return;
    try {
      await apiFetch(`/produto-fotos/${fotoId}/vincular`, {
        method: "POST",
        body: { produtoId: produto.id },
      });
      setSelecionados((atual) => ({ ...atual, [fotoId]: null }));
      void pendentes.refetch();
      toast.success(`Foto associada a ${produto.codigoErp}`);
    } catch (erro) {
      toast.error(
        erro instanceof ApiError ? erro.message : "Falha ao associar foto",
      );
    }
  };

  const remover = async (fotoId: string) => {
    if (!(await confirmar({ titulo: "Remover definitivamente esta foto pendente?", acao: "Remover", destrutiva: true }))) return;
    try {
      await apiFetch(`/produto-fotos/${fotoId}`, { method: "DELETE" });
      void pendentes.refetch();
      toast.success("Foto pendente removida");
    } catch (erro) {
      toast.error(
        erro instanceof ApiError ? erro.message : "Falha ao remover foto",
      );
    }
  };

  return (
    <div data-tour="rotina" className="space-y-4">
      <div className="flex items-center gap-3">
        <Button aria-label="Voltar"
          variant="ghost"
          size="icon"
          onClick={() => router.push("/comercial/produtos")}
        >
          <ArrowLeft className="size-4" />
        </Button>
        <div>
          <p className="text-sm text-muted-foreground">
            Associe pelo nome do arquivo ou revise manualmente.
          </p>
        </div>
      </div>

      <Card data-tour="fotos-importar">
        <CardHeader>
          <CardTitle>Nova importação</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-64 space-y-1">
              <p className="text-sm font-medium">Critério do nome do arquivo</p>
              <Select
                value={criterio}
                onValueChange={(value) =>
                  setCriterio(value as ProdutoFotoCriterio)
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="codigo_erp">Código ERP</SelectItem>
                  <SelectItem value="codigo_fornecedor">
                    Código do fornecedor
                  </SelectItem>
                  <SelectItem value="manual">Associação manual</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <input
              ref={inputRef}
              type="file"
              multiple
              accept="image/png,image/jpeg"
              className="hidden"
              onChange={(event) => {
                const arquivos = Array.from(event.target.files ?? []);
                event.target.value = "";
                if (arquivos.length) importar.mutate(arquivos);
              }}
            />
            <Button
              disabled={importar.isPending}
              onClick={() => inputRef.current?.click()}
            >
              <Upload className="size-4" />
              {importar.isPending ? "Importando..." : "Selecionar fotos"}
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">
            Use o código como nome, por exemplo 11400443.jpg. Para fotos
            adicionais, use 11400443_2.jpg. Arquivos sem correspondência ficam
            na fila manual. Toda foto é padronizada no envio: quadrado de
            1200×1200, JPEG, com fundo branco.
          </p>
          {resultado.length ? (
            <div className="rounded-md border p-3 text-sm">
              {resultado.map((item) => (
                <p key={item.id}>
                  {item.nomeArquivo}:{" "}
                  {item.situacao === "vinculada"
                    ? `associada a ${item.produto?.codigoErp}`
                    : "aguardando vínculo manual"}
                </p>
              ))}
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card data-tour="fotos-resultados">
        <CardHeader>
          <CardTitle>
            Fotos aguardando associação ({pendentes.data?.length ?? 0})
          </CardTitle>
        </CardHeader>
        <CardContent>
          {pendentes.data?.length ? (
            <div className="space-y-3">
              {pendentes.data.map((foto) => (
                <div
                  key={foto.id}
                  className="flex flex-col gap-3 rounded-lg border p-3 sm:flex-row sm:items-center"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={assetUrl(foto.miniaturaUrl ?? foto.url) ?? ""}
                    alt={foto.nomeArquivo}
                    className="size-20 rounded-md border object-contain"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {foto.nomeArquivo}
                    </p>
                    <ProdutoCombobox
                      value={selecionados[foto.id]?.id ?? null}
                      onChange={(produto) =>
                        setSelecionados((atual) => ({
                          ...atual,
                          [foto.id]: produto,
                        }))
                      }
                    />
                  </div>
                  <Button
                    disabled={!selecionados[foto.id]}
                    onClick={() => vincular(foto.id)}
                  >
                    Associar
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    title="Remover"
                    onClick={() => remover(foto.id)}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex h-32 flex-col items-center justify-center gap-2 text-muted-foreground">
              <Images className="size-8" />
              <p className="text-sm">Nenhuma foto aguardando associação.</p>
            </div>
          )}
        </CardContent>
      </Card>

      <RecriarMiniaturas />
    </div>
  );
}

type ResultadoLoteMiniaturas = {
  total: number;
  processadas: number;
  geradas: number;
  falhas: number;
  proximoCursor: string | null;
};

/**
 * Recria as miniaturas (160 px) de todas as fotos da empresa. A API gera a
 * miniatura sozinha a cada foto recebida; isto serve às fotos de antes dela e
 * para refazer todas se o tamanho mudar. Vai em lotes — a API faz até 100
 * por chamada e devolve o cursor do próximo —, com o progresso na tela.
 */
function RecriarMiniaturas() {
  const queryClient = useQueryClient();
  const [progresso, setProgresso] = useState<{
    feitas: number;
    total: number;
    falhas: number;
  } | null>(null);
  const [rodando, setRodando] = useState(false);

  const recriar = async () => {
    if (
      !(await confirmar({ titulo: "Recriar as miniaturas de todas as fotos de produto? Pode levar alguns minutos com muitas fotos; não feche esta tela até terminar.", acao: "Recriar" }))
    )
      return;
    setRodando(true);
    let cursor: string | null = null;
    let feitas = 0;
    let falhas = 0;
    try {
      do {
        const r: ResultadoLoteMiniaturas = await apiFetch<ResultadoLoteMiniaturas>(
          "/produto-fotos/miniaturas/recriar",
          { method: "POST", query: cursor ? { cursor } : undefined },
        );
        feitas += r.processadas;
        falhas += r.falhas;
        setProgresso({ feitas, total: r.total, falhas });
        cursor = r.proximoCursor;
      } while (cursor);
      void queryClient.invalidateQueries({ queryKey: ["produtos"] });
      void queryClient.invalidateQueries({ queryKey: ["produto-fotos"] });
      if (falhas)
        toast.warning(
          `${feitas - falhas} miniatura(s) recriada(s); ${falhas} foto(s) sem arquivo no servidor ficaram sem miniatura.`,
        );
      else toast.success(`${feitas} miniatura(s) recriada(s)`);
    } catch (erro) {
      toast.error(
        erro instanceof ApiError ? erro.message : "Falha ao recriar as miniaturas",
      );
    } finally {
      setRodando(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Miniaturas</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          A listagem de produtos e o PDF do orçamento usam uma cópia pequena de
          cada foto, criada automaticamente quando a foto é enviada. Use este
          botão para criar as miniaturas das fotos enviadas antes disso, ou
          para refazer todas.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="outline" disabled={rodando} onClick={() => void recriar()}>
            <RefreshCw className={rodando ? "size-4 animate-spin" : "size-4"} />
            {rodando ? "Recriando..." : "Recriar miniaturas"}
          </Button>
          {progresso && (
            <span className="text-sm text-muted-foreground tabular-nums">
              {progresso.feitas} de {progresso.total} foto(s)
              {progresso.falhas ? ` · ${progresso.falhas} sem arquivo` : ""}
            </span>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

const LOTE_MAX_ARQUIVOS = 20;
const LOTE_MAX_BYTES = 40 * 1024 * 1024;

function dividirEmLotes(arquivos: File[]): File[][] {
  const lotes: File[][] = [];
  let atual: File[] = [];
  let bytes = 0;
  for (const arquivo of arquivos) {
    if (
      atual.length > 0 &&
      (atual.length >= LOTE_MAX_ARQUIVOS || bytes + arquivo.size > LOTE_MAX_BYTES)
    ) {
      lotes.push(atual);
      atual = [];
      bytes = 0;
    }
    atual.push(arquivo);
    bytes += arquivo.size;
  }
  if (atual.length > 0) lotes.push(atual);
  return lotes;
}
