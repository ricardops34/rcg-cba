"use client";

import Link from "next/link";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import type { CaixaFaturasTeste } from "@plataforma/contracts";
import { ApiError, apiFetch } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { ConfiguracaoParametros, type SecaoParametros } from "@/components/admin/configuracao-parametros";

const link = "text-primary underline-offset-4 hover:underline";

function TestarCaixa() {
  const testar = useMutation({
    mutationFn: () => apiFetch<CaixaFaturasTeste>("/entregas/caixa-faturas/teste", { method: "POST" }),
    onSuccess: (r) =>
      toast.success(
        r.mensagens === 0
          ? `Caixa ${r.caixa} aberta, mas sem e-mails do SSW nos últimos ${r.dias} dias.`
          : `Caixa ${r.caixa}: ${r.mensagens} e-mail(s) do SSW em ${r.dias} dias. Nos mais recentes, ${r.faturas} fatura(s) com ${r.comprovantes} comprovante(s); ${r.notasEncontradas} ligado(s) a notas da plataforma, ${r.jaComCanhoto} já com canhoto.`,
        { duration: 20_000 },
      ),
    onError: (err) =>
      toast.error(err instanceof ApiError ? err.message : "Falha ao ler a caixa", { duration: 15_000 }),
  });
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button type="button" variant="outline" size="sm" onClick={() => testar.mutate()} disabled={testar.isPending}>
        {testar.isPending ? "Testando..." : "Testar a caixa"}
      </Button>
      <p className="text-xs text-muted-foreground">
        Usa o que está salvo. Só lê: não apaga, não move e não marca nada como lido.
      </p>
    </div>
  );
}

const SECOES: SecaoParametros[] = [
  {
    titulo: "Acompanhamento das entregas",
    descricao: "Consulta sozinha o andamento das notas que vão por transportadora.",
    campos: [
      { chave: "RASTREIO_ENTREGA_ATIVO", rotulo: "Consultar o andamento das entregas" },
      { chave: "RASTREIO_ENTREGA_DIAS", rotulo: "Dias, desde a emissão, em que a nota é consultada" },
      {
        chave: "ENTREGA_PROPRIA_NOMES",
        rotulo: "Nomes que significam entrega própria",
        longo: true,
        ajuda: "Separados por ponto e vírgula. Transportadora com o CNPJ de uma empresa do grupo já conta como própria.",
      },
    ],
  },
  {
    titulo: "Rastreio com senha do SSW",
    descricao:
      "Com o CNPJ e a senha do site ssw.inf.br, o rastreio traz o comprovante de entrega e a foto do canhoto é anexada sozinha.",
    campos: [
      { chave: "RASTREIO_SSW_CNPJ", rotulo: "CNPJ de acesso", placeholder: "Vazio = o CNPJ da empresa" },
      { chave: "RASTREIO_SSW_SENHA", rotulo: "Senha" },
    ],
    rodape: (
      <p className="text-sm text-muted-foreground">
        A senha de uma transportadora específica, e os demais recursos dela (faturas, CT-e, cotação, coleta), ficam
        no cadastro da{" "}
        <Link href="/cadastros/transportadoras" className={link}>
          transportadora
        </Link>
        .
      </p>
    ),
  },
  {
    titulo: "Canhotos pelo e-mail das faturas",
    descricao:
      "Lê a caixa que recebe as faturas das transportadoras (remetente no-reply@sswsistemas.com.br) e anexa a foto do canhoto de cada nota listada.",
    campos: [
      { chave: "FRETE_EMAIL_ATIVO", rotulo: "Ler a caixa das faturas e anexar os canhotos" },
      { chave: "FRETE_EMAIL_USUARIO", rotulo: "Usuário (e-mail)", placeholder: "nome@empresa.com.br" },
      { chave: "FRETE_EMAIL_SENHA", rotulo: "Senha" },
      { chave: "FRETE_EMAIL_HOST", rotulo: "Servidor de leitura (IMAP)", placeholder: "imap.empresa.com.br" },
      { chave: "FRETE_EMAIL_PORTA", rotulo: "Porta", placeholder: "993" },
    ],
    rodape: <TestarCaixa />,
  },
  {
    titulo: "FL / Tragetta",
    descricao: "Essa transportadora não atende pelo SSW e tem acesso próprio.",
    campos: [
      { chave: "RASTREIO_FL_CNPJ", rotulo: "CNPJ de acesso" },
      { chave: "RASTREIO_FL_SENHA", rotulo: "Senha" },
    ],
  },
];

/** Configuração das entregas: rastreio, SSW, canhotos pelo e-mail e FL. */
export default function EntregasConfigPage() {
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Rastreio das entregas, comprovantes e canhotos. O acompanhamento fica em Administrativo &gt; Entregas.
      </p>
      <ConfiguracaoParametros secoes={SECOES} />
    </div>
  );
}
