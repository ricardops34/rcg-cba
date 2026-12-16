# Convenção de migrations — Row-Level Security (multi-tenant)

> **A história começa em `20260828220000_baseline`.** As 73 migrations
> incrementais de 24/07 a 28/08/2026 foram consolidadas nela quando a base
> passou a ser criada do zero — o import do MySQL do portal antigo foi
> aposentado, e com ele a razão de preservar o caminho até o schema atual. A
> baseline tem três blocos: estrutura, role `plataforma_app` e RLS. Conteúdo
> (menus, rotinas, perfis, parâmetros, empresa inicial) continua sendo do
> `seed-base.ts`, nunca de migration.
>
> Quem já tinha o banco antigo aplicado precisa recriá-lo: o Prisma guarda o
> checksum de cada migration, e a história mudou.

Este projeto é multi-tenant por empresa. O isolamento **não** depende apenas do
`WHERE empresaId = ...` da aplicação: o Postgres reforça o corte por tenant com
**Row-Level Security (RLS)**, para que um bug de query ou um SQL manual não vaze
dados entre empresas.

## Regra

> **Toda tabela nova que tiver a coluna `empresaId` de negócio DEVE habilitar RLS
> e criar a policy de isolamento na mesma migration que cria a tabela.**

Não deixe para uma migration de RLS separada depois — a tabela nasce protegida.

### Template (cole no fim da migration que cria a tabela)

```sql
-- Row-Level Security por empresa (multi-tenant), consistente com as demais tabelas de negócio.
ALTER TABLE "<tabela>" ENABLE ROW LEVEL SECURITY;

-- empresaId é texto (uuid gerado pela aplicação via Prisma) — comparação texto-a-texto,
-- sem cast para o tipo uuid do Postgres.
CREATE POLICY tenant_isolation_<tabela> ON "<tabela>"
  USING ("empresaId" = current_setting('app.current_empresa_id', true));
```

O `app.current_empresa_id` é definido por transação em
[`PrismaService.withTenant`](../../src/common/prisma/prisma.service.ts) via
`set_config(...)`. Todo acesso a tabela com RLS **precisa** passar por
`withTenant(empresaId, ...)`, senão a policy filtra tudo (valor vazio) e a query
volta vazia.

## Contexto automático nas requisições **[verificado em dev, 2026-09-30]**

Desde a migration `20260930210000_rls_perfis`, toda consulta feita durante uma
requisição autenticada leva ao banco, sozinha, a empresa ativa
(`app.current_empresa_id`) e o modo plataforma (`app.plataforma = 'on'` para o
administrador da plataforma). Quem faz isso é o `PrismaService`, lendo o
`AsyncLocalStorage` de `common/prisma/contexto-banco.ts`, que o middleware de
`main.ts` abre e o `JwtStrategy` preenche. Consulta avulsa vira um lote curto
`[set_config, consulta]`; dentro de transação passa direto, porque o contexto
foi informado quando ela abriu.

- `withTenant` continua valendo, e é **obrigatório fora de requisição
  autenticada**: login, refresh, `me()` chamado pelo login, jobs, webhooks,
  integração por chave de API. Ali não há contexto automático.
- `withUsuario` e os helpers do portal **zeram** a empresa, para a pergunta
  continuar sendo "os dados deste usuário/credencial".
- `set_config` explícito dentro da transação prevalece (vem depois).

## RLS por grupo econômico: quem é restringido e o "modo sistema"

`usuarios`, `empresas`, `grupos_economicos`, `perfis` e `perfil_permissoes` têm
RLS **por grupo econômico** (migrations `20260930210000_rls_perfis` e
`20260930240000_rls_grupo`), diferente da RLS por empresa das tabelas de negócio:

- **Requisição de usuário logado** fica presa ao grupo da empresa ativa (mais o
  próprio cadastro e as empresas a que ele tem acesso). O `PrismaService` informa
  empresa, usuário (`app.usuario_logado`) e desliga o modo sistema.
