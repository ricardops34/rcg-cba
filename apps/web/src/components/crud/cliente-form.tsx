"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { resolverZod } from "@/lib/resolver-zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  campoClienteTravado,
  contatoVazioNoCadastro,
  clienteCreateSchema,
  clienteUpdateSchema,
  type Cliente,
  type ClienteCamposConfig,
  type ClienteCreate,
  type ClienteUpdate,
  type ClienteUpdateResultado,
  type CondicaoPagamento,
  type ConsultaCepResultado,
  type ConsultaCnpjResultado,
  type Lead,
  type TabelaPreco,
} from "@plataforma/contracts";
import { useResourceMutations } from "@/hooks/use-resource";
import { ConcorrenciaCampos } from "@/components/comercial/concorrencia-campos";
import { apiFetch, ApiError } from "@/lib/api-client";
import {
  dataCivilBr,
  dataCivilParaInput as dateToInput,
  inputParaDataCivil as inputToDate,
} from "@/lib/data";
import { useVendedoresEscopo } from "@/hooks/use-vendedores-escopo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Sheet, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ResizableSheetContent } from "@/components/ui/resizable-sheet-content";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ClienteCnaeSection } from "@/components/crud/cliente-cnae-section";
import { ClienteHistoricoSection } from "@/components/crud/cliente-historico-section";
import { ClienteAlteracoesPendentes } from "@/components/crud/cliente-alteracoes-pendentes";
import { useAuthStore } from "@/stores/auth-store";
import { ArrowLeft, Search } from "lucide-react";
import { ResultadoReceitaDialog, type ResultadoReceita } from "@/components/crud/cliente-receita-dialog";
import { MapaLocal } from "@/components/mapa/mapa-local";
import { AvisoFornecedor } from "@/components/crud/cliente-aviso-fornecedor";

const LIST_ROUTE = "/cadastros/clientes";

const UFS = [
  "AC", "AL", "AM", "AP", "BA", "CE", "DF", "ES", "GO", "MA", "MG", "MS", "MT",
  "PA", "PB", "PE", "PI", "PR", "RJ", "RN", "RO", "RR", "RS", "SC", "SE", "SP", "TO",
];

const dateToLabel = dataCivilBr;
const emptyToNull = (v: unknown) => (v === "" || v === null || v === undefined ? null : Number(v));
const nanToNull = (v: number | null | undefined) => (v == null || Number.isNaN(v) ? null : v);

// Boolean nullable (carteira, contribuinteIcms) via Select de 3 estados —
// checkbox converteria null pra false silenciosamente ao salvar.
const boolToSelect = (v: boolean | null | undefined) => (v == null ? "nao-informado" : v ? "sim" : "nao");
const selectToBool = (v: string) => (v === "nao-informado" ? null : v === "sim");

/**
 * Corpo do formulário de cliente (cartão + campos), em abas — o mesmo na
 * página cheia (`ClienteForm`, editar e visualizar) e na cortina lateral
 * (`ClienteSheet`).
 */
const POSICOES_CONTATO = [1, 2, 3, 4] as const;
const TIPOS_CONTATO = [
  { valor: "cliente", rotulo: "Cliente" },
  { valor: "comprador", rotulo: "Comprador" },
  { valor: "financeiro", rotulo: "Financeiro" },
  { valor: "geral", rotulo: "Geral" },
] as const;

/** Contatos do ERP (A1_CT*01 a 04) como valores do formulário. */
function contatosDoCliente(c?: Partial<Record<string, unknown>>): Partial<ClienteCreate> {
  const out: Record<string, unknown> = {};
  for (const p of POSICOES_CONTATO) {
    out[`contato${p}Tipo`] = c?.[`contato${p}Tipo`] ?? null;
    out[`contato${p}Nome`] = c?.[`contato${p}Nome`] ?? "";
    out[`contato${p}Telefone`] = c?.[`contato${p}Telefone`] ?? "";
    out[`contato${p}Whatsapp`] = c?.[`contato${p}Whatsapp`] ?? false;
    out[`contato${p}Email`] = c?.[`contato${p}Email`] ?? "";
  }
  return out as Partial<ClienteCreate>;
}

