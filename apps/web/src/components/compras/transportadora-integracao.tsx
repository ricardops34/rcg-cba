"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  RECURSOS_COM_ACESSO,
  RECURSOS_RECEBIDOS,
  type RecursoTransportadora,
  type TipoAvisoTransportadora,
  type TransportadoraIntegracao,
  type TransportadoraIntegracaoUpdate,
} from "@plataforma/contracts";
import { apiFetch } from "@/lib/api-client";
import { CopiarBotao } from "@/components/crud/copiar-botao";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { confirmar } from "@/components/ui/confirmar";
import { FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";

/** O que cada recurso faz e o que pedir à transportadora para liberar. */
const RECURSOS: Record<
  RecursoTransportadora,
  { nome: string; descricao: string; liberacao: string; aviso?: TipoAvisoTransportadora }
> = {
  receberOcorrencias: {
    nome: "Receber ocorrências da entrega",
    descricao: "A transportadora avisa na hora: em trânsito, agendada, entregue, com a foto do canhoto.",
    liberacao: "Peça o envio de ocorrências por webservice, programa SSW2181, para o endereço abaixo.",
    aviso: "ocorrencias",
  },
  receberCte: {
    nome: "Receber o XML do CT-e",
    descricao: "O CT-e entra na Central de Notas assim que é emitido.",
    liberacao: "Peça o envio do XML do CT-e por webservice, programa SSW3189, para o endereço abaixo.",
    aviso: "cte",
  },
  receberFaturas: {
    nome: "Receber as faturas de frete",
    descricao: "Mostra em cada CT-e a fatura, o vencimento e quanto foi cobrado.",
    liberacao: "Peça o envio de faturas por webservice, programa SSW2658, para o endereço abaixo.",
    aviso: "faturas",
  },
  rastrearComSenha: {
    nome: "Rastrear com senha",
    descricao: "Traz o comprovante de entrega e acompanha também pela coleta.",
    liberacao: "Peça a senha de rastreamento do seu CNPJ. Sem ela, o rastreio segue aberto, só com o andamento.",
  },
  cotarFrete: {
    nome: "Cotar frete no orçamento",
    descricao: "O orçamento ganha o botão Cotar frete, com valor e prazo.",
    liberacao: "Peça usuário e senha com acesso ao webservice de cotação.",
  },
  pedirColeta: {
    nome: "Pedir coleta",
    descricao: "A coleta é pedida de dentro da nota de saída.",
    liberacao: "Peça usuário e senha com acesso ao webservice de coleta.",
  },
  enviarNotas: {
    nome: "Enviar as notas",
    descricao: "A nota vai para a transportadora antes da coleta, e ela não precisa digitar.",
    liberacao: "Peça usuário e senha com acesso ao envio de notas, programas SSW2173 e SSW1864.",
  },
};

const GRUPOS: { titulo: string; recursos: readonly RecursoTransportadora[] }[] = [
  { titulo: "A transportadora envia", recursos: RECURSOS_RECEBIDOS },
  { titulo: "Rastreio", recursos: ["rastrearComSenha"] },
  { titulo: "A plataforma pede", recursos: RECURSOS_COM_ACESSO },
];

/** Tudo nasce desligado: cada recurso depende de a transportadora liberar. */
export function TransportadoraIntegracaoCard({ id }: { id: string }) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ["transportadoras", id, "integracao"],
    queryFn: () => apiFetch<TransportadoraIntegracao>(`/transportadoras/${id}/integracao`),
  });
  if (isLoading) return <Skeleton className="h-64 w-full rounded-xl" />;
  if (isError || !data) {
    return <p className="text-sm text-muted-foreground">Não foi possível carregar a integração.</p>;
  }
  return <Formulario id={id} dados={data} />;
}