- **O resto — login, refresh, jobs, webhooks, integração por chave de API,
  portal — roda no "modo sistema"**: `app.plataforma = 'on'` é o **padrão do
  papel** `plataforma_app` naquela base (`ALTER ROLE ... IN DATABASE`), e essas
  tabelas ficam como eram antes da RLS. Nada que roda sem usuário logado quebra
  em silêncio. As tabelas de negócio seguem na RLS por empresa, que ignora o
  modo. **Base restaurada de dump perde essa configuração** — ver o runbook,
  "Base de dev a partir da cópia da produção".
- **`PrismaService.withSistema` / `liberarModoSistema`** ligam o modo dentro de
  uma requisição logada, **só** para o que é global por natureza (e-mail, CNPJ
  e alias únicos na base inteira) ou já autorizado em código (recompor grupo
  econômico). Cada uso diz o porquê — não use para "fazer funcionar".
- As policies usam funções `SECURITY DEFINER` (`app_grupo_atual`,
  `app_empresas_do_usuario`, `app_usuarios_da_empresa_atual`) para ler
  `empresas`/`usuario_empresas` sem cair na própria RLS.

## RLS por grupo econômico: `perfis` e `perfil_permissoes`

`perfis` é lida no login, antes de haver empresa ativa, por isso a leitura dos
perfis **da plataforma** (grupo nulo) é livre. Os de grupo aparecem para o
próprio grupo (`app_grupo_atual()`, o grupo da empresa informada), para o modo
plataforma e para o próprio usuário que tem o perfil (`usuarios.perfilId`, via
`withUsuario`). Escrever exige
modo plataforma (perfil da plataforma) ou o grupo da empresa ativa.
`perfil_permissoes` herda a visibilidade do perfil. Operação que atravessa
grupos (empresa mudando de grupo) precisa ler antes e gravar depois da mudança
— ver `planejarPerfisParaGrupo`/`aplicarPerfisNoGrupo`.

## `usuario_empresas`: RLS com duas policies (tenant + self)

`usuario_empresas` diz a quais empresas o usuário tem acesso (perfil, superior
e dados da pessoa moram em `usuarios` desde `20260930230000_dados_do_usuario`)
e tem RLS — mas
precisa continuar sendo consultável **antes** de existir empresa ativa (login
descobrindo a quais empresas o usuário pertence; `AuthService.me()` listando
todas). Por isso tem uma policy extra, além da de tenant padrão:

```sql
CREATE POLICY tenant_isolation_usuario_empresas ON "usuario_empresas"
  USING ("empresaId" = current_setting('app.current_empresa_id', true));

CREATE POLICY self_usuario_empresas ON "usuario_empresas"
  USING ("usuarioId" = current_setting('app.current_usuario_id', true));
```

Postgres combina policies permissivas com OR, então uma linha fica visível se
QUALQUER uma bater. `app.current_usuario_id` é setado por
[`PrismaService.withUsuario`](../../src/common/prisma/prisma.service.ts),
irmão do `withTenant`. Use `withUsuario` para consultar os vínculos do
**próprio** usuário logado (login, `me()`); use `withTenant` pra consultar
vínculos de outros usuários dentro da empresa ativa (admin gerenciando
usuários).

## Exceção (tabela com `empresaId` que **não** recebe RLS)

- **`refresh_tokens`** — consultada por `tokenHash`/`usuarioId` no fluxo de
  login/refresh (via `this.prisma.refreshToken`, **sem** `withTenant`), antes de
  haver empresa ativa. A coluna `empresaId` é nullable e apenas informativa.
- **`integracao_api_keys`** — consultada por `chaveHash` pelo `ApiKeyGuard`
  (ver `docs/planos/api-integracao-erp.md`) antes de existir `empresaId` de
  contexto: é essa consulta que descobre o tenant da requisição. Mesmo
  raciocínio de `refresh_tokens`.
