# Instruções do projeto

## Operação (deploy, migrations, imports)

**Leia [`docs/runbook-operacao.md`](docs/runbook-operacao.md) antes de rodar ou sugerir
qualquer comando de deploy, migration ou import da base legada.**

Não deduza esses procedimentos a partir de comentários em Dockerfile/compose — vários
já estavam desatualizados e produziram comandos que falharam. Se o procedimento não
estiver no runbook, **pergunte o comando exato** em vez de montar um; depois registre a
resposta no runbook, que é a fonte única.

## Banco de dados

Dois papéis, e trocá-los quebra de formas silenciosas:

- **`plataforma`** — dona das tabelas: migrations, seed e scripts de import.
- **`plataforma_app`** — runtime da API: `NOBYPASSRLS`, sem DDL.

Toda tabela de negócio com `empresaId` tem RLS e precisa da policy criada na mesma
migration — ver `apps/api/prisma/migrations/README.md`.

`usuarios`, `empresas`, `grupos_economicos` e `perfis` têm RLS **por grupo
econômico**: requisição de usuário logado vê só o grupo dele; o que roda sem
usuário logado usa o "modo sistema", padrão do papel `plataforma_app` **por base**
(base restaurada de dump perde — ver o runbook). `PrismaService.withSistema` só
para unicidade global (e-mail, CNPJ, alias) ou operação já autorizada em código.

## Ferramentas de IA

**Leia [`docs/ferramentas/README.md`](docs/ferramentas/README.md) antes de criar ou
alterar qualquer ferramenta que um modelo possa chamar.** Lá está o inventário das
três famílias (agente interno, WhatsApp cliente, WhatsApp funcionário) e, por
ferramenta, se a regra está em código ou em prompt.

A regra que organiza tudo: **acesso é código, comportamento é prompt**. Instrução de
prompt não é barreira — descreve o comportamento desejado a um modelo que a pessoa do
outro lado pode tentar levar a outro. Antes de dar por pronta uma regra escrita no
prompt, pergunte: *se o modelo ignorasse, o que aconteceria?*

## Telas

**Toda tela nova segue [`docs/padrao-telas.md`](docs/padrao-telas.md)** — título só na
barra do topo, `CrudHeader` + `EntityTable`, filtros, colunas de cliente/produto,
datas, moeda, botões e `confirmar()` no lugar de `window.confirm`. Tela antiga
alterada passa a segui-lo na parte mexida.

**Parâmetro novo, ou tela nova que lê parâmetro, entra em
`packages/contracts/src/parametros-tela.ts`** (botão Parâmetros da barra do topo);
ver a seção "Parâmetros da tela" do padrão.

**Configuração de rotina é parâmetro, não tabela**, sempre que couber, e cada
função tem sua página de configuração em Administração (componente
`ConfiguracaoParametros`) — ver a seção "Configuração de rotina" do padrão.
Não se cria tabela de um registro só ou de uma coluna só.

## Cuidados

- `pnpm run lint` em `apps/api` roda com `--fix` e reformata o repositório inteiro.
  Lint apenas os arquivos tocados e confira `git diff --stat` depois.
- Os containers de dev não recarregam mudanças de forma confiável; reinicie o container
  antes de validar ponta a ponta.

## Comunicação

Responder sempre em português (pt-BR).