function Formulario({ id, dados }: { id: string; dados: TransportadoraIntegracao }) {
  const queryClient = useQueryClient();
  const [config, setConfig] = useState(dados.config);
  // Nulo = não mexeu: a senha gravada fica.
  const [acessoSenha, setAcessoSenha] = useState<string | null>(null);
  const [rastreioSenha, setRastreioSenha] = useState<string | null>(null);

  const gravou = (r: TransportadoraIntegracao, mensagem: string) => {
    queryClient.setQueryData(["transportadoras", id, "integracao"], r);
    setConfig(r.config);
    setAcessoSenha(null);
    setRastreioSenha(null);
    toast.success(mensagem);
  };
  const onError = (e: Error) => toast.error(e.message);
  const salvar = useMutation({
    mutationFn: () => {
      const body: TransportadoraIntegracaoUpdate = {
        ...config,
        ...(acessoSenha !== null ? { acessoSenha } : {}),
        ...(rastreioSenha !== null ? { rastreioSenha } : {}),
      };
      return apiFetch<TransportadoraIntegracao>(`/transportadoras/${id}/integracao`, { method: "PUT", body });
    },
    onSuccess: (r) => gravou(r, "Integração salva."),
    onError,
  });
  const trocar = useMutation({
    mutationFn: () =>
      apiFetch<TransportadoraIntegracao>(`/transportadoras/${id}/integracao/endereco`, { method: "POST" }),
    onSuccess: (r) => gravou(r, "Endereços trocados."),
    onError,
  });

  const usaAcesso = RECURSOS_COM_ACESSO.some((r) => config[r]);
  const temSenha = acessoSenha === null ? dados.temAcessoSenha : !!acessoSenha;
  const faltaAcesso = usaAcesso && !(config.dominio.trim() && config.usuario.trim() && temSenha);
  const faltaRastreio =
    config.rastrearComSenha && !(rastreioSenha === null ? dados.temRastreioSenha : !!rastreioSenha);
  const mudou =
    acessoSenha !== null || rastreioSenha !== null || JSON.stringify(config) !== JSON.stringify(dados.config);
  const ocupado = salvar.isPending || trocar.isPending;

  const trocarEndereco = async () => {
    const ok = await confirmar({
      titulo: "Trocar os endereços?",
      descricao:
        "Os atuais param de funcionar na hora, e a transportadora precisa receber os novos. Use se um endereço foi parar em mãos erradas.",
      acao: "Trocar",
      destrutiva: true,
    });
    if (ok) trocar.mutate();
  };

  return (
    <Card>
      <CardContent className="space-y-5">
        <div>
          <p className="text-sm font-semibold">Integração</p>
          <FieldDescription>
            Para transportadoras que usam o sistema SSW. Ligue só o que ela já liberou para a sua empresa.
          </FieldDescription>
        </div>
        {GRUPOS.map((g) => (
          <div key={g.titulo} className="space-y-3">
            <p className="text-xs font-medium text-muted-foreground">{g.titulo}</p>
            {g.recursos.map((r) => {
              const { nome, descricao, liberacao, aviso } = RECURSOS[r];
              const endereco = aviso && dados.enderecos?.[aviso];
              const recebido = aviso && dados.recebidos[aviso];
              return (
                <div key={r} className="flex items-start gap-3">
                  <Switch
                    id={`recurso-${r}`}
                    className="mt-0.5"
                    checked={config[r]}
                    onCheckedChange={(ligado) => setConfig((c) => ({ ...c, [r]: ligado }))}
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <FieldLabel htmlFor={`recurso-${r}`}>{nome}</FieldLabel>
                    <FieldDescription>
                      {descricao} {liberacao}
                    </FieldDescription>
                    {aviso && config[r] && (
                      <div className="space-y-1">
                        {endereco ? (
                          <div className="flex items-start gap-1">
                            <code className="min-w-0 flex-1 rounded-md bg-muted px-2 py-1 text-xs break-all">
                              {endereco}
                            </code>
                            <CopiarBotao valor={endereco} rotulo="Endereço" />
                          </div>
                        ) : (
                          <p className="text-xs">O endereço aparece aqui depois de salvar.</p>
                        )}
                        <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          {recebido ? (
                            <>
                              <Badge variant={recebido.ok ? "success" : "destructive"}>
                                {recebido.ok ? "Recebendo" : "Último com problema"}
                              </Badge>
                              {new Date(recebido.em).toLocaleString("pt-BR")}
                              {!recebido.ok && `: ${recebido.mensagem}`}
                            </>
                          ) : (
                            "Nada recebido ainda."
                          )}
                        </p>
                      </div>
                    )}
                    {r === "rastrearComSenha" && config[r] && (
                      <PasswordInput
                        aria-label="Senha de rastreamento"
                        autoComplete="new-password"
                        maxLength={200}
                        placeholder={dados.temRastreioSenha ? "Senha gravada; digite para trocar" : "Senha"}
                        value={rastreioSenha ?? ""}
                        onChange={(e) => setRastreioSenha(e.target.value || null)}
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ))}

        {usaAcesso && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <FieldLabel htmlFor="ssw-dominio">Domínio</FieldLabel>
              <Input
                id="ssw-dominio"
                maxLength={10}
                placeholder="Sigla de 3 letras"
                value={config.dominio}
                onChange={(e) => setConfig((c) => ({ ...c, dominio: e.target.value.toUpperCase() }))}
              />
            </div>
            <div className="space-y-1.5">
              <FieldLabel htmlFor="ssw-usuario">Usuário</FieldLabel>
              <Input
                id="ssw-usuario"
                maxLength={60}
                autoComplete="off"
                value={config.usuario}
                onChange={(e) => setConfig((c) => ({ ...c, usuario: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <FieldLabel htmlFor="ssw-senha">Senha</FieldLabel>
              <PasswordInput
                id="ssw-senha"
                autoComplete="new-password"
                maxLength={200}
                placeholder={dados.temAcessoSenha ? "Gravada; digite para trocar" : undefined}
                value={acessoSenha ?? ""}
                onChange={(e) => setAcessoSenha(e.target.value || null)}
              />
            </div>
            <div className="space-y-1.5">
              <FieldLabel htmlFor="ssw-mercadoria">Código da mercadoria</FieldLabel>
              <Input
                id="ssw-mercadoria"
                inputMode="numeric"
                maxLength={4}
                value={config.mercadoria || ""}
                onChange={(e) =>
                  setConfig((c) => ({ ...c, mercadoria: Number(e.target.value.replace(/\D/g, "")) }))
                }
              />
              <FieldDescription>1 é o padrão. Mude se a transportadora informar outro.</FieldDescription>
            </div>
          </div>
        )}
        {(faltaAcesso || faltaRastreio) && (
          <p className="text-xs text-destructive">
            {faltaAcesso
              ? "Informe domínio, usuário e senha para ligar esses recursos."
              : "Informe a senha de rastreamento."}
          </p>
        )}

        <div className="flex flex-wrap justify-end gap-2">
          {dados.enderecos && (
            <Button variant="outline" disabled={ocupado || mudou} onClick={() => void trocarEndereco()}>
              {trocar.isPending && <Loader2 className="size-4 animate-spin" />}
              Trocar endereços
            </Button>
          )}
          <Button
            disabled={!mudou || ocupado || faltaAcesso || faltaRastreio || config.mercadoria < 1}
            onClick={() => salvar.mutate()}
          >
            {salvar.isPending && <Loader2 className="size-4 animate-spin" />}
            Salvar integração
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