- **`acessos_log`** e **`sessoes`** — escritas no fluxo de login (auditoria de
  acesso, ver `AcessosService`), antes de existir empresa ativa; no caso de uma
  tentativa sem sucesso, o e-mail digitado pode nem corresponder a um usuário.
  `empresaId` é nullable e informativo. O corte por empresa acontece na
  **consulta**: `AcessosService` restringe as três rotas de `/acessos` aos
  usuários com vínculo ativo na empresa da sessão, e só o perfil de sistema
  (`isAdmin`) enxerga tentativas de e-mail não cadastrado. Mexeu nessas
  consultas, mantenha esse filtro — aqui o Postgres não está segurando.
- **`usuario_horarios`** — horário de trabalho por usuário (restrição de
  expediente). Não tem `empresaId`: a trava é da conta, não do vínculo com uma
  empresa, como a política de senha.
- **`audit_logs`** (log de erros, ver `docs/planos/log-de-erros.md`) — quem lê
  é a administração da plataforma, e ela lê **todas** as empresas. Uma policy de
  tenant devolveria vazio justamente para quem precisa enxergar. Mesmo
  raciocínio de `plataforma_auditoria`, que também fica fora do isolamento. O
  `empresaId` é informativo e nulo quando o erro acontece antes de haver empresa
  ativa (login, refresh). O corte aqui é o `PlatformAdminGuard`, não o Postgres
  — mexeu na consulta, mantenha isso em mente.
  A tabela era órfã (model no schema, nenhuma escrita, 0 linhas) e foi ocupada
  pelo log de erros na migration `20260904140000_log_de_erros`; as colunas de
  auditoria de alteração que ela tinha saíram ali. `erros_log_config`, criada na
  mesma migration, é configuração da plataforma e nem sequer tem `empresaId`.

## Migration que concede permissão: use `sistemaBase`, não o nome do perfil

**[verificado em dev, 2026-09-22]** As migrations `perm_*` que concedem uma
rotina nova ao administrador vinham filtrando `perfis.nome = 'Administrador'` —
nome que **não existe**: os perfis de administração se chamam "Administrador
Empresa" e "Administrador da Plataforma". O INSERT dessas migrations casa zero
linhas e passa em silêncio (não é erro), então a tela nova nasce invisível até
para o administrador, porque a barra lateral é montada pelas permissões
gravadas — inclusive as de quem é `sistemaBase`.

Nas bases criadas do zero o efeito não aparece, porque o `seed-base.ts` concede
as 9 ações de todas as rotinas a quem é `sistemaBase`. O problema é só na base
que já existe, que é justamente o caso em que a migration deveria trabalhar.

O filtro correto é o mesmo critério do seed:

```sql
WHERE r."codigo" = '<rotina nova>'
  AND p."sistemaBase" = true
  AND p."deletedAt" IS NULL
ON CONFLICT ("perfilId", "rotinaId", "acao") DO NOTHING;
```

Modelo: `20260922130000_perm_produtos_cadastro_admin`. As que usam o nome
(`20260905181000_perm_produtos_campos` e as anteriores do mesmo molde) seguem
aplicadas e inofensivas — não vale reescrevê-las, o checksum já foi registrado.

## Que perfil é este: use `tipo`, não o nome

Desde a `20261216210000_perfil_tipo` (usuário, 16/12/2026), código e migration
que precisam saber se um perfil é Gerente, Vendedor, Administrativo... filtram
`perfis."tipo"`. O nome é livre e muda por empresa. `tipo` não concede acesso:
administrador continua sendo `sistemaBase`, e o alcance da carteira,
`carteiraCompleta`.

## Pré-requisitos operacionais

- RLS é **ignorada** por superusuário, por role com atributo `BYPASSRLS` e
  também pelo **dono da tabela** (mesmo sem `BYPASSRLS`), a menos que a tabela
  tenha `FORCE ROW LEVEL SECURITY`. A API deve sempre conectar com um role de
  aplicação distinto do role que roda as migrations/dono das tabelas.
