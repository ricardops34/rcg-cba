"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, Download, Link2, Loader2, RotateCcw, Send, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { documentoRecebidoIgnorarSchema, type DocumentoRecebido } from "@plataforma/contracts";
import { ApiError, apiDownload, apiFetch } from "@/lib/api-client";
import { dataCivilBr } from "@/lib/data";
import { documentoFiscal, moeda, numero } from "@/lib/formato";
import { useAuthStore } from "@/stores/auth-store";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { confirmar } from "@/components/ui/confirmar";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FieldLabel } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { Sheet, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ResizableSheetContent } from "@/components/ui/resizable-sheet-content";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { AmarracaoDialog, type ItemDoXml } from "./amarracao-dialog";
import { CteNotas } from "./cte-notas";
import { EntregaCompraTrilha } from "./entrega-compra";
import { CteEntregaTrilha } from "./cte-entrega";
import { Info } from "./documento-info";
import { NfseServicoDetalhe, NfseTotais } from "./nfse-servico";
import { NotaNoErpDetalhe } from "./nota-no-erp";
import { DanfeVisualizacao, XmlVisualizacao } from "./documento-visualizacao";
import { FornecedorCadastroDialog } from "./fornecedor-cadastro-dialog";
import {
  GRUPO_DOCUMENTO_LABEL,
  GRUPO_DOCUMENTO_VARIANT,
  MODELO_DOCUMENTO_LABEL,
  ORIGEM_DOCUMENTO_LABEL,
  nomeImpresso,
  semImpressao,
} from "./documento-recebido-status";

const PAPEL: Record<string, string> = {
  remetente: "Remetente",
  expedidor: "Expedidor",
  recebedor: "Recebedor",
  destinatario: "Destinatário",
  tomador: "Tomador",
};

const documentoFormatado = (doc: string | null) => (doc ? documentoFiscal(doc) : null);

/** Janela do motivo para ignorar o documento — ou os marcados na lista (`quantidade`). */
export function IgnorarDialog({
  open,
  onOpenChange,
  onConfirmar,
  quantidade = 1,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirmar: (motivo: string) => Promise<void>;
  quantidade?: number;
}) {
  const [motivo, setMotivo] = useState("");
  const [salvando, setSalvando] = useState(false);
  const valido = documentoRecebidoIgnorarSchema.safeParse({ motivo }).success;

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (salvando) return;
        if (!v) setMotivo("");
        onOpenChange(v);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{quantidade > 1 ? `Ignorar os ${quantidade} documentos?` : "Ignorar o documento?"}</DialogTitle>
          <DialogDescription>
            Sai da lista de não lançados. Use para o que de fato não entra na empresa — remessa de terceiro, nota
            emitida por engano. Dá para desfazer depois.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <FieldLabel>Motivo</FieldLabel>
          <Textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} rows={3} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={salvando}>
            Cancelar
          </Button>
          <Button
            disabled={!valido || salvando}
            onClick={async () => {
              setSalvando(true);
              try {
                await onConfirmar(motivo.trim());
                setMotivo("");
              } finally {
                setSalvando(false);
              }
            }}
          >
            {salvando && <Loader2 className="size-4 animate-spin" />}
            Ignorar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Detalhe do documento recebido (Central de Notas), com itens, partes e cobrança. */