export function ClienteFormContent({
  cliente,
  readOnly = false,
  leadIdPadrao,
  onClose,
}: {
  cliente?: Cliente;
  readOnly?: boolean;
  /** "Transformar em cliente" (`?lead=`): preenche com o lead e o converte ao salvar. */
  leadIdPadrao?: string | null;
  /** Chamado ao cancelar ou depois de salvar com sucesso. */
  onClose: () => void;
}) {
  const { create, update } = useResourceMutations<ClienteCreate, ClienteUpdate>("clientes");
  const queryClient = useQueryClient();

  // Opções de vendedor já restritas ao escopo hierárquico do usuário logado.
  const vendedoresEscopoQuery = useVendedoresEscopo();
  const opcoesVendedor = vendedoresEscopoQuery.data?.data ?? [];
  const restrito = vendedoresEscopoQuery.data?.restrito ?? false;

  const tabelasPrecoQuery = useQuery({
    queryKey: ["tabelas-preco", "select"],
    queryFn: () =>
      apiFetch<{ data: TabelaPreco[] }>("/tabelas-preco", { query: { pageSize: 100, ativo: true } }),
  });

  const condicoesPagamentoQuery = useQuery({
    queryKey: ["condicoes-pagamento", "select"],
    queryFn: () =>
      apiFetch<{ data: CondicaoPagamento[] }>("/condicoes-pagamento", {
        query: { pageSize: 100, ativo: true },
      }),
  });

  /**
   * Opções do Select somadas ao vínculo atual do cliente. As duas listas
   * trazem só registros ativos e exigem permissão de cadastro (o vendedor não
   * tem) — sem o vínculo que vem no detalhe do cliente, o campo apareceria em
   * branco mesmo preenchido, que é o caso da maioria das tabelas de preço
   * herdadas do legado, hoje inativas.
   */
  const comVinculoAtual = (
    lista: { id: string; descricao: string }[],
    vinculo: { id: string; descricao: string } | null | undefined,
  ) =>
    vinculo && !lista.some((item) => item.id === vinculo.id) ? [vinculo, ...lista] : lista;

  const opcoesTabelaPreco = comVinculoAtual(
    tabelasPrecoQuery.data?.data ?? [],
    cliente?.tabelaPreco,
  );
  const opcoesCondicaoPagamento = comVinculoAtual(
    condicoesPagamentoQuery.data?.data ?? [],
    cliente?.condicaoPagamento,
  );

  // Quais campos a opção "Alterar Cliente" permite editar (Admin > Campos do
  // Cliente) — campo sem configuração prévia é considerado editável.
  const camposConfigQuery = useQuery({
    queryKey: ["clientes-config"],
    queryFn: () => apiFetch<ClienteCamposConfig>("/clientes-config/campos"),
  });
  // "Permitir se vazio" olha o que o cadastro tem ao abrir (`cliente`), não o
  // que se digita: senão o campo travaria no primeiro caractere.
  // Contato vazio no cadastro se preenche mesmo com o campo bloqueado, e sem
  // aprovação (decisão do usuário, 2026-12-09).
  const desabilitado = (campo: string) =>
    readOnly ||
    (!contatoVazioNoCadastro(cliente as Record<string, unknown> | undefined, campo) &&
      campoClienteTravado(
        camposConfigQuery.data,
        campo,
        (cliente as Record<string, unknown> | undefined)?.[campo],
      ));

  const schema = cliente ? clienteUpdateSchema : clienteCreateSchema;
  const empty: ClienteCreate = {
    codigoErp: "",
    tipoPessoa: "juridica",
    razaoSocial: "",
    nomeFantasia: "",
    cnpjCpf: "",
    inscricaoEstadual: "",
    inscricaoMunicipal: "",
    contribuinteIcms: null,
    rg: "",
    dataNascimento: null,
    contato: "",
    email: "",
    telefone: "",
    celular: "",
    endereco: "",
    complemento: "",
    bairro: "",
    municipio: "",
    uf: "",
    cep: "",
    latitude: null,
    longitude: null,
    vendedorId: null,
    tabelaPrecoId: null,
    condicaoPagamentoId: null,
    ativo: true,
    carteira: null,
    site: "",
    limiteCredito: null,
    vencimentoLimite: null,
    observacao: "",
    dataBloqueio: null,
    observacaoBloqueio: "",
    dataReativacao: null,
    observacaoReativacao: "",
    atendidoConcorrente: false,
    concorrenteId: null,
    ...contatosDoCliente(),
  };
  const form = useForm<ClienteCreate>({
    resolver: resolverZod(schema as typeof clienteCreateSchema),
    defaultValues: cliente
      ? {
          codigoErp: cliente.codigoErp ?? "",
          tipoPessoa: cliente.tipoPessoa,
          razaoSocial: cliente.razaoSocial,
          nomeFantasia: cliente.nomeFantasia ?? "",
          cnpjCpf: cliente.cnpjCpf ?? "",
          inscricaoEstadual: cliente.inscricaoEstadual ?? "",
          inscricaoMunicipal: cliente.inscricaoMunicipal ?? "",
          contribuinteIcms: cliente.contribuinteIcms ?? null,
          rg: cliente.rg ?? "",
          dataNascimento: cliente.dataNascimento ?? null,
          contato: cliente.contato ?? "",
          email: cliente.email ?? "",
          telefone: cliente.telefone ?? "",
          celular: cliente.celular ?? "",
          endereco: cliente.endereco ?? "",
          complemento: cliente.complemento ?? "",
          bairro: cliente.bairro ?? "",
          municipio: cliente.municipio ?? "",
          uf: cliente.uf ?? "",
          cep: cliente.cep ?? "",
          latitude: cliente.latitude ?? null,
          longitude: cliente.longitude ?? null,
          vendedorId: cliente.vendedorId ?? null,
          tabelaPrecoId: cliente.tabelaPrecoId ?? null,
          condicaoPagamentoId: cliente.condicaoPagamentoId ?? null,
          ativo: cliente.ativo,
          carteira: cliente.carteira ?? null,
          site: cliente.site ?? "",
          limiteCredito: cliente.limiteCredito ?? null,
          vencimentoLimite: cliente.vencimentoLimite ?? null,
          observacao: cliente.observacao ?? "",
          dataBloqueio: cliente.dataBloqueio ?? null,
          observacaoBloqueio: cliente.observacaoBloqueio ?? "",
          dataReativacao: cliente.dataReativacao ?? null,
          observacaoReativacao: cliente.observacaoReativacao ?? "",
          atendidoConcorrente: cliente.atendidoConcorrente ?? false,
          concorrenteId: cliente.concorrenteId ?? null,
          ...contatosDoCliente(cliente),
        }
      : empty,
  });

  // "Transformar em cliente": preenche com o lead (dados da Receita quando
  // ele veio dela). Só na primeira carga; o usuário completa o resto.
  const leadQuery = useQuery({
    queryKey: ["leads", leadIdPadrao],
    queryFn: () => apiFetch<Lead>(`/leads/${leadIdPadrao}`),
    enabled: !cliente && !!leadIdPadrao,
  });
  const [leadAplicado, setLeadAplicado] = useState(false);
  useEffect(() => {
    const lead = leadQuery.data;
    if (cliente || leadAplicado || !lead) return;
    setLeadAplicado(true);
    const preencher = (campo: keyof ClienteCreate, valor: string | null | undefined) => {
      if (valor) form.setValue(campo, valor as never, { shouldDirty: true });
    };
    const documento = (lead.cnpj ?? lead.documento ?? "").replace(/\D/g, "");
    if (documento.length === 11) form.setValue("tipoPessoa", "fisica");
    preencher("razaoSocial", lead.razaoSocial || lead.empresaInformada || lead.nome);
    preencher("nomeFantasia", lead.nomeFantasia || lead.empresaInformada);
    preencher("cnpjCpf", documento || null);
    preencher("email", lead.email);
    preencher("telefone", lead.telefone);
    preencher("endereco", lead.endereco);
    preencher("bairro", lead.bairro);
    preencher("municipio", lead.municipio);
    preencher("uf", lead.uf);
    preencher("cep", lead.cep);
    preencher("vendedorId", lead.vendedorId);
    if (lead.nome && lead.nome !== lead.razaoSocial) preencher("contato", lead.nome);
    if (lead.latitude != null && lead.longitude != null && !lead.coordenadaAproximada) {
      form.setValue("latitude", lead.latitude);
      form.setValue("longitude", lead.longitude);
    }
    toast.info(
      "Dados do lead preenchidos. Use “Consultar CNPJ” para trazer os CNAEs e complete o que o ERP exige.",
    );
  }, [cliente, leadAplicado, leadQuery.data, form]);

  const tipoPessoa = form.watch("tipoPessoa");

  // Ao criar (não editar), pré-seleciona o próprio vendedor do usuário
  // logado, se houver vínculo — só na primeira carga. Não se aplica a
  // usuário restrito (a carteira já é dele por definição, o Select some).
  const [vendedorPadraoAplicado, setVendedorPadraoAplicado] = useState(false);
  const meuVendedorId = vendedoresEscopoQuery.data?.meuVendedorId;
  useEffect(() => {
    if (!cliente && !restrito && !vendedorPadraoAplicado && meuVendedorId) {
      form.setValue("vendedorId", meuVendedorId);
      setVendedorPadraoAplicado(true);
    }
  }, [cliente, restrito, vendedorPadraoAplicado, meuVendedorId, form]);


  /**
   * Preenche o formulário com o que a Receita Federal tem sobre o CNPJ. Só
   * escreve em campo vazio ou que o usuário ainda não editou? Não: sobrescreve
   * mesmo — a fonte oficial é mais confiável que o cadastro herdado, e o
   * usuário revisa antes de salvar. Campo travado em Cadastros > Campos do Cliente
   * é respeitado.
   */
  const [consultandoCnpj, setConsultandoCnpj] = useState(false);
  const podeEditarCliente = useAuthStore((s) => s.hasPermission("clientes", "editar"));
  const queryClientMapa = useQueryClient();
  // CNAEs consultados antes de o cliente existir: ficam retidos aqui e são
  // vinculados assim que o cadastro é criado (ver onSubmit). Sem isso o usuário
  // teria de salvar e consultar o CNPJ de novo só para trazer o ramo.
  const [cnaesRetidos, setCnaesRetidos] = useState<ConsultaCnpjResultado["cnaes"]>([]);
  const [resultadoReceita, setResultadoReceita] = useState<ResultadoReceita | null>(null);
  const consultarCnpj = async () => {
    const cnpj = (form.getValues("cnpjCpf") ?? "").replace(/\D/g, "");
    if (cnpj.length !== 14) {
      toast.error("Informe um CNPJ com 14 dígitos para consultar");
      return;
    }
    setConsultandoCnpj(true);
    try {
      // Cliente já cadastrado: a API compara com a Receita, preenche na hora
      // o que está vazio (inclusive o CNAE) e abre uma solicitação com o que
      // diverge, para quem aprova escolher campo a campo (Alterações de clientes).
      if (cliente) {
        setResultadoReceita(
          await apiFetch<ResultadoReceita>(`/clientes/${cliente.id}/atualizar-receita`, { method: "POST" }),
        );
        return;
      }
      const dados = await apiFetch<ConsultaCnpjResultado>(`/clientes/consulta-cnpj/${cnpj}`);
      const preencher = (campo: keyof ClienteCreate, valor: string | null) => {
        if (valor == null || desabilitado(campo as string)) return;
        form.setValue(campo, valor as never, { shouldDirty: true });
      };
      preencher("razaoSocial", dados.razaoSocial);
      preencher("nomeFantasia", dados.nomeFantasia);
      preencher("endereco", dados.endereco);
      preencher("complemento", dados.complemento);
      preencher("bairro", dados.bairro);
      preencher("municipio", dados.municipio);
      preencher("uf", dados.uf);
      preencher("cep", dados.cep);
      preencher("telefone", dados.telefone);
      preencher("email", dados.email);

      // Cadastro novo: retém para vincular logo após a criação.
      setCnaesRetidos(dados.cnaes.filter((c) => c.cnaeId));
      toast.success(
        dados.cnaes.length > 0 && !cliente
          ? `Dados preenchidos. ${dados.cnaes.length} CNAE(s) serão vinculados ao salvar.`
          : "Dados da Receita preenchidos. Revise antes de salvar.",
      );
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Erro ao consultar o CNPJ");
    } finally {
      setConsultandoCnpj(false);
    }
  };

  /** Autopreenche endereço ao sair do campo CEP (cache local, ViaCEP no miss). */
  const consultarCep = async () => {
    const cep = (form.getValues("cep") ?? "").replace(/\D/g, "");
    if (cep.length !== 8) return;
    // Endereço já preenchido não é sobrescrito: quem digitou o número e o
    // complemento perderia o trabalho a cada saída do campo.
    if (form.getValues("endereco")) return;
    try {
      const dados = await apiFetch<ConsultaCepResultado>(`/ceps/consulta/${cep}`);
      const preencher = (campo: keyof ClienteCreate, valor: string | null) => {
        if (valor == null || desabilitado(campo as string)) return;
        form.setValue(campo, valor as never, { shouldDirty: true });
      };
      preencher("endereco", dados.endereco);
      preencher("bairro", dados.bairro);
      preencher("municipio", dados.municipio);
      preencher("uf", dados.uf);
    } catch {
      // CEP não encontrado ou fonte fora do ar não é erro do formulário — o
      // usuário digita o endereço à mão.
    }
  };

  const onSubmit = async (values: ClienteCreate) => {
    const payload: ClienteCreate = {
      ...values,
      latitude: nanToNull(values.latitude),
      longitude: nanToNull(values.longitude),
      limiteCredito: nanToNull(values.limiteCredito),
    };
    try {
      if (cliente) {
        // Editar cliente passa pela fila de aprovação: quem não tem
        // `clientes.aprovar` sai daqui com a solicitação registrada, e o
        // cadastro segue como estava até alguém liberar.
        const resultado = (await update.mutateAsync({
          id: cliente.id,
          input: payload,
        })) as unknown as ClienteUpdateResultado;
        if (resultado?.aplicado === false) {
          toast.success(
            resultado.preenchidosDireto?.length
              ? "Contatos e concorrência gravados. O restante foi enviado para aprovação."
              : "Alteração enviada para aprovação — o cadastro só muda depois de liberada.",
          );
          if (resultado.preenchidosDireto?.length) {
            void queryClient.invalidateQueries({ queryKey: ["clientes"] });
            void queryClient.invalidateQueries({ queryKey: ["posicao-cliente"] });
          }
        } else {
          toast.success("Cliente atualizado");
        }
      } else {
        // Vindo de um lead ("Transformar em cliente"): o cadastro leva o lead,
        // que é convertido, e os orçamentos avulsos dele passam ao cliente.
        const criado = leadIdPadrao
          ? await apiFetch<{ id: string }>("/clientes", {
              method: "POST",
              body: payload,
              query: { lead: leadIdPadrao },
            })
          : ((await create.mutateAsync(payload)) as { id: string });
        if (leadIdPadrao) {
          void queryClient.invalidateQueries({ queryKey: ["clientes"] });
          void queryClient.invalidateQueries({ queryKey: ["leads"] });
          void queryClient.invalidateQueries({ queryKey: ["mapa-leads"] });
          void queryClient.invalidateQueries({ queryKey: ["orcamentos"] });
        }
        // Vincula os CNAEs trazidos da Receita antes de salvar — agora que há
        // um cliente a que pendurá-los. Falha aqui não invalida o cadastro, que
        // já está gravado.
        let vinculados = 0;
        for (const c of cnaesRetidos) {
          try {
            await apiFetch(`/clientes/${criado.id}/cnaes`, {
              method: "POST",
              body: { cnaeId: c.cnaeId, principal: c.principal },
            });
            vinculados += 1;
          } catch {
            // Segue: o CNAE pode ser vinculado depois pela aba do cadastro.
          }
        }
        setCnaesRetidos([]);
        toast.success(
          vinculados
            ? `Cliente cadastrado com ${vinculados} CNAE(s).`
            : "Cliente cadastrado",
        );
      }
      onClose();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Erro ao salvar cliente");
    }
  };

  const camposIdentificacao = (
    <FieldGroup>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Field>
          <FieldLabel htmlFor="tipoPessoa">Tipo de pessoa</FieldLabel>
          <Select
            value={tipoPessoa}
            onValueChange={(v) => form.setValue("tipoPessoa", v as "fisica" | "juridica")}
            disabled={desabilitado("tipoPessoa")}
          >
            <SelectTrigger id="tipoPessoa" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="juridica">Jurídica</SelectItem>
              <SelectItem value="fisica">Física</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <FieldLabel htmlFor="codigoErp">Código ERP</FieldLabel>
          <Input id="codigoErp" {...form.register("codigoErp")} disabled={desabilitado("codigoErp")} />
        </Field>
        <Field data-invalid={!!form.formState.errors.cnpjCpf}>
          <FieldLabel htmlFor="cnpjCpf">{tipoPessoa === "fisica" ? "CPF" : "CNPJ"}</FieldLabel>
          <div className="flex gap-2">
            <Input id="cnpjCpf" {...form.register("cnpjCpf")} disabled={desabilitado("cnpjCpf")} />
            {/* Só para jurídica: a consulta é de CNPJ na base da Receita. */}
            {tipoPessoa === "juridica" && (!readOnly || !!cliente) && (
              <Button
                type="button"
                variant="outline"
                size="icon"
                title={cliente ? "Consultar CNPJ na Receita e enviar para aprovação" : "Consultar CNPJ na Receita Federal"}
                onClick={consultarCnpj}
                disabled={consultandoCnpj}
              >
                <Search className="size-4" />
              </Button>
            )}
          </div>
          <FieldError errors={[form.formState.errors.cnpjCpf]} />
        </Field>
      </div>

      <AvisoFornecedor documento={form.watch("cnpjCpf") ?? ""} />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field data-invalid={!!form.formState.errors.razaoSocial}>
          <FieldLabel htmlFor="razaoSocial">
            {tipoPessoa === "fisica" ? "Nome" : "Razão social"}
          </FieldLabel>
          <Input
            id="razaoSocial"
            {...form.register("razaoSocial")}
            disabled={desabilitado("razaoSocial")}
          />
          <FieldError errors={[form.formState.errors.razaoSocial]} />
        </Field>
        <Field>
          <FieldLabel htmlFor="nomeFantasia">Nome fantasia</FieldLabel>
          <Input
            id="nomeFantasia"
            {...form.register("nomeFantasia")}
            disabled={desabilitado("nomeFantasia")}
          />
        </Field>
      </div>

      {tipoPessoa === "juridica" ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field>
            <FieldLabel htmlFor="inscricaoEstadual">Inscrição estadual</FieldLabel>
            <Input
              id="inscricaoEstadual"
              {...form.register("inscricaoEstadual")}
              disabled={desabilitado("inscricaoEstadual")}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="inscricaoMunicipal">Inscrição municipal</FieldLabel>
            <Input
              id="inscricaoMunicipal"
              {...form.register("inscricaoMunicipal")}
              disabled={desabilitado("inscricaoMunicipal")}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="contribuinteIcms">Contribuinte ICMS</FieldLabel>
            <Select
              value={boolToSelect(form.watch("contribuinteIcms"))}
              onValueChange={(v) => form.setValue("contribuinteIcms", selectToBool(v))}
              disabled={desabilitado("contribuinteIcms")}
            >
              <SelectTrigger id="contribuinteIcms" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="nao-informado">Não informado</SelectItem>
                <SelectItem value="sim">Sim</SelectItem>
                <SelectItem value="nao">Não</SelectItem>
              </SelectContent>
            </Select>
          </Field>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="rg">RG</FieldLabel>
            <Input id="rg" {...form.register("rg")} disabled={desabilitado("rg")} />
          </Field>
          <Field data-invalid={!!form.formState.errors.dataNascimento}>
            <FieldLabel htmlFor="dataNascimento">Data de nascimento</FieldLabel>
            <Input
              id="dataNascimento"
              type="date"
              defaultValue={dateToInput(form.getValues("dataNascimento"))}
              onChange={(e) => form.setValue("dataNascimento", inputToDate(e.target.value))}
              disabled={desabilitado("dataNascimento")}
            />
          </Field>
        </div>
      )}
    </FieldGroup>
  );

  const camposContato = (
    <FieldGroup>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="contato">Pessoa de contato</FieldLabel>
          <Input id="contato" {...form.register("contato")} disabled={desabilitado("contato")} />
        </Field>
        <Field data-invalid={!!form.formState.errors.email}>
          <FieldLabel htmlFor="email">E-mail</FieldLabel>
          <Input id="email" {...form.register("email")} disabled={desabilitado("email")} />
          <FieldError errors={[form.formState.errors.email]} />
        </Field>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Field>
          <FieldLabel htmlFor="telefone">Telefone</FieldLabel>
          <Input id="telefone" {...form.register("telefone")} disabled={desabilitado("telefone")} />
        </Field>
        <Field>
          <FieldLabel htmlFor="celular">Celular</FieldLabel>
          <Input id="celular" {...form.register("celular")} disabled={desabilitado("celular")} />
        </Field>
        <Field>
          <FieldLabel htmlFor="site">Site</FieldLabel>
          <Input id="site" {...form.register("site")} disabled={desabilitado("site")} />
        </Field>
      </div>
    </FieldGroup>
  );

  const camposEndereco = (
    <FieldGroup>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Field className="sm:col-span-2">
          <FieldLabel htmlFor="endereco">Endereço</FieldLabel>
          <Input id="endereco" {...form.register("endereco")} disabled={desabilitado("endereco")} />
        </Field>
        <Field>
          <FieldLabel htmlFor="complemento">Complemento</FieldLabel>
          <Input
            id="complemento"
            {...form.register("complemento")}
            disabled={desabilitado("complemento")}
          />
        </Field>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
        <Field>
          <FieldLabel htmlFor="bairro">Bairro</FieldLabel>
          <Input id="bairro" {...form.register("bairro")} disabled={desabilitado("bairro")} />
        </Field>
        <Field>
          <FieldLabel htmlFor="municipio">Município</FieldLabel>
          <Input id="municipio" {...form.register("municipio")} disabled={desabilitado("municipio")} />
        </Field>
        <Field>
          <FieldLabel htmlFor="uf">UF</FieldLabel>
          <Select
            value={form.watch("uf") || "none"}
            onValueChange={(v) => form.setValue("uf", v === "none" ? "" : v)}
            disabled={desabilitado("uf")}
          >
            <SelectTrigger id="uf" className="w-full">
              <SelectValue placeholder="—" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">—</SelectItem>
              {UFS.map((uf) => (
                <SelectItem key={uf} value={uf}>
                  {uf}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <FieldLabel htmlFor="cep">CEP</FieldLabel>
          <Input
            id="cep"
            {...form.register("cep", { onBlur: consultarCep })}
            disabled={desabilitado("cep")}
          />
        </Field>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field data-invalid={!!form.formState.errors.latitude}>
          <FieldLabel htmlFor="latitude">Latitude</FieldLabel>
          <Input
            id="latitude"
            type="number"
            step="any"
            {...form.register("latitude", { setValueAs: emptyToNull })}
            disabled={desabilitado("latitude")}
          />
          <FieldError errors={[form.formState.errors.latitude]} />
        </Field>
        <Field data-invalid={!!form.formState.errors.longitude}>
          <FieldLabel htmlFor="longitude">Longitude</FieldLabel>
          <Input
            id="longitude"
            type="number"
            step="any"
            {...form.register("longitude", { setValueAs: emptyToNull })}
            disabled={desabilitado("longitude")}
          />
          <FieldError errors={[form.formState.errors.longitude]} />
        </Field>
      </div>
    </FieldGroup>
  );

  // Aba Mapa (20/11/2026). Editando, o pin vai para os campos Latitude/Longitude
  // e grava com o "Salvar" do cadastro; visualizando, quem pode editar o
  // cliente grava a posição na hora. A regra de aprovação é da API: preencher
  // coordenada vazia (ou 0/0) entra direto; trocar uma existente vira solicitação.
  const latitudeAtual = form.watch("latitude");
  const longitudeAtual = form.watch("longitude");
  const coordenadaTravada =
    !!cliente &&
    (campoClienteTravado(camposConfigQuery.data, "latitude", cliente.latitude) ||
      campoClienteTravado(camposConfigQuery.data, "longitude", cliente.longitude));
  const mapaEditavel = readOnly
    ? !!cliente && podeEditarCliente && !coordenadaTravada
    : !desabilitado("latitude") && !desabilitado("longitude");
  const gravarPosicao = async (p: { latitude: number; longitude: number }) => {
    if (!readOnly) {
      form.setValue("latitude", p.latitude, { shouldDirty: true });
      form.setValue("longitude", p.longitude, { shouldDirty: true });
      toast.success("Posição definida. Ela é gravada ao salvar o cliente.");
      return;
    }
    if (!cliente) return;
    const resultado = await apiFetch<ClienteUpdateResultado>(`/clientes/${cliente.id}`, {
      method: "PATCH",
      body: p,
    });
    void queryClientMapa.invalidateQueries({ queryKey: ["clientes"] });
    toast.success(
      resultado?.aplicado === false
        ? "Posição enviada para aprovação — o cadastro só muda depois de liberada."
        : "Posição gravada",
    );
  };
  const camposMapa = (
    <MapaLocal
      rotulo={form.watch("razaoSocial") || "Cliente"}
      latitude={nanToNull(latitudeAtual)}
      longitude={nanToNull(longitudeAtual)}
      endereco={{
        endereco: form.watch("endereco") ?? "",
        bairro: form.watch("bairro") || null,
        municipio: form.watch("municipio") ?? "",
        uf: form.watch("uf") ?? "",
        cep: form.watch("cep") || null,
      }}
      podeEditar={mapaEditavel}
      onGravar={gravarPosicao}
      textoGravar={readOnly ? "Gravar posição" : "Usar esta posição"}
    />
  );

  const camposComercial = (
    <FieldGroup>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Field>
          <FieldLabel htmlFor="vendedorId">Vendedor</FieldLabel>
          <Select
            value={form.watch("vendedorId") ?? "none"}
            onValueChange={(v) => form.setValue("vendedorId", v === "none" ? null : v)}
            disabled={desabilitado("vendedorId")}
          >
            <SelectTrigger id="vendedorId" className="w-full">
              <SelectValue placeholder="Sem vendedor" />
            </SelectTrigger>
            <SelectContent>
              {/* Usuário restrito é obrigado a manter o cliente na própria carteira/time. */}
              {!restrito && <SelectItem value="none">Sem vendedor</SelectItem>}
              {opcoesVendedor.map((v) => (
                <SelectItem key={v.id} value={v.id}>
                  {v.nomeReduzido || v.nome}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <FieldLabel htmlFor="tabelaPrecoId">Tabela de preço</FieldLabel>
          <Select
            value={form.watch("tabelaPrecoId") ?? "none"}
            onValueChange={(v) => form.setValue("tabelaPrecoId", v === "none" ? null : v)}
            disabled={desabilitado("tabelaPrecoId")}
          >
            <SelectTrigger id="tabelaPrecoId" className="w-full">
              <SelectValue placeholder="Sem tabela de preço" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Sem tabela de preço</SelectItem>
              {opcoesTabelaPreco.map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.descricao}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <FieldLabel htmlFor="condicaoPagamentoId">Condição de pagamento</FieldLabel>
          <Select
            value={form.watch("condicaoPagamentoId") ?? "none"}
            onValueChange={(v) => form.setValue("condicaoPagamentoId", v === "none" ? null : v)}
            disabled={desabilitado("condicaoPagamentoId")}
          >
            <SelectTrigger id="condicaoPagamentoId" className="w-full">
              <SelectValue placeholder="Sem condição de pagamento" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Sem condição de pagamento</SelectItem>
              {opcoesCondicaoPagamento.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.descricao}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <FieldLabel htmlFor="carteira">Cliente de carteira</FieldLabel>
          <Select
            value={boolToSelect(form.watch("carteira"))}
            onValueChange={(v) => form.setValue("carteira", selectToBool(v))}
            disabled={desabilitado("carteira")}
          >
            <SelectTrigger id="carteira" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="nao-informado">Não informado</SelectItem>
              <SelectItem value="sim">Sim</SelectItem>
              <SelectItem value="nao">Não</SelectItem>
            </SelectContent>
          </Select>
        </Field>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field data-invalid={!!form.formState.errors.limiteCredito}>
          <FieldLabel htmlFor="limiteCredito">Limite de crédito</FieldLabel>
          <Input
            id="limiteCredito"
            type="number"
            step="any"
            {...form.register("limiteCredito", { setValueAs: emptyToNull })}
            disabled={desabilitado("limiteCredito")}
          />
          <FieldError errors={[form.formState.errors.limiteCredito]} />
        </Field>
        <Field>
          <FieldLabel htmlFor="vencimentoLimite">Vencimento do limite</FieldLabel>
          <Input
            id="vencimentoLimite"
            type="date"
            defaultValue={dateToInput(form.getValues("vencimentoLimite"))}
            onChange={(e) => form.setValue("vencimentoLimite", inputToDate(e.target.value))}
            disabled={desabilitado("vencimentoLimite")}
          />
        </Field>
      </div>
      <Field>
        <FieldLabel htmlFor="observacao">Observação</FieldLabel>
        <Textarea
          id="observacao"
          rows={3}
          {...form.register("observacao")}
          disabled={desabilitado("observacao")}
        />
      </Field>
      <label className="flex cursor-pointer items-center gap-2 text-sm">
        <Checkbox
          checked={form.watch("ativo")}
          onCheckedChange={(v) => form.setValue("ativo", v === true)}
          disabled={desabilitado("ativo")}
        />
        Cliente ativo
      </label>
      <div className="rounded-lg border p-3">
        <ConcorrenciaCampos
          valor={{
            atendidoConcorrente: form.watch("atendidoConcorrente") ?? false,
            concorrenteId: form.watch("concorrenteId") ?? null,
          }}
          onChange={(v) => {
            form.setValue("atendidoConcorrente", v.atendidoConcorrente, { shouldDirty: true });
            form.setValue("concorrenteId", v.concorrenteId, { shouldDirty: true });
          }}
          atual={cliente?.concorrente ?? null}
          disabled={readOnly}
          podeCadastrar={!readOnly}
        />
        <p className="mt-2 text-xs text-muted-foreground">
          Gravado na hora, sem aprovação. Não vai ao ERP.
        </p>
      </div>
    </FieldGroup>
  );

  // Contatos do ERP (SA1 A1_CT*01 a 04). Cada campo respeita o controle de
  // campos editáveis; a alteração segue o mesmo caminho dos demais (fila de
  // aprovação e volta ao ERP).
  const camposContatos = (
    <FieldGroup>
      <p className="text-sm text-muted-foreground">
        Até quatro pessoas de contato deste cliente. Campo vazio pode ser preenchido por quem edita o cliente e é gravado sem aprovação. Para alterar o que já está preenchido vale o que estiver definido em Cadastros, Campos do Cliente, e a mudança pode precisar de aprovação.
      </p>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {POSICOES_CONTATO.map((p) => {
          const tipo = `contato${p}Tipo` as const;
          const nome = `contato${p}Nome` as const;
          const telefone = `contato${p}Telefone` as const;
          const whatsapp = `contato${p}Whatsapp` as const;
          const email = `contato${p}Email` as const;
          return (
            <div key={p} className="space-y-3 rounded-lg border p-3">
              <p className="text-sm font-medium">Contato {p}</p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor={tipo}>Tipo</FieldLabel>
                  <Select
                    value={form.watch(tipo) ?? "none"}
                    onValueChange={(v) =>
                      form.setValue(tipo, v === "none" ? null : (v as never), { shouldDirty: true })
                    }
                    disabled={desabilitado(tipo)}
                  >
                    <SelectTrigger id={tipo} className="w-full">
                      <SelectValue placeholder="Sem tipo" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Sem tipo</SelectItem>
                      {TIPOS_CONTATO.map((t) => (
                        <SelectItem key={t.valor} value={t.valor}>
                          {t.rotulo}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel htmlFor={nome}>Nome</FieldLabel>
                  <Input id={nome} maxLength={50} {...form.register(nome)} disabled={desabilitado(nome)} />
                </Field>
                <Field>
                  <FieldLabel htmlFor={telefone}>Telefone</FieldLabel>
                  <Input id={telefone} maxLength={15} {...form.register(telefone)} disabled={desabilitado(telefone)} />
                </Field>
                <Field data-invalid={!!form.formState.errors[email]}>
                  <FieldLabel htmlFor={email}>E-mail</FieldLabel>
                  <Input id={email} maxLength={100} {...form.register(email)} disabled={desabilitado(email)} />
                  <FieldError errors={[form.formState.errors[email]]} />
                </Field>
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <Checkbox
                  checked={form.watch(whatsapp) === true}
                  onCheckedChange={(v) => form.setValue(whatsapp, v === true, { shouldDirty: true })}
                  disabled={desabilitado(whatsapp)}
                />
                O telefone é WhatsApp
              </label>
            </div>
          );
        })}
      </div>
    </FieldGroup>
  );

  const camposBloqueio = cliente && (
    <FieldGroup>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="dataBloqueio">Data de bloqueio</FieldLabel>
          <Input
            id="dataBloqueio"
            type="date"
            defaultValue={dateToInput(form.getValues("dataBloqueio"))}
            onChange={(e) => form.setValue("dataBloqueio", inputToDate(e.target.value))}
            disabled={desabilitado("dataBloqueio")}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="observacaoBloqueio">Motivo do bloqueio</FieldLabel>
          <Input
            id="observacaoBloqueio"
            {...form.register("observacaoBloqueio")}
            disabled={desabilitado("observacaoBloqueio")}
          />
        </Field>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="dataReativacao">Data de reativação</FieldLabel>
          <Input
            id="dataReativacao"
            type="date"
            defaultValue={dateToInput(form.getValues("dataReativacao"))}
            onChange={(e) => form.setValue("dataReativacao", inputToDate(e.target.value))}
            disabled={desabilitado("dataReativacao")}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="observacaoReativacao">Observação da reativação</FieldLabel>
          <Input
            id="observacaoReativacao"
            {...form.register("observacaoReativacao")}
            disabled={desabilitado("observacaoReativacao")}
          />
        </Field>
      </div>
    </FieldGroup>
  );

  // Coleção filha: grava por conta própria e só existe com cliente salvo.
  // `cnaes` é campo configurável como os outros (a API recusa igual, não só a
  // tela) — ver CAMPOS_CLIENTE_CONFIGURAVEIS.
  const camposCnae = cliente && (
    <ClienteCnaeSection
      clienteId={cliente.id}
      readOnly={readOnly || camposConfigQuery.data?.cnaes === "bloquear"}
      soSeVazio={camposConfigQuery.data?.cnaes === "se_vazio"}
    />
  );

  const camposAlteracoes = cliente && (
    <div className="space-y-6">
      <ClienteAlteracoesPendentes
        clienteId={cliente.id}
        onAtualizarReceita={consultarCnpj}
        atualizandoReceita={consultandoCnpj}
        podeConsultarReceita={tipoPessoa === "juridica" && podeEditarCliente}
      />
      <section className="space-y-3 border-t pt-4">
        <h3 className="text-sm font-medium">Já analisadas</h3>
        <ClienteHistoricoSection clienteId={cliente.id} />
      </section>
    </div>
  );

  const camposHistorico = cliente && (
    // Preenchido pelo import do legado — somente leitura.
    <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
      {(
        [
          ["Primeira compra", cliente.primeiraCompra],
          ["Última visita", cliente.ultimaVisita],
          ["Última compra", cliente.ultimaCompra],
          ["Último atendimento", cliente.ultimoAtendimento],
          ["Consulta RFB", cliente.dataConsultaRfb],
        ] as const
      ).map(([label, value]) => (
        <div key={label}>
          <p className="text-xs text-muted-foreground">{label}</p>
          <p>{dateToLabel(value)}</p>
        </div>
      ))}
    </div>
  );

  return (
    <Card>
      <ResultadoReceitaDialog resultado={resultadoReceita} onClose={() => setResultadoReceita(null)} />
      <form id="cliente-form" onSubmit={form.handleSubmit(onSubmit)} noValidate>
        <CardContent>
          <Tabs defaultValue="identificacao">
            {/* Oito abas não cabem no celular: a barra rola de lado, sem barra à vista. */}
            <div className="-mx-1 overflow-x-auto overflow-y-hidden px-1 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
            <TabsList>
              <TabsTrigger value="identificacao">Identificação</TabsTrigger>
              <TabsTrigger value="contato">Contatos</TabsTrigger>
              <TabsTrigger value="endereco">Endereço</TabsTrigger>
              <TabsTrigger value="mapa">Mapa</TabsTrigger>
              <TabsTrigger value="comercial">Comercial</TabsTrigger>
              {cliente && <TabsTrigger value="cnae">CNAE</TabsTrigger>}
              {cliente && <TabsTrigger value="bloqueio">Bloqueio</TabsTrigger>}
              {cliente && <TabsTrigger value="historico">Histórico</TabsTrigger>}
              {cliente && <TabsTrigger value="alteracoes">Alterações</TabsTrigger>}
            </TabsList>
            </div>
            <TabsContent value="identificacao">{camposIdentificacao}</TabsContent>
            <TabsContent value="contato">
              <div className="space-y-6">
                <section className="space-y-3">
                  <h3 className="text-sm font-medium">Contato principal do cadastro</h3>
                  {camposContato}
                </section>
                <section className="space-y-3 border-t pt-4">
                  <h3 className="text-sm font-medium">Pessoas de contato</h3>
                  {camposContatos}
                </section>
              </div>
            </TabsContent>
            <TabsContent value="endereco">{camposEndereco}</TabsContent>
            <TabsContent value="mapa">{camposMapa}</TabsContent>
            <TabsContent value="comercial">{camposComercial}</TabsContent>
            {cliente && <TabsContent value="cnae">{camposCnae}</TabsContent>}
            {cliente && <TabsContent value="bloqueio">{camposBloqueio}</TabsContent>}
            {cliente && <TabsContent value="historico">{camposHistorico}</TabsContent>}
            {cliente && <TabsContent value="alteracoes">{camposAlteracoes}</TabsContent>}
          </Tabs>
        </CardContent>

        <CardFooter className="justify-end gap-2 max-sm:[&>button]:flex-1">
          <Button type="button" variant="outline" onClick={onClose}>
            {readOnly ? "Voltar" : "Cancelar"}
          </Button>
          {!readOnly && (
            <Button type="submit" disabled={form.formState.isSubmitting}>
              {cliente ? "Salvar alterações" : "Cadastrar"}
            </Button>
          )}
        </CardFooter>
      </form>
    </Card>
  );
}

/** Página cheia de cadastro/edição/visualização de cliente. */
export function ClienteForm({ cliente, readOnly = false }: { cliente?: Cliente; readOnly?: boolean }) {
  const router = useRouter();
  const leadIdPadrao = useSearchParams().get("lead");

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Button aria-label="Voltar" variant="ghost" size="icon" onClick={() => router.push(LIST_ROUTE)}>
          <ArrowLeft className="size-4" />
        </Button>
        <h1 className="text-xl font-semibold tracking-tight">
          {readOnly ? "Visualizar cliente" : cliente ? "Editar cliente" : leadIdPadrao ? "Novo cliente a partir do lead" : "Novo cliente"}
        </h1>
      </div>

      <ClienteFormContent
        cliente={cliente}
        readOnly={readOnly}
        leadIdPadrao={cliente ? null : leadIdPadrao}
        onClose={() => router.push(leadIdPadrao && !cliente ? "/comercial/leads" : LIST_ROUTE)}
      />
    </div>
  );
}

/**
 * Cortina lateral com o cadastro do cliente (visualizar ou alterar) — usada
 * a partir da listagem de Posição de Cliente, pra não perder busca/filtro/
 * paginação de quem está consultando a lista. Campos organizados em abas
 * (não empilhados), já que a cortina é mais estreita que a página cheia.
 */
export function ClienteSheet({
  id,
  modo,
  onOpenChange,
}: {
  id: string | null;
  modo: "visualizar" | "alterar";
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const { data: cliente, isLoading, isError } = useQuery({
    queryKey: ["clientes", id],
    queryFn: () => apiFetch<Cliente>(`/clientes/${id}`),
    enabled: !!id,
  });

  const handleClose = () => {
    onOpenChange(false);
    // Garante que a listagem (e a Posição de Cliente detalhada, se aberta em
    // outra aba) reflitam uma eventual alteração salva.
    void queryClient.invalidateQueries({ queryKey: ["clientes"] });
  };

  return (
    <Sheet open={!!id} onOpenChange={onOpenChange}>
      <ResizableSheetContent defaultWidth={720}>
        <SheetHeader>
          <SheetTitle>
            {modo === "visualizar" ? "Visualizar cliente" : "Alterar cliente"}
            {cliente ? ` — ${cliente.razaoSocial}` : ""}
          </SheetTitle>
        </SheetHeader>
        <div className="px-4 pb-4">
          {isLoading && <Skeleton className="h-96 w-full rounded-xl" />}
          {isError && <p className="text-sm text-muted-foreground">Cliente não encontrado.</p>}
          {cliente && (
            <ClienteFormContent
              key={cliente.id}
              cliente={cliente}
              readOnly={modo === "visualizar"}
              onClose={handleClose}
            />
          )}
        </div>
      </ResizableSheetContent>
    </Sheet>
  );
}