- Esse role (`plataforma_app`) é criado no bloco 2 da baseline
  `20260828220000_baseline`: `LOGIN`, `NOSUPERUSER`,
  `NOBYPASSRLS`, sem privilégio de DDL. `docker-compose.dev.yml` já usa esse
  role na `DATABASE_URL` do serviço `api` (migrations/seed continuam com o
  role dono, via serviço `db-init`). Em produção, troque a senha placeholder
  logo após o primeiro deploy — ver comentário em `docker/.env.prod.example`.

## Cobertura atual

Com RLS: `usuario_empresas`, `produtos`, `vendedores`, `clientes`,
`categorias`, `condicoes_pagamento`, `armazens`, `estoques`, `tabelas_preco`,
`tabela_preco_itens`, `notas_saida`, `notas_saida_itens`, `titulos_receber`,
`objetivos_vendedor_mes`, `objetivos_vendedor_categoria`, `oportunidades`,
`atividades`, `orcamentos`, `orcamento_itens`, `cliente_campo_config`,
`orcamento_config`, `cliente_cnaes`, `whatsapp_sessoes`, `whatsapp_contatos`,
`whatsapp_conversas`, `whatsapp_mensagens`, `whatsapp_acoes`, `notificacoes`,
`portal_cliente_credenciais`, `portal_cliente_acessos_log`, `fornecedores`, `transportadoras`, `aniversariantes` (que também aceita as empresas do mesmo grupo e o próprio usuário),
`notas_entrada`, `notas_entrada_itens`, `titulo_receber_baixas`, `produto_fichas`, `produto_ficha_trechos`,
`produto_ficha_importacoes`, `agente_anexos`, `leads`, `produto_relacionados`,
`produto_campos`, `produto_campo_valores`, `agente_ferramenta_auditoria`,
`whatsapp_recados_internos`, `whatsapp_recados_destinatarios`, `whatsapp_vinculos_funcionario`,
`empresa_horarios_atendimento`, `feriados`, `tour_execucoes`, `whatsapp_templates`,
`vendedor_regioes`, `rotas_visita`, `rotas_visita_paradas` e
`usuario_personificacao_logs`. As duas últimas
do portal cliente usam policies pré-tenant estreitas, configuradas por `withPortalCredential` e
`withPortalAudit`, além da policy normal de tenant.

`integracao_api_keys`, `acessos_log`, `sessoes` e `audit_logs` têm `empresaId`
mas estão na lista de exceções acima (não recebem RLS — as três primeiras pelo
mesmo motivo de `refresh_tokens`, `audit_logs` porque quem a lê lê todas as
empresas).

Sem RLS por serem referência global (sem coluna `empresaId`): `paises`,
`estados`, `municipios`, `ceps`, `cnaes` (além das tabelas de sistema
`modulos`/`menus`/`rotinas` e de `politica_senha`/`senha_historico` — login e
senha são globais).

Com RLS **por grupo econômico** (ver "RLS por grupo econômico" acima):
`usuarios`, `empresas`, `grupos_economicos`, `perfis` e `perfil_permissoes`.
`perfis` tem dono (migration `20260930200000_perfil_por_grupo`):
`grupoEconomicoId` nulo é perfil da plataforma (os de sistema e os modelos, que
só o administrador da plataforma altera); preenchido é perfil do grupo
econômico, que o administrador de uma empresa do grupo altera. O corte está no
banco e também em `PerfisService` e em `common/perfil/perfil-do-grupo.ts`
(atribuir perfil a usuário, comunicado ou ferramenta do agente; empresa que
muda de grupo leva os perfis). O nome
é único por dono: `(grupoEconomicoId, nome)` e, para os da plataforma, o índice
parcial `perfis_nome_plataforma_key`, que o Prisma não representa (aparece no
`migrate diff` como esperado). Busca de perfil de sistema por nome (ex.
"Administrador Empresa") filtra `grupoEconomicoId: null`, senão um grupo que
criasse um perfil com o mesmo nome seria encontrado no lugar. `termo_documentos` e `termo_aceites`
também são globais: o aceite acompanha a conta do usuário mesmo quando ela
participa de várias empresas; `empresaContextoId` é somente evidência da
sessão em que o evento ocorreu, não uma chave de isolamento tenant.