export function DocumentoRecebidoSheet({
  id,
  onOpenChange,
  onAlterado,
}: {
  id: string | null;
  onOpenChange: (open: boolean) => void;
  onAlterado: () => void;
}) {
  const queryClient = useQueryClient();
  const podeEditar = useAuthStore((s) => s.hasPermission("central-notas", "editar"));
  // Amarrar pela Central: quem pode enviar XML, ou quem cadastra amarração
  // (decisão do usuário, 12/12/2026 — a mesma regra do fornecedor).
  const podeAmarrar = useAuthStore(
    (s) => s.hasPermission("central-notas", "cadastrar") || s.hasPermission("amarracoes-produto", "cadastrar"),
  );
  // Cadastrar o fornecedor: quem pode enviar XML (decisão do usuário, 12/12/2026).
  const podeCadastrarFornecedor = useAuthStore((s) => s.hasPermission("central-notas", "cadastrar"));
  const [cadastrandoFornecedor, setCadastrandoFornecedor] = useState(false);
  const [amarrando, setAmarrando] = useState<ItemDoXml | null>(null);
  const [ignorando, setIgnorando] = useState(false);
  const [baixando, setBaixando] = useState(false);
  const [enviandoErp, setEnviandoErp] = useState(false);

  const { data: d, isLoading, isError } = useQuery({
    queryKey: ["central-notas", id],
    queryFn: () => apiFetch<DocumentoRecebido>(`/central-notas/${id}`),
    enabled: !!id,
  });

  const atualizar = async () => {
    await queryClient.invalidateQueries({ queryKey: ["central-notas", id] });
    onAlterado();
  };

  const ignorar = async (motivo: string) => {
    try {
      await apiFetch(`/central-notas/${id}/ignorar`, { method: "PATCH", body: { motivo } });
      toast.success("Documento ignorado");
      setIgnorando(false);
      await atualizar();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Não foi possível ignorar o documento");
    }
  };

  const reativar = async () => {
    if (
      !(await confirmar({
        titulo: "Voltar o documento para o acompanhamento?",
        descricao: "Ele sai dos ignorados e volta a contar como lançado ou não lançado.",
        acao: "Voltar",
      }))
    )
      return;
    try {
      await apiFetch(`/central-notas/${id}/reativar`, { method: "PATCH" });
      toast.success("Documento de volta ao acompanhamento");
      await atualizar();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Não foi possível desfazer");
    }
  };

  const reenviarCiencia = async () => {
    try {
      await apiFetch(`/central-notas/${id}/manifestar`, { method: "PATCH" });
      toast.success("Ciência da Operação de volta à fila; a próxima consulta à SEFAZ envia");
      await atualizar();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Não foi possível reenviar");
    }
  };

  const reenviarFornecedor = async () => {
    try {
      await apiFetch(`/central-notas/${id}/fornecedor/reenviar`, { method: "PATCH" });
      toast.success("Fornecedor de volta à fila do ERP");
      await atualizar();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Não foi possível reenviar");
    }
  };

  const enviarErp = async () => {
    if (
      d?.envioErp === "gravado" &&
      !(await confirmar({
        titulo: "Enviar de novo ao ERP?",
        descricao: "O ERP já gravou este documento. Se ele ainda estiver lá, nada é duplicado.",
        acao: "Enviar",
      }))
    )
      return;
    setEnviandoErp(true);
    try {
      await apiFetch(`/central-notas/${id}/enviar-erp`, { method: "POST" });
      toast.success("Documento na fila do ERP");
      await atualizar();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Não foi possível enviar ao ERP");
    } finally {
      setEnviandoErp(false);
    }
  };

  const baixarXml = async () => {
    if (!d) return;
    setBaixando(true);
    try {
      await apiDownload(`/central-notas/${d.id}/xml`, `${d.chave}.xml`);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Não foi possível baixar o XML");
    } finally {
      setBaixando(false);
    }
  };

  const ehCte = d?.modelo === "57" || d?.modelo === "67";
  const ehNfse = d?.modelo === "NFSE";
  const servico = d?.detalhe?.servico ?? null;
  const temImpressao = !!d?.temXml && !semImpressao(d.modelo);
  const participante = d?.fornecedor ?? d?.cliente ?? null;
  const itens = d?.detalhe?.itens ?? [];
  const semAmarracao = itens.filter((i) => !i.produto).length;

  return (
    <Sheet open={!!id} onOpenChange={onOpenChange}>
      <ResizableSheetContent defaultWidth={1000}>
        <SheetHeader>
          <SheetTitle className="flex flex-wrap items-center gap-2">
            {d ? (
              <>
                {MODELO_DOCUMENTO_LABEL[d.modelo]} {d.numero ?? "—"}
                {d.serie ? `/${d.serie}` : ""}
                {d.grupo === "nao_lancado" && d.notaEntrada ? (
                  <Badge variant="warning">Pré-nota</Badge>
                ) : (
                  <Badge variant={GRUPO_DOCUMENTO_VARIANT[d.grupo]}>{GRUPO_DOCUMENTO_LABEL[d.grupo]}</Badge>
                )}
                {d.grupo === "cancelado" && d.notaEntrada && (
                  <Badge variant="destructive">Lançado no ERP — estornar</Badge>
                )}
                {!d.temXml && <Badge variant="outline">Sem XML</Badge>}
              </>
            ) : (
              "Documento recebido"
            )}
          </SheetTitle>
        </SheetHeader>
        <div className="space-y-4 px-4 pb-4">
          {isLoading && <Skeleton className="h-64 w-full rounded-xl" />}
          {isError && <p className="text-sm text-muted-foreground">Documento não encontrado.</p>}
          {d && (
            <>
              <div className="flex flex-wrap justify-end gap-2">
                {d.temXml && (
                  <Button variant="outline" onClick={baixarXml} disabled={baixando}>
                    {baixando ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
                    Baixar XML
                  </Button>
                )}
                {podeCadastrarFornecedor &&
                  (d.modelo === "55" || (d.modelo === "57" && d.papelFrete !== "compra")) &&
                  d.grupo === "nao_lancado" &&
                  !d.notaEntrada &&
                  d.temXml &&
                  participante &&
                  d.envioErp !== "pendente" && (
                    <Button variant="outline" onClick={() => void enviarErp()} disabled={enviandoErp}>
                      {enviandoErp ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
                      {d.envioErp ? "Reenviar ao ERP" : "Enviar ao ERP"}
                    </Button>
                  )}
                {podeEditar && d.manifestacao === "erro" && !d.temXml && (
                  <Button variant="outline" onClick={reenviarCiencia}>
                    <RotateCcw className="size-4" />
                    Reenviar Ciência
                  </Button>
                )}
                {podeEditar && d.grupo === "ignorado" && (
                  <Button variant="outline" onClick={reativar}>
                    <RotateCcw className="size-4" />
                    Desfazer ignorar
                  </Button>
                )}
                {podeEditar && d.grupo === "nao_lancado" && !d.notaEntrada && (
                  <Button variant="outline" onClick={() => setIgnorando(true)}>
                    <Ban className="size-4" />
                    Ignorar
                  </Button>
                )}
              </div>

              {d.modelo === "55" && <EntregaCompraTrilha recurso="central-notas" id={d.id} />}
              {ehCte && <CteEntregaTrilha id={d.id} emissao={d.dtEmissao} />}

              <Card>
                <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-4">
                  <Info
                    label="Emitente"
                    value={
                      <>
                        {d.emitenteNome}
                        <span className="block font-mono text-xs text-muted-foreground">
                          {documentoFormatado(d.emitenteDocumento)} {d.emitenteUf ? `· ${d.emitenteUf}` : ""}
                        </span>
                      </>
                    }
                  />
                  <Info
                    label={d.cliente ? "Cliente (devolução)" : "Fornecedor"}
                    value={
                      participante ? (
                        <span className="flex flex-wrap items-center gap-2">
                          <span>
                            {participante.codigoErp ? `${participante.codigoErp} — ` : ""}
                            {participante.nome}
                          </span>
                          {participante.situacaoErp === "pendente" && (
                            <Badge variant="outline">Aguardando ERP</Badge>
                          )}
                          {participante.situacaoErp === "erro" && (
                            <>
                              <Badge variant="destructive" title={participante.erroErp ?? undefined}>
                                Recusado pelo ERP
                              </Badge>
                              {podeCadastrarFornecedor && (
                                <Button size="sm" variant="outline" onClick={() => void reenviarFornecedor()}>
                                  <RotateCcw className="mr-1 size-3.5" />
                                  Reenviar ao ERP
                                </Button>
                              )}
                            </>
                          )}
                          {participante.situacaoErp === "erro" && participante.erroErp && (
                            <span className="block w-full text-xs text-destructive">{participante.erroErp}</span>
                          )}
                        </span>
                      ) : (
                        <span className="flex flex-wrap items-center gap-2">
                          <Badge variant="outline">Sem cadastro com este CNPJ</Badge>
                          {podeCadastrarFornecedor && d.temXml && (
                            <Button size="sm" variant="outline" onClick={() => setCadastrandoFornecedor(true)}>
                              <UserPlus className="mr-1 size-3.5" />
                              Cadastrar fornecedor
                            </Button>
                          )}
                        </span>
                      )
                    }
                  />
                  <Info label="Emissão" value={dataCivilBr(d.dtEmissao)} />
                  <Info label="Vl. Total" value={moeda(d.valorTotal)} />
                  <Info label={ehCte || ehNfse ? "Tomador" : "Destinatário"} value={d.destinatarioNome} />
                  <Info label={ehNfse ? "Serviço" : "Natureza da operação"} value={d.naturezaOperacao} />
                  <Info
                    label="Nota de entrada no ERP"
                    value={
                      d.notaEntrada
                        ? `${d.notaEntrada.numero}${d.notaEntrada.serie ? `/${d.notaEntrada.serie}` : ""}${
                            d.notaEntrada.classificacao === "classificada"
                              ? " · classificada"
                              : d.notaEntrada.classificacao === "pre_nota"
                                ? " · pré-nota (sem TES)"
                                : ""
                          }`
                        : null
                    }
                  />
                  <Info label="Origem" value={ORIGEM_DOCUMENTO_LABEL[d.origem]} />
                  {ehCte && (
                    <Info
                      label="Frete"
                      value={
                        d.papelFrete === "compra"
                          ? "De compra (notas emitidas para a empresa)"
                          : d.papelFrete === "venda"
                            ? "De venda (notas emitidas pela empresa)"
                            : null
                      }
                    />
                  )}
                  {!ehNfse && (
                    <Info label="Protocolo" value={d.protocolo && <span className="font-mono text-xs">{d.protocolo}</span>} />
                  )}
                  <div className="sm:col-span-2">
                    <Info label="Chave de acesso" value={<span className="font-mono text-xs break-all">{d.chave}</span>} />
                  </div>
                  {!d.temXml && (
                    <div className="sm:col-span-4">
                      <Info label="XML" value={d.motivoSemXml ?? "Ainda não recebido"} />
                    </div>
                  )}
                  {d.manifestacao && (
                    <div className="sm:col-span-4">
                      <Info
                        label="Ciência da Operação"
                        value={
                          d.manifestacao === "pendente"
                            ? "A enviar na próxima consulta à SEFAZ"
                            : d.manifestacao === "enviada"
                              ? `Registrada na SEFAZ${d.manifestacaoEm ? ` em ${new Date(d.manifestacaoEm).toLocaleString("pt-BR")}` : ""}`
                              : `Recusada pela SEFAZ: ${d.manifestacaoErro ?? "sem motivo"}`
                        }
                      />
                    </div>
                  )}
                  {d.envioErp && (
                    <div className="sm:col-span-4">
                      <Info
                        label="Envio ao ERP"
                        value={
                          d.envioErp === "pendente" ? (
                            "Na fila, aguardando o ERP buscar"
                          ) : d.envioErp === "gravado" ? (
                            // Só o status: se já estava lá ou foi gravado agora, dá no mesmo (usuário, 15/12/2026).
                            `Enviado${d.envioErpEm ? ` em ${new Date(d.envioErpEm).toLocaleString("pt-BR")}` : ""}`
                          ) : (
                            <span className="text-destructive">
                              Recusado pelo ERP: {d.envioErpMensagem ?? "sem motivo"}
                            </span>
                          )
                        }
                      />
                    </div>
                  )}
                  {d.motivoIgnorado && (
                    <div className="sm:col-span-4">
                      <Info label="Motivo de ignorar" value={d.motivoIgnorado} />
                    </div>
                  )}
                </CardContent>
              </Card>

              <Tabs defaultValue={ehNfse ? "servico" : ehCte ? "partes" : "itens"}>
                <TabsList>
                  {ehNfse && <TabsTrigger value="servico">Serviço</TabsTrigger>}
                  {!ehCte && !ehNfse && <TabsTrigger value="itens">Itens ({itens.length})</TabsTrigger>}
                  {ehCte && <TabsTrigger value="partes">Notas e partes</TabsTrigger>}
                  <TabsTrigger value="totais">Totais e cobrança</TabsTrigger>
                  {d.detalhe?.notaErp && <TabsTrigger value="erp">No ERP</TabsTrigger>}
                  {temImpressao && (
                    <TabsTrigger value="danfe">{nomeImpresso(d.modelo)}</TabsTrigger>
                  )}
                  {d.temXml && <TabsTrigger value="xml">XML</TabsTrigger>}
                </TabsList>

                {ehNfse && (
                  <TabsContent value="servico">
                    {servico ? (
                      <NfseServicoDetalhe servico={servico} pedido={itens[0]?.pedidoNumero ?? null} />
                    ) : (
                      <p className="text-sm text-muted-foreground">Os dados do serviço vêm do XML, que ainda não chegou.</p>
                    )}
                  </TabsContent>
                )}

                {!ehCte && !ehNfse && (
                  <TabsContent value="itens" className="space-y-2">
                    {semAmarracao > 0 && (
                      <p className="text-xs text-muted-foreground">
                        {semAmarracao} item(ns) sem amarração com o nosso produto
                        {participante
                          ? podeAmarrar
                            ? " — use Amarrar na linha do item."
                            : "."
                          : " — cadastre o emitente primeiro."}
                      </p>
                    )}
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Item</TableHead>
                          <TableHead>Cód. Fornecedor</TableHead>
                          <TableHead>Descrição no XML</TableHead>
                          <TableHead>Nosso produto</TableHead>
                          <TableHead>CFOP</TableHead>
                          <TableHead>Un.</TableHead>
                          <TableHead className="text-right">Qtd.</TableHead>
                          <TableHead className="text-right">Vl. Unit.</TableHead>
                          <TableHead className="text-right">Vl. Total</TableHead>
                          <TableHead>Pedido</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {itens.map((i) => (
                          <TableRow key={i.id}>
                            <TableCell className="font-mono text-xs">{i.numeroItem}</TableCell>
                            <TableCell className="font-mono text-xs">{i.codigo ?? "—"}</TableCell>
                            <TableCell>
                              {i.descricao ?? "—"}
                              {i.ean && <span className="block font-mono text-xs text-muted-foreground">EAN {i.ean}</span>}
                            </TableCell>
                            <TableCell>
                              {i.produto ? (
                                <>
                                  <span className="font-mono text-xs">{i.produto.codigoErp ?? ""}</span>{" "}
                                  {i.produto.descricao}
                                </>
                              ) : participante && podeAmarrar && i.codigo ? (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() =>
                                    setAmarrando({
                                      tipo: d.cliente ? "cliente" : "fornecedor",
                                      parceiro: {
                                        id: participante.id,
                                        codigoErp: participante.codigoErp,
                                        razaoSocial: participante.nome,
                                      },
                                      codigo: i.codigo!,
                                      descricao: i.descricao,
                                      unidadeXml: i.unidade,
                                    })
                                  }
                                >
                                  <Link2 className="size-4" /> Amarrar
                                </Button>
                              ) : (
                                <Badge variant="outline">Sem amarração</Badge>
                              )}
                            </TableCell>
                            <TableCell className="font-mono text-xs">{i.cfop ?? "—"}</TableCell>
                            <TableCell>{i.unidade ?? "—"}</TableCell>
                            <TableCell className="text-right tabular-nums">{numero(i.quantidade)}</TableCell>
                            <TableCell className="text-right tabular-nums">{moeda(i.valorUnitario)}</TableCell>
                            <TableCell className="text-right tabular-nums">{moeda(i.valorTotal)}</TableCell>
                            <TableCell className="font-mono text-xs">
                              {i.pedidoNumero ? `${i.pedidoNumero}${i.pedidoItem ? `/${i.pedidoItem}` : ""}` : "—"}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </TabsContent>
                )}

                {ehCte && (
                  <TabsContent value="partes" className="space-y-4">
                    <CteNotas notas={d.detalhe?.notasTransportadas ?? []} valorFrete={d.valorTotal} />
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Papel</TableHead>
                          <TableHead>CNPJ/CPF</TableHead>
                          <TableHead>Nome</TableHead>
                          <TableHead>Município</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {(d.detalhe?.partes ?? []).map((p, i) => (
                          <TableRow key={`${p.papel}-${i}`}>
                            <TableCell>{PAPEL[p.papel] ?? p.papel}</TableCell>
                            <TableCell className="font-mono text-xs">{documentoFormatado(p.documento) ?? "—"}</TableCell>
                            <TableCell>{p.nome ?? "—"}</TableCell>
                            <TableCell>{p.municipio ? `${p.municipio}${p.uf ? `/${p.uf}` : ""}` : "—"}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </TabsContent>
                )}

                <TabsContent value="totais" className="space-y-4">
                  {servico ? (
                    <NfseTotais servico={servico} d={d} />
                  ) : (
                  <Card>
                    <CardContent className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                      {!ehCte && <Info label="Produtos" value={moeda(d.detalhe?.valorProdutos ?? 0)} />}
                      {!ehCte && <Info label="Desconto" value={moeda(d.detalhe?.valorDesconto ?? 0)} />}
                      <Info label={ehCte ? "Prestação" : "Frete"} value={moeda(d.detalhe?.valorFrete ?? 0)} />
                      <Info label="ICMS" value={moeda(d.detalhe?.valorIcms ?? 0)} />
                      {!ehCte && <Info label="ICMS-ST" value={moeda(d.detalhe?.valorIcmsSt ?? 0)} />}
                      {!ehCte && <Info label="IPI" value={moeda(d.detalhe?.valorIpi ?? 0)} />}
                      <Info label="Vl. Total" value={moeda(d.valorTotal)} />
                    </CardContent>
                  </Card>
                  )}
                  {d.detalhe?.faturaFrete && (
                    <div className="space-y-2">
                      <p className="text-sm font-semibold">Fatura da transportadora</p>
                      <Card>
                        <CardContent className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                          <Info label="Número" value={d.detalhe.faturaFrete.numero} />
                          <Info label="Emissão" value={dataCivilBr(d.detalhe.faturaFrete.emissao)} />
                          <Info label="Vencimento" value={dataCivilBr(d.detalhe.faturaFrete.vencimento)} />
                          <Info label="Vl. da fatura" value={moeda(d.detalhe.faturaFrete.valorFatura)} />
                          <Info label="Cobrado por este CT-e" value={moeda(d.detalhe.faturaFrete.valorCobrado)} />
                          <Info
                            label="Diferença para o CT-e"
                            value={moeda(d.detalhe.faturaFrete.valorCobrado - d.valorTotal)}
                          />
                        </CardContent>
                      </Card>
                      {d.detalhe.faturaFrete.link && (
                        <Button asChild variant="link" className="h-auto p-0">
                          <a href={d.detalhe.faturaFrete.link} target="_blank" rel="noopener noreferrer">
                            Abrir a fatura
                          </a>
                        </Button>
                      )}
                    </div>
                  )}
                  {(d.detalhe?.duplicatas ?? []).length > 0 && (
                    <div className="space-y-2">
                      <p className="text-sm font-semibold">Duplicatas</p>
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Número</TableHead>
                            <TableHead>Vencimento</TableHead>
                            <TableHead className="text-right">Valor</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {d.detalhe?.duplicatas.map((dup, i) => (
                            <TableRow key={`${dup.numero}-${i}`}>
                              <TableCell className="font-mono text-xs">{dup.numero ?? "—"}</TableCell>
                              <TableCell className="tabular-nums">{dataCivilBr(dup.vencimento)}</TableCell>
                              <TableCell className="text-right tabular-nums">{moeda(dup.valor)}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  )}
                  {d.detalhe?.informacoesComplementares && (
                    <Info label="Informações complementares" value={d.detalhe.informacoesComplementares} />
                  )}
                </TabsContent>

                {d.detalhe?.notaErp && (
                  <TabsContent value="erp">
                    <NotaNoErpDetalhe nota={d.detalhe.notaErp} />
                  </TabsContent>
                )}

                {/* O documento e o XML para ver na tela, em qualquer situação —
                    não lançado, lançado ou classificado (pedido do usuário, 12/12/2026). */}
                {temImpressao && (
                  <TabsContent value="danfe">
                    <DanfeVisualizacao documentoId={d.id} nomePadrao={`${nomeImpresso(d.modelo).toLowerCase()}-${d.numero ?? d.chave}.pdf`} />
                  </TabsContent>
                )}
                {d.temXml && (
                  <TabsContent value="xml">
                    <XmlVisualizacao documentoId={d.id} nomePadrao={`${d.chave}.xml`} />
                  </TabsContent>
                )}
              </Tabs>
            </>
          )}
        </div>
      </ResizableSheetContent>
      {id && (
        <FornecedorCadastroDialog
          documentoId={id}
          aberta={cadastrandoFornecedor}
          onOpenChange={setCadastrandoFornecedor}
          onCadastrado={() => {
            setCadastrandoFornecedor(false);
            void atualizar();
          }}
        />
      )}
      <IgnorarDialog open={ignorando} onOpenChange={setIgnorando} onConfirmar={ignorar} />
      <AmarracaoDialog
        aberta={!!amarrando}
        onOpenChange={(a) => !a && setAmarrando(null)}
        amarracao={null}
        tipoInicial={amarrando?.tipo ?? "fornecedor"}
        doItem={amarrando}
        onSalva={() => void atualizar()}
      />
    </Sheet>
  );
}
