# Runbook de operação — deploy, migrations e imports

Fonte única dos comandos operacionais deste projeto. **Antes de rodar (ou sugerir)
qualquer comando de deploy/migration/import, consulte este arquivo.** Comentários
dentro de Dockerfile/compose já se provaram desatualizados e não devem ser tratados
como verdade — se algo aqui divergir deles, este arquivo vence e o comentário deve
ser corrigido.

Cada procedimento abaixo está marcado como **[verificado]** (executado com sucesso e
com a data) ou **[a confirmar]** (ainda não validado neste ambiente).

---

## Onde os scripts moram

| Contexto | Fonte | Como executar |
|---|---|---|
| Repo/dev (bind mount) | `apps/api/prisma/*.ts` | `ts-node` — ver `scripts` do `apps/api/package.json` |
| Imagem buildada (`rcgcba-api`, `rcgcba-scripts`) | `apps/api/prisma/dist/*.js` | `node prisma/dist/<script>.js` |

O `outDir` de `prisma/tsconfig.scripts.json` é `./dist` **relativo a
`apps/api/prisma/`** — ou seja, `apps/api/prisma/dist/`, nunca `apps/api/dist/`
(esse último é o build do NestJS). `prisma/dist/` **não existe** no ambiente de dev:
ele só é gerado durante o build da imagem Docker.

> **Esse layout é frágil e há um `exclude` protegendo-o.** O `tsc` infere o
> rootDir a partir de *todos* os arquivos do programa: basta **um** script
> importar algo de `src/` para tudo sair em `prisma/dist/prisma/x.js` — inclusive
> o `seed-base.js`, que é o `CMD` da imagem `rcgcba-scripts`. Foi o que aconteceu
> ao compartilhar o gerador de demonstração, e por isso `demo-dados.ts` está no
> `exclude` do `tsconfig.scripts.json`. Antes de fazer um script daqui importar
> de fora de `prisma/`, confira onde `seed-base.js` foi parar.

## Papéis do banco (vale para todo import/migration)

- **`plataforma`** — dona das tabelas. É quem roda migrations, seed e os scripts de
  import (eles setam o tenant na mão e precisam contornar a RLS).
- **`plataforma_app`** — role de runtime da API: `NOBYPASSRLS`, sem DDL.

Usar `plataforma_app` em import/migration falha (ou, pior, apaga 0 linhas em tabela
com RLS sem erro nenhum). Ver `apps/api/prisma/migrations/README.md`.

---

## Criar uma base do zero **[verificado em 2026-08-28]**

Três passos, nesta ordem. O import do MySQL legado **não existe mais** — a base
nasce vazia e é populada por migration, seed e APIs públicas.

```bash
# 1. Estrutura: a baseline única (tabelas + role plataforma_app + RLS)
pnpm --filter @plataforma/api prisma:deploy

# 2. Conteúdo: menus, rotinas, perfis, parâmetros, empresa inicial, admin —
#    e, no fim, as referências públicas (países, UFs, municípios, CNAEs)
pnpm --filter @plataforma/api prisma:seed
```

O seed é **destrutivo**: apaga os dados de negócio antes de popular. Nunca rode
contra banco com dado real.

A carga das referências é a última etapa do seed **de propósito**: ela depende de
rede (APIs do IBGE), e uma falha ali não pode impedir o admin e a empresa de
existirem. Se cair, o seed avisa no console e o `sync:ibge` completa depois.

Números esperados numa base nova **[conferidos em 2026-09-03, cluster limpo;
contagem de perfis atualizada em 2026-09-09 com a separação Administrador da
Plataforma/Administrador Empresa/Administrativo]**:
1 empresa (situação `ativa`), 1 admin, 7 perfis, 47 rotinas, 21 parâmetros,
193 países, 27 UFs, 5.571 municípios, 1.332 CNAEs. Mais o role `whatsapp_store`
e o schema `whatsapp`, criados pela migration.

O admin do seed nasce vinculado ao perfil "Administrador da Plataforma"
(`Perfil.administraPlataforma = true`), então a administração do SaaS (menu
Plataforma) funciona sem nenhum `UPDATE` manual — isso vale para base **nova**.
Numa base que já existia antes da migration `20260909120000_perfis_admin_plataforma`,
o backfill dela já promove quem tinha o antigo `Usuario.administradorPlataforma
= true`; só precisa de intervenção manual se aquele usuário não tinha nenhum
vínculo ativo com empresa nenhuma (a migration avisa via `RAISE NOTICE`).

`ceps` nasce vazia por desenho — os CEPs entram sob demanda, pelo ViaCEP, quando
um cliente é consultado.

> **Migration que insere menu, rotina ou permissão precisa de `WHERE EXISTS`.**
> A ordem aqui é `migrate deploy` e **depois** o seed, então quando as
> migrations rodam a tabela `modulos` ainda está vazia. Um `INSERT INTO "menus"`
> direto morre na chave estrangeira e **derruba a criação da base inteira** —
> aconteceu com `20260902120000_perm_meus_atendimentos`, descoberto ao ensaiar
> este procedimento num cluster limpo. `ON CONFLICT` não cobre: ele trata chave
> duplicada, não referência ausente. Guarde o insert com
> `WHERE EXISTS (SELECT 1 FROM "modulos" WHERE "id" = '...')`; na base nova não
> há mesmo o que fazer, porque o seed monta tudo a partir do catálogo.

> **Produção:** o histórico de migrations foi consolidado numa baseline única em
> 2026-08-28. Um banco que já rodou as migrations antigas **recusa** o
> `migrate deploy` (o Prisma confere o checksum de cada uma) — precisa ser
> recriado do zero. Ver `apps/api/prisma/migrations/README.md`.

---

## Recriar o dev do zero a partir de um backup **[verificado em dev, 2026-10-08]**

Quando o Docker local é apagado inteiro (containers, volumes, imagens) e o dev
volta a partir de um backup da produção. O backup é o formato *custom* do
`pg_dump` (o arquivo começa com `PGDMP`, mesmo com extensão `.sql`), então se
restaura com `pg_restore`, não com `psql`.

```bash
# Git Bash converte /tmp num caminho do Windows — desligue antes dos docker exec
export MSYS_NO_PATHCONV=1

# 1. sobe tudo do zero: o db-init cria plataforma_comercial vazia (migrations + seed)
docker compose -f docker/docker-compose.dev.yml up -d --build

# 2. carrega o backup numa base própria
docker cp "C:\\temp\\plataforma_rcg.sql" plataforma-comercial-dev-postgres-1:/tmp/plataforma_rcg.sql
docker exec plataforma-comercial-dev-postgres-1 createdb -U plataforma -O plataforma plataforma_rcg_backup
docker exec plataforma-comercial-dev-postgres-1 pg_restore -U plataforma -d plataforma_rcg_backup \
  --no-owner --role=plataforma /tmp/plataforma_rcg.sql
```

**O `pg_restore` termina com 3 erros, esperados:** `function unaccent(unknown, text)
does not exist` nos índices `produtos_busca_trgm_idx`, `produto_fichas_busca_trgm_idx`
e `produto_campo_valores_busca_trgm_idx`. Durante o restore o `search_path` fica
vazio, e a função `sem_acento` chama `unaccent` sem schema. Os dados entram;
só os índices ficam de fora. Recrie depois, com o `search_path` normal:

```bash
docker exec plataforma-comercial-dev-postgres-1 sh -c "pg_restore -f - \
  -I produto_campo_valores_busca_trgm_idx -I produto_fichas_busca_trgm_idx -I produtos_busca_trgm_idx \
  /tmp/plataforma_rcg.sql | grep 'CREATE INDEX' | psql -U plataforma -d plataforma_rcg_backup -v ON_ERROR_STOP=1"
```

**Rode `ANALYZE` depois do restore.** O `pg_restore` não gera estatísticas, e o
autovacuum demora a gerar. Sem elas o planejador escolhe planos ruins: em
2026-10-08 a listagem da Posição de Cliente passou de 5 s, estourou o timeout da
transação do Prisma e a tela mostrou "Erro interno inesperado". O `ANALYZE` leva
segundos e não altera dados:

```bash
docker exec plataforma-comercial-dev-postgres-1 psql -U plataforma -d plataforma_comercial -c "ANALYZE"
```

Depois, siga a seção abaixo ("Base de dev a partir da cópia da produção"). Como a
`plataforma_comercial` do passo 1 só tem o seed, ela pode ser apagada (`DROP
DATABASE`) em vez de renomeada.

> **Depois do restore, nunca rode `docker compose up` sem `--no-deps`.** O
> serviço `db-init` roda `seed-base.ts` a cada `up`, e o seed **apaga os dados de
> negócio** de `plataforma_comercial`. Para religar os serviços use `docker start`
> ou `docker restart`; para recriar só a API ou o web, use
> `docker compose -f docker/docker-compose.dev.yml up -d --no-deps api web`.

## Base de dev a partir da cópia da produção **[verificado em dev, 2026-09-30]**

O Postgres de dev guarda um dump da produção como `plataforma_rcg_backup`. Para a
API de dev trabalhar com dados reais, a base `plataforma_comercial` (o nome que a
`DATABASE_URL` do container usa) é recriada como cópia dela. Assim não é preciso
mexer em `.env` nem em container. A base anterior é **renomeada, não apagada**.

```bash
docker stop plataforma-comercial-dev-api-1 plataforma-comercial-dev-web-1   # CREATE ... TEMPLATE exige zero conexões
docker exec plataforma-comercial-dev-postgres-1 psql -U plataforma -d postgres -v ON_ERROR_STOP=1 \
  -c 'ALTER DATABASE plataforma_comercial RENAME TO plataforma_comercial_antiga_AAAAMMDD' \
  -c 'CREATE DATABASE plataforma_comercial TEMPLATE plataforma_rcg_backup OWNER plataforma' \
  -c 'GRANT CONNECT ON DATABASE plataforma_comercial TO plataforma_app'
```

**O dump vem sem os GRANTs do `plataforma_app`.** Em 2026-09-30 ele tinha acesso a
0 de 137 tabelas, e a API responderia `permission denied` em tudo. Conceda como na
baseline, **menos nas `wa_*`**: na produção o armazenamento do worker do WhatsApp
mora no `public`, e a API não tem nada que ler ali.

```bash
docker exec -i plataforma-comercial-dev-postgres-1 psql -U plataforma -d plataforma_comercial -v ON_ERROR_STOP=1 <<'SQL'
DO $$
DECLARE t record;
BEGIN
  FOR t IN SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = 'public' AND c.relkind IN ('r','v','m') AND c.relname NOT LIKE 'wa\_%'
  LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO plataforma_app', t.relname);
  END LOOP;
END $$;
ALTER DEFAULT PRIVILEGES FOR ROLE plataforma IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO plataforma_app;
SQL
```

**O dump também vem sem o "modo sistema" do `plataforma_app`** (a partir da
migration `20260930240000_rls_grupo`). É uma configuração do papel **por base**
(`ALTER ROLE ... IN DATABASE`), e base nova não a herda de dump nem de
`TEMPLATE`. Sem ela, tudo o que roda sem usuário logado — **login**, refresh,
jobs, webhooks, integração por chave de API — deixa de enxergar `usuarios`,
`empresas` e `grupos_economicos`, sem erro: o login responde "credenciais
inválidas" para todo mundo. Se a migration já estava aplicada no dump (o
`migrate deploy` não a reaplica), rode, e reinicie a API:

```bash
docker exec plataforma-comercial-dev-postgres-1 psql -U plataforma -d plataforma_comercial \
  -c "ALTER ROLE plataforma_app IN DATABASE plataforma_comercial SET app.plataforma = 'on'"
```

Conferir: `psql -U plataforma_app ... -c "SHOW app.plataforma"` numa conexão nova
deve dar `on`. **[verificado em dev, 2026-09-30]** — nesta data a cópia da
produção ainda não tinha a migration, e o `migrate deploy` configurou sozinho. O
mesmo vale para restaurar a produção a partir de backup.

Depois, `migrate deploy` com a role dona, como em "Criar migration em dev". Em
seguida, `prisma generate` **dentro do container**: gerar no Windows não atualiza o
`node_modules` do container, e a API deixa de compilar. Por fim, o restart duplo
de "rota nova da API não aparece".

**Migration já aplicada à mão.** A cópia recebeu alterações manuais durante a
conferência do Dashboard, e o deploy falhou com `column ... already exists`
(P3018). O Postgres desfaz a migration inteira quando ela falha. Confira no banco
que o efeito dela já está lá, colunas **e** dados, e só então marque:

```bash
docker exec -e DATABASE_URL="postgresql://plataforma:plataforma@postgres:5432/plataforma_comercial?schema=public" \
  plataforma-comercial-dev-api-1 sh -c "cd /app/apps/api && pnpm exec prisma migrate resolve --applied <migration>"
```

Diferenças conhecidas entre a cópia e o `schema.prisma` (`migrate diff`):
- as `wa_*` e 3 índices mais uma FK criados por SQL próprio nas migrations do
  WhatsApp e do pgvector são **esperados**, porque o Prisma não os representa;
- `whatsapp_sessoes_vendedorId_fkey` é `ON DELETE RESTRICT` na produção, e o
  schema pede `SET NULL`. É uma divergência real da produção, **ainda não
  tratada**.

---

## Base de demonstração **[escrito em 2026-09-19, não rodado em ambiente]**

Os botões ficam **no detalhe da empresa**, em Administração > Empresas
(`/admin/empresas/<id>`), abaixo do formulário — a pergunta que antecede a ação
é sempre "em qual empresa?", e ali ela já está respondida pela página em que se
está.

Não há tela própria nem item de menu: `demo-dados` é uma **rotina sem tela**
(`ROTINAS_SEM_TELA` no catálogo), pendurada no menu de Empresas, que existe só
para o RBAC. É rotina separada de `empresas` de propósito — editar o cadastro da
empresa e apagar o movimento dela são estragos de ordem diferente, e quem monta
um perfil precisa poder dar um sem dar o outro.

| Operação | Permissão | Reversível? |
|---|---|---|
| Popular com dados fictícios | `demo-dados.cadastrar` | sim — roda de novo e refaz |
| Remover só os dados `DEMO-` | `demo-dados.cadastrar` | sim |
| **Limpar a base da empresa** | `demo-dados.excluir` | **não** |

### Popular

Oito meses de movimento: **seis meses fechados**, o corrente até hoje e o
seguinte inteiro (esse último para quem navegar para a frente não achar tela
vazia). Clientes com CNAE e cesta por ramo, produtos, notas com XML de NF-e,
títulos com dados de boleto, orçamentos, metas, CRM e conversas de WhatsApp.

Tudo leva o prefixo `DEMO-`. Rodar de novo apaga o conjunto anterior e cria
outro — **cadastro feito à mão não é tocado**.

### Limpar a base da empresa

Apaga **todo** o dado de negócio da empresa, inclusive o que foi digitado de
verdade. A fronteira está em `src/modules/demo/demo-limpeza.ts`, em duas listas
explícitas, e um teste (`demo-limpeza.spec.ts`) falha se alguma tabela nova com
`empresaId` ficar fora das duas.

**Preserva**, por decisão de 2026-09-19: usuários e vínculos de acesso,
parâmetros e configurações de tela, a chave de API do agente, o pareamento do
WhatsApp e a trilha de auditoria. Sem isso a empresa ficaria inutilizável
depois da limpeza — e uma operação destrutiva que apaga o próprio registro é o
oposto do que a auditoria existe para fazer.

**A confirmação é digitada, não clicada:** a API exige a razão social exata em
`confirmacao` e recusa qualquer outra coisa. Um "tem certeza?" com dois botões é
respondido no automático; o erro caro aqui é estar na empresa errada sem
perceber.

### Por que a tela pode fazer isso sem a role dona — e o que a RLS *não* garante

O gerador e a limpeza rodam dentro de `withTenant`, então valem as policies de
RLS. Elas são `USING ("empresaId" = current_setting('app.current_empresa_id',
true))` e **não** declaram `WITH CHECK` — o Postgres então reaproveita o `USING`
na checagem de INSERT, e o mesmo recorte passa a valer para ler, gravar e
apagar. A role `plataforma_app` tem `SELECT, INSERT, UPDATE, DELETE` em todas as
tabelas (bloco 2 da baseline) e nenhum privilégio que contorne RLS, então cada
`deleteMany` alcança uma empresa só.

> **Cuidado com a conclusão fácil aqui.** A RLS escopa para o `empresaId` que o
> código define: ela protege contra **esquecer um filtro**, não contra **passar
> o id errado de propósito**. Como estas rotas recebem a empresa pela URL
> (`/empresas/:empresaId/demo/...`), quem decide o alcance é
> `DemoService.garantirAlcance` — administrador da plataforma alcança todas, os
> demais só as empresas a que estão vinculados, mesmo recorte de
> `EmpresasService.findAll`. Sem essa checagem bastaria trocar o id na
> requisição.

O script de linha de comando é o outro extremo: roda com a role dona
(`plataforma`), **fora** do `withTenant` e portanto sem RLS nenhuma — lá quem
garante o recorte é só o `empresaId` que ele passa. Mesma geração, três
garantias diferentes conforme o caminho.

### Linha de comando (dev)

```bash
# a empresa mais antiga — numa base do seed-base.ts é a única que existe
pnpm --filter @plataforma/api demo:dados

# alvo explícito: aceita nome, CNPJ ou id
pnpm --filter @plataforma/api demo:dados -- --empresa=BJSoftware

# remove o conjunto DEMO- e não recria
pnpm --filter @plataforma/api demo:dados -- --limpar
```

Com duas empresas casando com o `--empresa=`, o script **recusa** e lista as
candidatas em vez de escolher: popular a empresa errada com dado fictício é um
estrago que só aparece na frente do cliente.

> **`demo-dados.ts` está fora do build da imagem** (`exclude` em
> `prisma/tsconfig.scripts.json`), e isso não é descuido. Ele importa o gerador
> de `src/` — o que basta para o `tsc` subir o rootDir inferido e mover **todos**
> os scripts de `prisma/dist/x.js` para `prisma/dist/prisma/x.js`, inclusive o
> `seed-base.js`, que é o `CMD` da imagem `rcgcba-scripts`. Em produção o
> caminho é a tela; em dev, `ts-node`, que não depende deste build.

### Para a tela aparecer numa base que já existe

Três passos, nesta ordem — e nenhum deles é opcional:

```bash
# 1. rotina (sem menu) e a permissão para os perfis de administrador
pnpm --filter @plataforma/api prisma:deploy   # migration 20260919120000_perm_demo_dados

# 2. alinha o catálogo (idempotente: não deve achar nada a fazer, depois do passo 1)
#    ver a seção "Menu, rotina ou módulo novo"

# 3. reiniciar a API — a rota /demo é nova
#    ver "Armadilha: rota nova da API não aparece depois de um docker restart"
```

**Por que a migration, se estrutura mora no catálogo:** `sincronizar-catalogo`
cria a rotina, mas **não concede permissão a perfil** — permissão gravada é
configuração do cliente. Sem a migration a rotina nasceria sem ninguém podendo
usá-la, nem o administrador, até alguém marcá-la à mão em Perfis. Por isso a
migration cria a rotina (mesmo id e código do catálogo,
`ON CONFLICT DO NOTHING`) e só então concede — o modelo é
`20260902120000_perm_meus_atendimentos`.

Ela **não** cria menu: `demo-dados` é rotina sem tela, e o `WHERE EXISTS` guarda
contra `seed-menu-empresas` em vez de contra o módulo. Numa base nova, `menus`
ainda está vazia quando as migrations rodam, e sem esse guarda o INSERT morreria
em `rotinas_menuId_fkey` levando o deploy inteiro junto.

**Quem nasce com acesso:** só `Administrador da Plataforma` e
`Administrador Empresa` (e o nome antigo `Administrador`, para bases anteriores
à separação dos perfis). **Diretor fica de fora** — quem quiser dar a mais
gente marca na tela de Perfis, e `demo-dados.excluir` apaga o cadastro real da
empresa, então é decisão para se tomar olhando.

Base nova não precisa de nada disso: o `seed-base.ts` aplica o catálogo e concede
todas as ações aos dois perfis de administrador.

---

## Sync das referências públicas (IBGE) **[verificado em 2026-08-14]**

O seed já faz esta carga (ver acima). Este script existe para **ressincronizar**
uma base que já roda — quando o IBGE publica município novo, ou para completar
uma base cujo seed rodou sem rede.

`prisma/sync-ibge.ts` popula países, estados, municípios e **CNAEs** (subclasses)
a partir das APIs abertas do IBGE. Idempotente e reexecutável; roda com a **role dona**
(faz DDL nenhum, mas escreve em tabelas de referência).

```bash
docker exec \
  -e DATABASE_URL="postgresql://plataforma:plataforma@postgres:5432/plataforma_comercial?schema=public" \
  plataforma-comercial-dev-api-1 \
  sh -c "cd /app/apps/api && pnpm exec ts-node prisma/sync-ibge.ts"
```

Saída esperada na primeira execução (base vinda do legado):

```
Estados: 27 sincronizados.
Municípios: 5210 atualizados, 361 com código IBGE corrigido, 0 criados.
CNAEs: 1332 subclasses sincronizadas.
```

Numa reexecução, "código IBGE corrigido" e "criados" vão a zero — se não forem, algo
mudou na fonte.

> **Por que existe "código IBGE corrigido":** o `codigo_ibge` que veio do ERP é
> inconfiável (os municípios de SP estavam gravados como `34xxxxx` quando o oficial
> começa em `35`). O script casa por código **e** por nome+UF; casar só por código
> duplicaria 361 cidades já referenciadas por CEPs e clientes.

É pré-requisito do CNAE do cliente (`cliente_cnaes`) e, portanto, da consulta de CNPJ:
sem a referência carregada, os CNAEs voltam da Receita sem `cnaeId` e não podem ser
vinculados.

### Quando rodar

Como **passo de deploy**, uma vez após publicar a imagem — **não** no boot do
container. Dois motivos concretos:

- Leva **~39 s** (medido em 2026-08-14: 5.571 municípios + 1.332 CNAEs). Isso
  entraria no tempo de subida de todo container.
- O `CMD` da imagem encadeia com `&&` (`migrate deploy && node dist/main.js`).
  Um IBGE fora do ar derrubaria a subida da API inteira por causa de uma tabela
  de referência que muda de anos em anos.

Se um dia fizer sentido automatizar no boot, tem de ser tolerante a falha —
algo como `(node prisma/dist/sync-ibge.js || echo 'sync falhou, seguindo')` —
nunca no encadeamento rígido.

Na imagem buildada o script já está compilado: `node prisma/dist/sync-ibge.js`
(a partir de `/app/apps/api`).

### VPS **[a confirmar]**

> **PENDENTE:** registrar o comando exato na VPS (container e `DATABASE_URL`).
> Enquanto isso, **pergunte** em vez de montar um comando novo.

---

## Carga do CNAE dos clientes (MinhaReceita) **[verificado em 2026-08-14]**

`prisma/enrich-cnae.ts` consulta o CNPJ de cada cliente na base pública da
Receita e grava **apenas os CNAEs** (`cliente_cnaes`).

```bash
docker exec \
  -e DATABASE_URL="postgresql://plataforma:plataforma@postgres:5432/plataforma_comercial?schema=public" \
  plataforma-comercial-dev-api-1 \
  sh -c "cd /app/apps/api && pnpm exec ts-node prisma/enrich-cnae.ts --intervalo=900"
```

Opções: `--empresa=rcg` (padrão), `--todos` (inclui inativos), `--refazer`
(reconsulta quem já tem CNAE), `--limite=N` (amostra), `--intervalo=ms`
(cortesia com o serviço público, padrão 1000).

**Não altera nenhum campo do cadastro** — de propósito. A fila de aprovação
(`cliente_alteracoes`) cobre os campos do cliente, então um lote que mexesse
neles abriria centenas de solicitações de uma vez. Divergência de endereço/razão
social continua sendo tratada cliente a cliente pelo botão "Consultar CNPJ".

É **retomável**: quem já tem CNAE é pulado, então uma interrupção no meio não
obriga a refazer tudo (nem a bater de novo no serviço público). Pré-requisito:
`sync:ibge` rodado — sem a referência não há a que vincular, e o script recusa
começar.

Escala da base atual: 6.626 clientes, dos quais **817** são jurídica + ativa +
CNPJ válido (o alvo padrão). A ~1 req/s, cerca de 15 minutos.

---

## pgvector: exigência do servidor de banco **[verificado em dev, 2026-09-05]**

A busca de produto do pré-atendimento guarda os trechos das fichas técnicas
como vetores, e isso exige a extensão **`vector` (pgvector) disponível no
servidor de banco** — não basta a aplicação querer.

**Antes de rodar as migrations em produção**, confira:

```bash
psql -U plataforma -d plataforma_comercial -c "select name, default_version from pg_available_extensions where name='vector';"
```

**Sem a extensão o deploy não quebra.** A migration tenta criar, avisa e segue:
a tabela de trechos nasce sem a coluna de vetor, o corte das fichas em pedaços
continua valendo e a busca fica só por texto. Impor a extensão derrubaria o
deploy inteiro por uma funcionalidade que sabe degradar.

Para ter a busca semântica, o que fazer depende do servidor:

| Situação | Caminho |
|---|---|
| Banco em container que você controla | trocar a imagem por `pgvector/pgvector:pg16` (mesma major, o volume continua servindo) |
| Banco gerenciado (RDS, DigitalOcean, Supabase) | pgvector costuma estar na lista de extensões; habilitar pelo painel |
| Postgres do sistema, compilado | instalar o pacote (`postgresql-16-pgvector` no Debian/Ubuntu) e reiniciar |

### Habilitar depois, num banco que já subiu sem a extensão

Migration roda uma vez, então instalar a extensão mais tarde não faz a coluna
aparecer sozinha. A sequência é:

1. instalar a extensão no servidor (tabela acima);
2. rodar `docs/sql/habilitar-pgvector-fichas.sql` **com a role dona**
   (`plataforma`) — cria a coluna e o índice, e é idempotente;
3. configurar o gerador de embeddings em Administração > Agente IA;
4. `POST /produto-fichas-importacao/vetorizar` até devolver `0`.

O passo 4 **não relê PDF nenhum**: o texto dos trechos já está gravado desde a
importação. A API detecta a coluna sozinha — o resultado negativo fica em cache
por cinco minutos, então não é preciso reiniciar.

Em **dev** isso já está resolvido: o `docker-compose.dev.yml` usa
`pgvector/pgvector:pg16`. A troca da imagem oficial para essa foi feita com o
volume existente e **não** recriou o banco — mesma major version. O Postgres
pode avisar de versão de collation na primeira subida (a imagem é Debian, a
anterior era Alpine); é aviso, não erro.

### O gerador de embeddings: Ollama local **[verificado em dev, 2026-09-05]**

A extensão guarda o vetor; quem **gera** o vetor é um serviço à parte. A escolha
foi **Ollama rodando na própria VPS** com `nomic-embed-text`: sem chave, sem
custo por chamada, sem limite de taxa na carga das fichas, e o texto não sai da
infra. Custa memória — reserve ~1,5 GB para o container.

O serviço está na stack auxiliar `docker/stack.servicos.prod.yml`, junto do
Evolution GO, como **opcional**: não subi-lo apenas deixa a busca semântica
desligada. A stack principal `docker/stack.rcgcba.prod.yml` contém API e web.
Ambas usam a rede externa `network_public`, mantendo os aliases
`rcgcba-ollama`, `rcgcba-evolution-go` e `rcgcba-api` para comunicação.

**Rede da VPS desde 2026-10-09: `RCGNet`** (confirmado pelos stacks da VPS
mostrados pelo usuário). Postgres (`pgvector/pgvector:pg16`, com pgAdmin em
`pga.rcgdist.com.br`), Redis, Evolution GO, Traefik, API e web estão todos nela. O parágrafo
acima, sobre `network_public`, é da instalação anterior. **[a confirmar]** a
rede do Ollama.

**Host do banco e do Redis nas URLs:** prefira o nome completo do serviço no
Swarm (o Postgres é `postgres_postgres`, o mesmo que o Evolution GO já usa;
o Redis, `<stack>_redis`, veja com `docker service ls`) ao
nome curto. O nome curto (`postgres`, `redis`) vale para a rede inteira, e se
outra stack na `RCGNet` tiver um serviço com o mesmo nome, ele aponta para os
dois. Em 2026-10-09 o boot da API falhou com `P1001: Can't reach database
server at postgres:5432` com API e Postgres na mesma rede. **[causa a
confirmar]** — a suspeita é esse nome ambíguo.

No Portainer, crie a stack auxiliar como `rcgcba-servicos`, usando
`docker/.env.servicos.prod.example` como referência das variáveis.
**[a confirmar na VPS]** Se esses serviços já estiverem na stack principal,
remova-os dela antes de subir a auxiliar para evitar sessões e aliases duplicados.
Preserve o banco e a chave do Evolution GO. Para reutilizar modelos já baixados,
configure o volume da stack auxiliar como externo, com o nome real do volume
existente (confira em Volumes no Portainer):

```yaml
volumes:
  ollama_models:
    external: true
    name: NOME_REAL_DO_VOLUME_EXISTENTE
```

Em uma instalação nova, mantenha o volume padrão do YAML e baixe o modelo abaixo.

**O modelo não vem na imagem.** Depois do primeiro deploy do serviço:

```bash
docker exec <container-ollama> ollama pull nomic-embed-text
```

São ~275 MB, e o volume `ollama_models` os preserva entre redeploys. Sem esse
passo o serviço sobe e responde erro a cada pedido de embedding.

Depois, em **Administração > Agente IA**, os campos de embedding:

| Campo | Valor |
|---|---|
| URL | `http://rcgcba-ollama:11434/v1` (o alias do stack) |
| Modelo | `nomic-embed-text` |
| Chave | vazio — o Ollama local não pede autenticação |

> **A dimensão é casada com o modelo.** A coluna é `vector(768)`, que é a do
> `nomic-embed-text`. Trocar para um modelo de outra dimensão (o
> `text-embedding-3-small` da OpenAI tem 1536) exige recriar a coluna, o índice
> e **reprocessar todos os vetores** — a API recusa gravar vetor de tamanho
> diferente em vez de misturar o que não se compara.

Sem nada disso configurado nada quebra: os trechos ficam sem vetor e a busca
lexical atende sozinha. Ao configurar depois, `POST
/produto-fichas-importacao/vetorizar` preenche o que faltou, 200 por chamada,
sem reler PDF nenhum — o texto já está gravado desde a importação.

## Migrations em produção

A imagem de produção da API aplica as migrations pendentes no boot:

```dockerfile
CMD ["sh", "-c", "DATABASE_URL=\"${MIGRATION_DATABASE_URL:-$DATABASE_URL}\" pnpm exec prisma migrate deploy && node dist/main.js"]
```

Ou seja: publicar a imagem + redeploy no Portainer já aplica. O `migrate deploy`
usa a `MIGRATION_DATABASE_URL` (role dona) e a API, a `DATABASE_URL`
(`plataforma_app`). **Sem a `MIGRATION_DATABASE_URL`, migra com a
`DATABASE_URL`**: com `plataforma_app` o `migrate deploy` falha e, por causa do
`&&`, o container não sobe. Para aplicar à parte com a role dona:

```bash
docker exec -e DATABASE_URL="postgresql://plataforma:SENHA@HOST:5432/BANCO?schema=public" \
  <container-api> sh -c "cd /app/apps/api && pnpm exec prisma migrate deploy"
```

### Dependência nova (pacote no `package.json`) em dev **[verificado em 2026-10-13]**

Os contêineres guardam o `node_modules` em volumes próprios (`node_modules`,
`api_node_modules`…), separados do host. Depois de adicionar um pacote e
atualizar o `pnpm-lock.yaml`, quem instala nos volumes é o serviço `deps` do
compose:

```bash
docker compose -f docker/docker-compose.dev.yml up --no-deps deps
```

Depois, `prisma generate` dentro do contêiner da API se o schema mudou, e
`docker compose -f docker/docker-compose.dev.yml up -d --no-deps api` (recria a
API, inclusive com variável de ambiente nova). Conferir no log que as rotas
novas foram mapeadas — ver "rota nova da API não aparece".

### Criar migration em dev

`prisma migrate dev` pede reset do banco quando detecta drift, e não roda
não-interativamente. O caminho seguro, sem perder dados:

```bash
# 1. gera o SQL do diff
docker exec plataforma-comercial-dev-api-1 sh -c \
  "cd /app/apps/api && pnpm exec prisma migrate diff \
   --from-url \"postgresql://plataforma:plataforma@postgres:5432/plataforma_comercial?schema=public\" \
   --to-schema-datamodel ./prisma/schema.prisma --script"

# 2. cria a pasta prisma/migrations/<timestamp>_<nome>/migration.sql com esse SQL
#    (timestamp: docker exec ... date -u +%Y%m%d%H%M%S)

# 3. aplica com a role dona
docker exec -e DATABASE_URL="postgresql://plataforma:plataforma@postgres:5432/plataforma_comercial?schema=public" \
  plataforma-comercial-dev-api-1 sh -c "cd /app/apps/api && pnpm exec prisma migrate deploy"

# 4. regera o client DENTRO do container e reinicia a API
docker exec plataforma-comercial-dev-api-1 sh -c "cd /app/apps/api && pnpm exec prisma generate"
docker restart plataforma-comercial-dev-api-1
```

Sem o passo 4 a API não compila (`Property 'xxx' does not exist on type
'TransactionClient'`): o `node_modules` do container é volume próprio, e o
client gerado no Windows não chega lá **[verificado em dev, 2026-12-11]**.

Tabela nova com `empresaId` **precisa** de RLS na mesma migration — ver
`apps/api/prisma/migrations/README.md`.

### Dependência nova no container de dev da API **[verificado em dev, 2026-12-02]**

O container monta o repositório inteiro do Windows, mas só tem volume próprio
para `node_modules` da raiz, de `apps/api` e de `packages/contracts`. Um
`pnpm install` **dentro** dele reescreve os links de `apps/web`,
`apps/portal-cliente` e `apps/whatsapp-worker` no disco do Windows em formato
Linux — o Windows não os segue (`EACCES`, `Cannot find module ...next`). Depois
de mudar pacotes:

```bash
# no container (o node_modules dele é volume próprio)
docker exec plataforma-comercial-dev-api-1 sh -c "cd /app && pnpm install --frozen-lockfile"
```

e, no host, refazer os links dos outros apps (o pnpm acha que está em dia e
não refaz sozinho):

```powershell
foreach($p in "apps\web\node_modules","apps\portal-cliente\node_modules","apps\whatsapp-worker\node_modules"){ cmd /c rmdir /s /q $p }
Remove-Item node_modules\.pnpm-workspace-state.json -Force
npx pnpm@10 install --frozen-lockfile
pnpm --filter @plataforma/api exec prisma generate
```

### Menu, rotina ou módulo novo: `sincronizar-catalogo` **[verificado em dev, 2026-08-26]**

Estrutura de navegação **não** entra por migration: ela mora em
`apps/api/prisma/catalogo-sistema.ts`, que é a definição única — o mesmo arquivo
que o `seed-base.ts` aplica ao criar uma base do zero. Editou o catálogo, rode:

```bash
docker exec -e DATABASE_URL="postgresql://plataforma:plataforma@postgres:5432/plataforma_comercial?schema=public" \
  plataforma-comercial-dev-api-1 sh -c "cd /app/apps/api && pnpm exec ts-node prisma/sincronizar-catalogo.ts"
```

Saída esperada quando não há nada a fazer: `Nada a fazer: a base já estava em dia
com o catálogo.`

**A saída só conta o que foi criado.** Atualização de nome, rota, ícone, ordem
ou módulo de um menu que já existe sai com a mesma mensagem "Nada a fazer", e
foi aplicada. Para conferir uma mudança, olhe no banco, ex.:
`SELECT rota, "moduloId" FROM menus WHERE id = '<id do catálogo>'`
**[verificado em dev, 2026-10-09** — Equipamentos de Comodato, de Cadastros
para o Gerencial**]**.

**Na produção** **[montado em 2026-12-18 pelo padrão verificado do seed
(`node prisma/dist/<script>.js` dentro do container da API, com a role dona);
confirmar na primeira execução]**: a imagem da API já traz o script compilado.
Rodar na VPS, por SSH, depois do deploy. A URL da role dona sai da própria
`MIGRATION_DATABASE_URL` do serviço, sem digitar a senha:

```bash
API=$(docker ps --filter name=crm_api --format "{{.Names}}" | head -1)
URL=$(docker exec $API printenv MIGRATION_DATABASE_URL)
docker exec -e DATABASE_URL="$URL" $API sh -c "cd /app/apps/api && node prisma/dist/sincronizar-catalogo.js"
```

Pelo **console do container no Portainer** (Containers → `crm_api...` →
Console, já abre em `/app/apps/api`), uma linha só:

```sh
DATABASE_URL="$MIGRATION_DATABASE_URL" node prisma/dist/sincronizar-catalogo.js
```

Se `URL` vier vazia, a stack não tem a `MIGRATION_DATABASE_URL`: usar
`postgresql://plataforma:SENHA_DONA@postgres_postgres:5432/plataforma_rcg?schema=public`.
Depois, recarregar a página (F5) para o menu novo aparecer.

Precisa da role dona (`plataforma`), como as migrations. É idempotente e **não
apaga nada**: cria o que falta e atualiza nome/rota/ícone/ordem e o
**módulo** do menu — mover um item de módulo no catálogo (como o "Recado para a
equipe", que saiu do Comercial para o Gerencial em 2026-09-08) é exatamente isto,
sem migration. Em
produção, roda **depois** do `migrate deploy`.

Por que existia divergência antes: isto vivia duas vezes — nos arrays do seed e
em `INSERT` espalhados por 17 migrations. Como o seed é destrutivo e nunca roda
contra dado real, só as migrations chegavam em produção, e as duas listas
divergiram três vezes (auditoria de 2026-08-25).

**Nem incluir menu novo no plano.** Plano que lista menu a menu esconde do
menu — até do administrador — o que não está na lista (aconteceu em 18/12/2026
com Documentos Fiscais e Entregas e Fretes). Menu novo precisa de uma migration
que o inclua em `plano_menus` junto com uma tela vizinha, como
`20261218180000_plano_menus_config_admin`. **Padrão (usuário, 18/12/2026):** tela
nova já sai liberada assim, e com as 9 ações para o perfil de Administradores
(`sistemaBase`, modelo `20261218190000_perm_config_admin`); só fica fora do plano, para marcar em
Plataforma > Planos, quando o usuário pedir.

**O que ele não faz:** conceder permissão a perfil. Permissão gravada é
configuração do cliente — o administrador pode ter desmarcado algo de propósito,
e recolocá-la a cada deploy desfaria a decisão dele. Conceder acesso numa base
existente continua sendo uma migration escrita para aquela decisão (modelo:
`20260825220000_perm_whatsapp_supervisor_gerente`). A única permissão que o
script **retira** é a do perfil Diretor sobre rotinas de Administração, que é
correção de segurança — ver o cabeçalho do catálogo.

A ordem dos itens no menu é a **posição no array** `MENUS`: mover uma entrada ali
move o item na tela.

**Grupo de menu** (17/12/2026): `MENU_GRUPOS` define menus sem rota e sem rotina
que só reúnem outros; o item entra no grupo pelo `grupoId`. O script regrava o
grupo dos itens que têm `grupoId`; o submenu montado pela tela com um item sem
`grupoId` é preservado. Para conferir:
`SELECT nome, "menuPaiId" FROM menus WHERE "menuPaiId" IS NOT NULL ORDER BY ordem`.

**O catálogo vence a tela de Estrutura de Menu** (Administração → Estrutura de
Menu). Desde 2026-09-22 essa tela move menu entre módulos, reordena, renomeia e
liga/desliga. Para um menu que **está no catálogo**, tudo isso vale até o
próximo `sincronizar-catalogo`, que regrava nome, ícone, rota, ordem e
`moduloId` a partir do arquivo. Sobrevivem: o que a tela criou do zero e os
campos que o script não toca — entre eles o `ativo` (o liga/desliga de módulo,
menu e rotina) e as rotinas, cujo upsert é `update: {}`. Mudança de organização
que precisa durar entra no `catalogo-sistema.ts`.

**Celular:** o script regrava também o `disponivelTelaPequena` de módulo e de menu
(o de módulo desde 2026-11-10). E o catálogo é o **teto**: a marcação por empresa
(interruptor *Celular* na Estrutura) só tira do celular, nunca põe o que o
catálogo deixou fora. É assim que o módulo **Administração** fica fora do celular
em todas as empresas (decisão de 2026-11-10) — o interruptor dele aparece
travado. **[verificado em dev, 2026-11-10]**

**Migration que concede permissão:** filtre por `perfis."sistemaBase" = true`, e
não pelo nome do perfil — ver "Migration que concede permissão" em
`apps/api/prisma/migrations/README.md`. O molde antigo, que casava
`nome = 'Administrador'`, não concede nada nesta plataforma.

**Rotina nova que precisa nascer permitida** (o caso de `meus-atendimentos`, em
2026-09-02): a permissão continua sendo de migration, mas ela roda **antes** do
`sincronizar-catalogo` — e não acharia a rotina, que ainda não existe. Nesse
caso a migration cria o menu e a rotina (mesmos ids e código do catálogo,
`ON CONFLICT DO NOTHING`) e só então concede. Os dois lados são idempotentes,
então o script depois não encontra nada a fazer. Modelo:
`20260902120000_perm_meus_atendimentos`.

---

## Carga de objetivos (metas) a partir do portal antigo **[arquivo gerado e validado em 2026-10-09; upload na produção a confirmar]**

Objetivos **não têm origem no Protheus** (ver `docs/integracao/advpl/PLANO.md`):
a carga inicial por SQL não os gera. As metas vêm do portal antigo
(`rcgdistc_portal`, MySQL), exportadas pelo phpMyAdmin com as tabelas
`vendedor`, `meta_vendedor_mes` e `meta_vendedor_categoria` (as três no mesmo
`.sql`; `categoria` e `sub_categoria` podem vir junto, não são lidas).

```bash
# só analisa: quantas metas, período, vendedores e categorias usados
node docs/integracao/portal-antigo/converter-metas.js "<dump.sql>"

# gera o arquivo de carga; período opcional (AAAA-MM), inclusivo
node docs/integracao/portal-antigo/converter-metas.js "<dump.sql>" objetivos-carga.json [desde] [ate]
```

Regras do conversor (decididas com o usuário em 2026-10-09):
- meta ou divisão por categoria com `dt_delete` fica de fora;
- mais de uma meta para o mesmo vendedor/mês: fica a alterada por último;
- `vendedorChave` = `-` + `vendedor.cod_erp`, `categoriaChave` = `-` + `cod_erp`
  da categoria (filial em branco, como a base grava); chave da meta
  `-<vendedor>-<AAAA>-<MM>` — reenviar atualiza, não duplica.

Antes de subir, confira que **vendedores e categorias já estão na base**: meta
de vendedor desconhecido é recusada. Subir em **Administração → Integração →
Upload**, com a chave de API da empresa, e **Processar**. Conferir em
Gerencial → Objetivos. O dump de 09/10/2026 deu 329 metas (07/2022 a 09/2026),
25 vendedores — todos existentes na cópia da produção.

## Carga inicial da integração por SQL **[escrito em 2026-09-28, não rodado]**

Gera os arquivos JSON da carga inicial direto do SQL Server do Protheus, um
por entidade (notas e títulos, um por ano), sem passar pela fila. Só gera os
arquivos: não envia e não altera nada na base do Protheus. Instalação e uso em
[`docs/integracao/sql/README.md`](integracao/sql/README.md).

## Publicar imagens

`publish.ps1` (raiz) builda e **publica no Docker Hub** as **duas** imagens
(`bjsoftware/plataforma-api` e `-web`) nos dois nomes, o novo e o antigo
(`rcgcba-*`), cada um com a tag `latest` e uma tag de versão
(`yyyy.MM.dd-HHmm`), depois é preciso redeploy no Portainer. `-Target scripts`
publica a imagem de seed/migrations (`plataforma-scripts`). A stack lê `API_IMAGE` e
`WEB_IMAGE`; sem elas usa o nome antigo `:latest`. Voltar versão = definir a variável
com a tag anterior. Os repositórios são **públicos** (decisão de 28/10/2026).

**Versão e histórico de versões (desde 02/12/2026).** A tag de versão também vai
para o web (`NEXT_PUBLIC_APP_VERSION`) e aparece no menu da conta e em Ajuda >
Sobre. Com alvo `all`, `api` ou `web` (sem `-BuildOnly`), o script troca o bloco
`versao: "a-publicar"` de `apps/web/src/lib/historico-versoes.ts` pela tag antes
do build e, **se a publicação terminar**, faz sozinho o commit
`Notas da versao <tag>` (só desse arquivo; não faz push). Se falhar, o arquivo
volta a `a-publicar`. Por isso, antes de publicar, as notas pendentes devem estar
escritas e o arquivo sem alterações de outra natureza.

O script publica cada imagem **antes** de buildar a próxima — um erro no meio
deixa o conjunto desalinhado em produção. Rode os builds antes para pegar erros:

```bash
docker exec plataforma-comercial-dev-web-1 sh -c "cd /app/apps/web && pnpm exec next build"
docker exec plataforma-comercial-dev-api-1 sh -c "cd /app/apps/api && pnpm exec nest build"
```

Com os containers de dev **parados** (só a infra de pé), o mesmo type-check sai
do build da imagem, sem publicar nada **[verificado em 2026-08-26]**:

```bash
docker build -f docker/web.Dockerfile -t rcgcba-web:check .
docker build -f docker/api.Dockerfile -t rcgcba-api:check .
```

**Tempo de publicação (medido em 2026-12-16).** O que mais pesava era o envio das
dependências da API: um pedaço único de 132 MB (comprimido), refeito e reenviado
a cada migration (~7 min) e que não passava em rede ruim. Agora:

- as dependências só mudam com `package.json` ou o lockfile, e vão em 8 partes de
  até 21 MB; a que já subiu não se repete, nem com o cache de build perdido (os
  arquivos têm data zerada, e a camada sai idêntica);
- saíram da imagem mapas, tipos, motores Prisma de outros bancos e a libvips de
  glibc. **Se um pacote falhar só na imagem por arquivo ausente, olhar primeiro a
  etapa `deps` do `docker/api.Dockerfile`**;
- migration que muda o schema reenvia ~7 MB (sem comprimir);
- no web, as dependências têm camada própria e o cache do Next fica entre um build
  e outro (144 s → 52 s quando quase nada mudou).

`-NoCache` e `docker builder prune` deixam o próximo **build** lento de novo, não o
envio. Envio lento ou caindo: conferir antes a rede do computador (`ping` no
roteador deve dar poucos ms; no Wi-Fi de 2,4 GHz já deu 200 ms) e preferir cabo ou
5 GHz.

**Envio que cai no meio** (`use of closed network connection` e parecidos): o
script tenta 4 vezes cada imagem; as camadas que já subiram não sobem de novo. Se
ainda assim parar no web com a API já publicada, rodar
`.\publish.ps1 -Target web`, que não refaz a API.

**Push falhando com `failed to fetch oauth token ... auth.docker.io/token ...
timeout awaiting response headers`** **[visto em 2026-10-09]**. Rede/Docker Hub
instável no momento do push, não a imagem: o build da API já tinha terminado.
Como o script faz build e push imagem por imagem, ele para no `push de API` e o
web nem é construído. Retomar sem refazer o build da API:

```powershell
docker push bjsoftware/rcgcba-api:latest
.\publish.ps1 -Target web
```

Se repetir sempre, suspeitar do Kaspersky interceptando o Docker Desktop (o
script só trata o certificado dele para o npm). **[causa a confirmar]**

**Push falhando com `image ... was found but does not provide any platform`**
**[verificado em 2026-09-30, Docker Desktop 29.6.1]**. O build passa e as camadas
sobem, mas o manifesto não: o armazenamento containerd do Docker Desktop monta um
índice com atestado que o `docker push` não consegue enviar. O script para no
`push de API` e o web/worker nem são enviados. Contorno, imagem por imagem:

```powershell
.\publish.ps1 -Target web -BuildOnly          # builda sem enviar (idem api/worker)
docker push --platform linux/amd64 bjsoftware/rcgcba-web:latest
```

`--platform` envia o manifesto de plataforma única (sem o atestado de proveniência,
que a produção não usa). Confira o `latest: digest: ...` de cada uma antes do
redeploy.

O estágio de build roda `next build` / `nest build` (e compila
`@plataforma/contracts` antes), então um erro de tipo derruba o `docker build`
com o mesmo log. Não existe toolchain Node utilizável no Windows fora dos
containers: os `node_modules/` do repositório são links para `/app/...` de
dentro da imagem, e `pnpm` não está no PATH do host.

---

## Imagem única e um domínio por cliente **[escrito em 2026-10-27, não rodado na VPS]**

A plataforma atende vários clientes (RCG e CBA são os primeiros). **Há uma imagem
de web e uma de API para todos**; o que muda por cliente fica na stack.

**Como funciona.** O web é compilado com `NEXT_PUBLIC_API_URL=/api/v1`
(relativo): o navegador chama a API **no mesmo endereço em que abriu o sistema**
(`crm.<cliente>/api/v1/...`). O Traefik manda `/api` e `/uploads` de cada domínio
de cliente para o serviço da API, e o resto para o web. Consequências:

- Imagem sem nada de cliente dentro: **cliente novo é configuração, não build**.
- O cookie de sessão é "da casa" em todos os domínios (necessário para tirar o
  refresh token do `localStorage`, achado SEC-11 da auditoria de 27/10/2026).
  Com a API em outro site (`api.rcgdist.com.br` para quem entra por
  `crm.cbadist.com.br`), o navegador trata o cookie como de terceiros e o
  bloqueia (Safari, Firefox).
- `api.rcgdist.com.br` **continua existindo**: webhooks (Evolution GO) e quem
  integra por ele (ERP).

### Convenções de nomes e valores por cliente **[decididas em 2026-10-27]**

| Variável / campo | Convenção | Exemplo |
|---|---|---|
| `EMPRESA_ALIAS` (e o `alias` da empresa na plataforma) | **Só minúsculas**, letras, números e hífen (`^[a-z0-9-]+$`, 2 a 40). É o mesmo valor nos dois lados. | `rcg`, `cba`, `minha-empresa` |
| `WEB_HOST` | Só o domínio: **sem** `https://`, **sem** barra no fim, sem espaço | `crm.rcgdist.com.br` |
| `API_HOST` | Idem | `api.rcgdist.com.br` |
| `WEB_URL` e `CORS_ORIGIN` | Endereço **completo**: `https://<WEB_HOST>`, sem barra no fim | `https://crm.rcgdist.com.br` |
| `API_ALIAS` / `WEB_ALIAS` (opcionais) | Minúsculas e hífen; **únicos** na `RCGNet` | `api-rcg`, `web-rcg` |

Por quê:

- **Alias em minúsculas.** O alias é gravado em minúsculas no cadastro da empresa
  (o contrato recusa maiúscula) e entra no `/login?empresa=<alias>` e nos nomes
  dos roteadores do Traefik. O login só passou a ignorar maiúsculas em
  27/10/2026 (commit `ef157ed2`); **antes disso `RCG` não casava com `rcg`** e dava
  "Você não tem acesso a esta empresa". A convenção continua valendo: minúsculas
  evitam a surpresa e mantêm um valor só nos dois lados.
- **`WEB_HOST`/`API_HOST` sem esquema.** A stack monta ``Host(`${WEB_HOST}`)`` e
  `https://${WEB_HOST}`; um `https://` a mais gera `https://https://...` e o Traefik
  recebe um Host inválido (nada responde).
- **Nada de cliente no código nem na imagem.** Domínio, alias, marca e e-mail de
  exemplo vivem na configuração do stack, nunca no código, no seed ou na imagem.

**Cliente novo — o que fazer** (nada de build novo, nada para editar no `.yml`):

A stack (`docker/stack.rcgcba.prod.yml`) **não tem domínio, marca nem alias
escritos**: tudo vem de variáveis do stack no Portainer. Um cliente novo é um
**stack novo, criado com o mesmo `.yml`** e variáveis próprias:

1. DNS: `crm.<cliente>` e `api.<cliente>` apontando para a VPS.
2. Portainer → Add stack, colando o `.yml` inteiro, com as variáveis:
   `WEB_HOST`, `API_HOST`, `EMPRESA_ALIAS` (e `CORS_ORIGIN`, `WEB_URL`), mais as de
   sempre (`DATABASE_URL`, `JWT_*`, `*_CRYPTO_KEY`…). `DATABASE_URL` pode apontar
   para o **mesmo banco** (a empresa nova é uma empresa a mais, isolada por RLS) ou
   para outro.
3. Se houver mais de um stack na `RCGNet`, definir `API_ALIAS` e `WEB_ALIAS`
   próprios em cada um: o padrão (`rcgcba-api`/`rcgcba-web`) é o de hoje, e dois
   serviços com o mesmo alias dividem as chamadas entre si. Os nomes de roteador do
   Traefik já levam o `EMPRESA_ALIAS`, então não colidem.
4. Cadastrar a empresa na plataforma com o mesmo `alias` do `EMPRESA_ALIAS`.
5. Colar a stack inteira no Portainer (ver "o YML do Portainer diverge do repo").

**Ordem de implantação — cada passo se desfaz sozinho:**

1. **Só a stack** (roteadores `...-crm-api` novos), com o **web antigo** ainda no
   ar. É aditivo: nada muda para o usuário. Conferir:
   ```bash
   curl -s -w '
%{http_code}
' 'https://crm.rcgdist.com.br/api/v1/auth/empresa-branding?alias=rcg'
   ```
   Esperado: um JSON com o nome da empresa e `200` (a API respondendo **no domínio
   do web**), e a raiz `https://crm.<cliente>/` seguindo a abrir o login. Repetir
   com o domínio e o alias de cada cliente. **Não use `/health/ready`:** esta API
   não tem rota de saúde (dá 404 mesmo com o roteamento certo); a do `api.comercial`
   é de outro projeto. `empresa-branding` é pública e não grava nada.
2. **Publicar o web novo** (`.\publish.ps1 -Target web`, que já compila com
   `/api/v1`) e redeploy. Conferir login, uma tela com dados e uma imagem de
   `/uploads` **nos dois domínios**.
3. Volta atrás: voltar a imagem do web para a anterior; os roteadores novos
   podem ficar.

**Sessão em cookie (SEC-11).** O refresh token deixou o `localStorage`: a API o
grava no cookie `rt` (`HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/api/v1/auth`)
e **não o devolve mais no corpo** do login. Por isso **API e web são publicados
juntos** (`.publish.ps1`, alvo `all`): a API nova com o web antigo (que espera o
token no corpo) deixa todo mundo sem renovar a sessão. Quem estava logado entra
de novo **uma vez** na primeira visita (o formato guardado mudou). Variável
opcional da API: `COOKIE_SECURE=false` só para testar em HTTP fora do localhost.

**Atenções.**

- O `crm.*/api/docs` (Swagger) passa a responder também no domínio do cliente.
  Segue protegido por login (ou usuário/senha do Swagger) em produção.
- `CORS_ORIGIN` deixa de importar para o navegador (mesma origem), mas continua
  valendo para qualquer cliente que ainda chame por `api.rcgdist.com.br`.
- O repasse `/api/v1` do próprio Next (`next.config.ts`) fica como reserva e como
  o caminho do **dev**, que já funciona assim (`NEXT_PUBLIC_API_URL: /api/v1` no
  compose de dev). O Traefik pega o `/api` antes dele em produção.
- Não há como testar o Traefik no dev (o compose de dev não tem Traefik): o
  passo 1 acima é o teste.

---

## WhatsApp em produção com Gateway Evolution GO **[a confirmar na VPS]**

A plataforma padronizou a integração no **Gateway Evolution GO** como transporte único (suportando os modos Não Oficial via QR Code e Oficial via Cloud API da Meta). O `whatsapp-worker` interno e as chamadas diretas à Meta Graph API foram descontinuados.

Além disso, cada empresa possui o controle mestre de ativação do canal (`ativo: boolean` / `WHATSAPP_ATIVO`) na tela **Administração → WhatsApp**, alinhado ao padrão de E-mail e SMS.

**1. Fixar a tag da imagem.** O stack lê `${EVOLUTION_GO_IMAGE}` e não tem valor
padrão de propósito: `latest` troca o contrato do webhook sem aviso, e nomes de
rota já divergiram entre versões da Evolution GO.

A imagem é `evoapicloud/evolution-go`, no Docker Hub. Última estável verificada:
**0.7.2** (publicada em 2026-07-03). Há tags `-beta` publicadas junto das estáveis —
não use em produção. Registre a mesma versão no campo "Versão homologada" da tela.

```bash
docker manifest inspect evoapicloud/evolution-go:0.7.2   # confirma que a tag existe
```

**1.1. Ativar a licença — pré-requisito, não detalhe.** Verificado em
2026-08-27: a 0.7.2 responde **503 `LICENSE_REQUIRED`** em toda a API até a
licença ser ativada, mesmo com a `GLOBAL_API_KEY` correta. Só `GET /server/ok`,
`/license/*` e `/swagger/*` funcionam sem ela. A ativação é pelo manager do
próprio serviço (`/manager/login`), que registra em
`license.evolutionfoundation.com.br` — ou seja, **depende de acordo com o
fornecedor**. Sem isso, não adianta seguir para os passos abaixo.

```bash
curl http://rcgcba-evolution-go:8080/license/status   # {"status":"inactive"} = bloqueado
```

**2. Criar o banco técnico.** Separado do `plataforma_comercial`: o gateway roda
as próprias migrations (precisa de DDL) e guarda credenciais de sessão. Com a
role dona:

```bash
docker exec -e PGPASSWORD="SENHA_DA_ROLE_PLATAFORMA" <container-postgres> \
  psql -U plataforma -d postgres \
  -c "CREATE ROLE evolution WITH LOGIN PASSWORD 'SENHA_FORTE_AQUI';" \
  -c "CREATE DATABASE evolution OWNER evolution;"
```

A mesma senha vai na `EVOLUTION_DATABASE_URL` do passo seguinte.

**3. Definir as variáveis** no Portainer (Stacks → rcgcba-servicos → Env), conforme
`docker/.env.servicos.prod.example`, e usar `docker/stack.servicos.prod.yml`:

- `EVOLUTION_GO_IMAGE` — a tag fixa do passo 1;
- `EVOLUTION_DATABASE_URL` — o banco do passo 2. O stack a injeta em
  `POSTGRES_DB`, `POSTGRES_AUTH_DB` e `POSTGRES_USERS_DB`: **não existe**
  `DATABASE_URL` neste serviço, e sem as duas últimas ele sobe e morre em panic
  no auto-migration (verificado em 2026-08-27);
- `EVOLUTION_GLOBAL_API_KEY` — chave administrativa do gateway;

Na stack principal (Stacks → rcgcba → Env), mantenha `WHATSAPP_CRYPTO_KEY`
conforme `docker/.env.prod.example`: 32 bytes em base64, **na API**, para cifrar
a chave acima, o token de cada instância e o segredo do webhook. Sem ela,
gravar a chave pela tela é recusado.

**4. Gravar a chave pela tela.** Administração → WhatsApp → Evolution GO:
endereço interno (`http://rcgcba-evolution-go:8080`), a **mesma**
`EVOLUTION_GLOBAL_API_KEY` do passo 3 e a versão homologada. Salvar nessa aba é
o que passa a empresa para o transporte `evolution_go`.

**5. Parear.** Cada vendedor reconecta pela tela de Atendimento. A instância é
criada no gateway no primeiro "Conectar", com webhook e token próprios — não há
passo manual de criação de instância.

**Conferência rápida**, de dentro da rede Docker:

```bash
curl -H "apikey: $EVOLUTION_GLOBAL_API_KEY" \
  http://rcgcba-evolution-go:8080/instance/status?instanceId=rcg-<sessaoId>
```

**O que não pode acontecer:** publicar o gateway no Traefik. Quem o alcança
fala pelo WhatsApp dos vendedores, e o webhook trafega só na rede interna.
`replicas: 1` também aqui é requisito.

## WhatsApp Oficial via Gateway Evolution GO

A integração Oficial com a Meta (WhatsApp Cloud API) é operada através do **Gateway Evolution GO**. A plataforma comercial conversa exclusivamente com o gateway através de suas rotas REST padronizadas e recebe webhooks unificados em `/api/v1/whatsapp/evolution/webhook/:empresaId/:sessaoId`. Não são feitas chamadas diretas da API da aplicação para a Graph API da Meta nem gerenciados webhooks diretos da Meta.

## E-mail da empresa (SMTP) **[escrito em 2026-10-01]**

Administração > E-mail edita os parâmetros `SMTP_*` e `EMAIL_*` juntos e tem
**Enviar e-mail de teste** (para o e-mail de quem está logado, com o erro do
servidor inteiro). Migration `20261001120000_email_config`: cria
`EMAIL_ATIVO` (nasce **ligado**, para não cortar o e-mail de senha que já
funciona) e uma chave por funcionalidade, e o menu "E-mail" com permissão para
os perfis de administração.

Porta e SSL: **587 com "SSL/TLS direto" desligado** (STARTTLS) ou **465 com
ele ligado** — trocar um sem o outro é o erro mais comum (visto em 2026-10-01
com `mail.rcgdist.com.br`, que aceita os dois).

### Pré-requisito: `PARAMETROS_CRYPTO_KEY` **[escrito em 2026-10-15, não rodado na VPS]**

Desde 2026-10-15, `SMTP_SENHA` e `SMS_TOKEN` (todo parâmetro de tipo `senha`)
ficam **cifrados** no banco, com chave própria. Desde 2026-12-02 (SEC-14) a
mesma chave cifra o token do **link de aprovação do orçamento**: sem ela,
**gerar link é recusado** (os já enviados seguem abrindo). Antes do deploy que traz isso,
na stack principal (Stacks → rcgcba → Env), definir:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
# → PARAMETROS_CRYPTO_KEY=<o valor gerado>
```

A variável já está em `docker/stack.rcgcba.prod.yml`; como o YML do Portainer
diverge do repo (ver "Armadilha: variável do Portainer que não chega ao
container"), confira que ela chegou ao container.

- **Na primeira subida com a chave**, a API cifra os valores que estavam em
  texto puro, em todas as empresas. O log da API mostra
  `Parâmetros de senha cifrados na subida: N`.
- **Sem a chave**, nada quebra no que já está gravado (a leitura aceita texto
  puro e o log avisa), mas **salvar** a senha do e-mail ou o token do SMS é
  recusado.
- **Trocar a chave depois** torna os valores gravados ilegíveis: a tela passa
  a mostrar a senha como não preenchida e o envio fica desligado até alguém
  regravar em Administração > E-mail e > SMS. Guarde a chave junto das outras.

Conferir: `SELECT parametro, left(conteudo, 11) FROM parametros_empresa WHERE tipo = 'senha' AND conteudo IS NOT NULL`
deve devolver só `cifrado:v1:`; e o **Enviar e-mail de teste** continua funcionando.

### Chaves do aviso no celular (VAPID) **[escrito em 2026-11-10, não rodado na VPS]**

O aviso no celular (Web Push, plano `docs/planos/2026-11-10-app-celular.md`)
precisa de um par de chaves VAPID **por stack**. Sem ele nada quebra: a API
loga `Chaves VAPID ausentes: aviso no celular desligado.` e o Perfil mostra
"ainda não foi ativado no servidor".

Gerar uma vez, com a imagem nova da API já no ar (a biblioteca vem nela):

```bash
docker exec $(docker ps -q -f name=<stack>_api | head -1) \
  node -e "console.log(require('web-push').generateVAPIDKeys())"
# → VAPID_PUBLIC_KEY=<publicKey>   VAPID_PRIVATE_KEY=<privateKey>
#   VAPID_SUBJECT=mailto:<e-mail do responsável>
```

Gravar as três em Stacks → `<stack>` → Env e reimplantar. As variáveis já estão
no YML do repo; como o do Portainer diverge, confira que chegaram ao container
(ver "Armadilha: variável do Portainer que não chega ao container").

- **Trocar o par depois** invalida a assinatura de todos os aparelhos: cada
  pessoa precisa desligar e ligar de novo no Perfil. Guarde junto das outras chaves.
- A migration `20261110120000_app_celular_sessao_push` marca as notificações
  existentes como já tratadas — o primeiro envio não dispara o sino antigo.

Conferir: no celular, Perfil › Conta › **App no celular** › ligar o aviso ›
**Enviar aviso de teste**. No iPhone só funciona com o app instalado pela
tela inicial (iOS 16.4+).

## SMS pela iAgente **[a confirmar — escrito em 2026-10-01, sem envio real]**

Plano: `docs/planos/2026-10-01-sms-iagente.md`. As migrations
`20261001100000_sms_envios`, `20261001100100_perm_sms` e
`20261001110000_sms_parametros` entram pelo boot da imagem, como as outras; a segunda já cria o menu "SMS" e dá a permissão aos
perfis de administração. Depois do deploy, por empresa:

1. **Token e habilitar** — gerar no painel da iAgente um token com os escopos
   `sms:send` e `credits:read`. Em Administração > SMS: colar o token, ligar
   **Habilitado** e as funcionalidades que a empresa usa, e salvar. (São os
   parâmetros `SMS_*`; a tela de Parâmetros mostra os mesmos.) Sem
   `SMS_ATIVO` e token, nenhum botão de SMS aparece.
2. **Webhook** — copiar a URL de Administração > SMS e cadastrar no painel da
   iAgente (método GET). É por ela que chegam status de entrega e as respostas
   dos clientes. A URL leva um segredo derivado do `JWT_ACCESS_SECRET`:
   **trocar esse segredo troca a URL**, e é preciso recadastrar.
3. **Aviso automático** — nasce desligado. Ligar em Administração > SMS só
   depois de conferir os textos, com os dias antes e depois (0 desliga cada
   lado). Roda de segunda a sábado, das 8h às 18h de Campo Grande.

Conferir: o saldo aparece em Administração > SMS; um SMS de teste (mensagem
livre na Posição de um cliente de teste) aparece no histórico de envios, e a
resposta dele aparece embaixo, depois que o cliente responder.

## Suporte no ambiente do cliente ("Entrar como suporte") **[verificado em dev, 2026-10-16]**

Plano: `docs/planos/2026-10-16-entrar-como-suporte.md`.

**Deploy:** a migration `20261016100000_menu_suporte_acesso` cria o menu
Administração > **Liberação de Suporte** e dá a permissão aos perfis
administradores; entra pelo `migrate deploy` de sempre, seguido do
`sincronizar-catalogo` (seção "Menu, rotina ou módulo novo"). Nada de variável
nova.

**Uso:**

1. O **cliente** libera: Administração > Liberação de Suporte → motivo e prazo
   (1 a 72 h). Pode revogar a qualquer momento; vale na hora.
2. A **plataforma** entra: Plataforma > Empresas → a empresa → **Entrar como
   suporte** (habilitado só com a liberação vigente, mostrando até quando).
3. No ambiente do cliente aparece a faixa amarela com o prazo e **Sair do
   ambiente do cliente**, que volta para a empresa da plataforma.

Não cria vínculo em `usuario_empresas` (não ocupa vaga do limite de usuários).
Toda requisição da sessão de suporte vai para o log que o cliente lê, com
campos de senha/token mascarados. Vencida ou revogada a liberação, as ações
recebem 403 e a renovação do token volta para a empresa da plataforma.

**Conferir:** `SELECT "metodoHttp", rota FROM empresa_suporte_logs ORDER BY
"createdAt" DESC LIMIT 5` — a entrada aparece como "entrada no ambiente (Entrar
como suporte)", e o evento em Acessos é `troca_empresa` com esse detalhe.

## MinIO (armazenamento de arquivos) **[stack informada pelo usuário em 2026-10-13; a plataforma ainda não usa]**

Stack própria na VPS, fora deste repositório. O que ela define:

| Item | Valor |
|---|---|
| Serviço | `minio` (imagem `edkaba/minio:RELEASE.2024-01-13T07-53-03Z-cpuv1-amd64` desde 2026-10-13; antes `quay.io/minio/aistor/minio:RELEASE.2026-03-26T21-24-40Z`) |
| Rede | `RCGNet` — a mesma da API; de dentro dela: `http://minio:9000` |
| API S3 (externa) | `https://s3.rcgdist.com.br` (porta 9000 via Traefik) |
| Console | `https://minio.rcgdist.com.br` (porta 9001 via Traefik) |
| Região | `eu-south` |
| Volume | `minio_data` (externo) |
| Nó | `node.role == manager`, 1 réplica |

- As credenciais de root ficam na stack (`MINIO_ROOT_USER`/`MINIO_ROOT_PASSWORD`);
  **não as copie para cá nem para o `.env` da API.** A API e o backup usam,
  cada um, um usuário de serviço próprio com política restrita ao bucket — a
  criar quando a migração começar.
- Nos labels do Traefik os nomes dos roteadores estão trocados
  (`minio_public` aponta para a API S3, `minio_console` para o console).
  Funciona; só não se guie pelo nome.
- **A imagem `edkaba/minio` é build de terceiro**, não da MinIO (feita para
  processador sem as instruções novas). A MinIO tirou as imagens oficiais do
  Docker Hub e o `quay.io/minio/minio` nega o pull (testado em 2026-10-13).
  Ela traz o servidor e o `mc` na mesma versão.
- **MinIO local (dev):** serviços `minio` e `minio-init` do
  `docker/docker-compose.dev.yml`, mesma imagem. Console em
  http://localhost:9001 (`minio-dev` / `minio-dev-only`); o `minio-init` cria
  o bucket `plataforma` e o usuário `plataforma-api` a cada subida.
- **Sem backup** em 2026-10-13. O plano está em
  `docs/planos/2026-10-13-armazenamento-arquivos-minio.md`.

### Backup por empresa **[verificado em dev, 2026-10-13 — com o MinIO local]**

Em dev: migration aplicada, backup de duas empresas gerado pela API, baixado
pelo link assinado (sem assinatura: 403; com: 302 para o MinIO), zip aberto —
contagens iguais às do banco, senhas e chaves vazias, arquivos que faltam
listados em `arquivosAusentes`. A tela ainda não foi conferida visualmente.

Precisa da migration `20261013180000_backup_empresas` aplicada (como as demais —
seção "Migrations em produção"). Depois: Plataforma → Backups de empresas.

- O zip é montado em `apps/api/uploads/.tmp/` — **no volume `uploads`**: o
  disco livre do volume tem de comportar o maior pacote (a mídia da empresa
  inteira). A API limpa sobras dali ao subir.
- Com MinIO: incluir `backups-empresas` em `ARMAZENAMENTO_S3_PASTAS`
  (ex.: `whatsapp,backups-empresas`) para os pacotes irem ao bucket; o usuário
  de serviço da API já tem acesso ao bucket inteiro.
- **Fotos de canhoto** (pasta `canhotos`, desde 17/12/2026): ficam no disco até
  `canhotos` entrar em `ARMAZENAMENTO_S3_PASTAS`. Incluir quando a primeira
  transportadora começar a enviar ocorrências.
- O agendamento roda dentro da API (de hora em hora, a primeira 5 min depois
  de subir), uma empresa por vez.

### Ligar o MinIO na API **[escrito em 2026-10-13, não rodado]**

Sem as variáveis, a API grava tudo em disco, como sempre. O código lê as pastas
listadas em `ARMAZENAMENTO_S3_PASTAS` do bucket e cai no disco para o que ainda
não foi copiado — então ligar não quebra a mídia existente.

1. **Bucket e usuário de serviço da API** (com o `mc`, de qualquer máquina que
   alcance `https://s3.rcgdist.com.br`; a senha root fica só nesse comando):

   ```bash
   mc alias set rcg https://s3.rcgdist.com.br AdminRcg '<senha root>'
   mc mb rcg/plataforma
   cat > politica-api.json <<'JSON'
   {
     "Version": "2012-10-17",
     "Statement": [
       { "Effect": "Allow", "Action": ["s3:ListBucket"], "Resource": ["arn:aws:s3:::plataforma"] },
       { "Effect": "Allow", "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"],
         "Resource": ["arn:aws:s3:::plataforma/*"] }
     ]
   }
   JSON
   mc admin policy create rcg plataforma-api politica-api.json
   mc admin user add rcg plataforma-api '<senha forte gerada>'
   mc admin policy attach rcg plataforma-api --user plataforma-api
   ```

   O bucket fica **privado** (padrão do `mc mb`): o navegador só abre pelo link
   temporário que a API gera.

2. **Variáveis da API** na stack `rcgcba` (Portainer), todas descritas em
   `docker/.env.prod.example`:
   `S3_ENDPOINT=http://minio:9000`, `S3_ENDPOINT_PUBLICO=https://s3.rcgdist.com.br`,
   `S3_REGIAO=eu-south`, `S3_BUCKET=plataforma`, `S3_ACCESS_KEY=plataforma-api`,
   `S3_SECRET_KEY=<a senha do passo 1>`, `ARMAZENAMENTO_S3_PASTAS=whatsapp`.
   Redeploy da API.

3. **Conferir** em Plataforma → Armazenamento: "MinIO configurado (bucket
   plataforma)" e a pasta `whatsapp` com N arquivos no disco. Mandar uma mídia
   numa conversa de teste e abri-la: o endereço final no navegador deve ser
   `s3.rcgdist.com.br/plataforma/whatsapp/...`.

4. **Copiar o que está em disco**: botão "Copiar para o MinIO" na mesma tela.
   Roda em rodadas de 200, confere o tamanho no MinIO antes de apagar do disco
   e para quando zera ou quando uma rodada não avança (o que sobrou são falhas —
   ver o log da API).

**Voltar atrás:** tirar `whatsapp` de `ARMAZENAMENTO_S3_PASTAS` faz a API voltar
a gravar e ler do disco — mas o que já foi copiado (e saiu do disco) passa a
faltar. Antes de voltar, copiar o bucket de volta para o volume (`mc mirror`).

## Produção: a API conectava como superusuária **[diagnosticado em 2026-10-07, correção a aplicar]**

Conferido na base `plataforma_rcg` da VPS: a API conectava como
`plataforma_rcg`, que é **dona das tabelas, `SUPERUSER` e `BYPASSRLS`**. Com
isso nenhuma policy de RLS valia em produção (o isolamento dependia só dos
filtros do código), e qualquer falha de SQL na API teria o servidor inteiro.

O `plataforma_app` já existia, com o "modo sistema" configurado, mas **31
tabelas estavam sem GRANT** para ele: a baseline faz `ALTER DEFAULT PRIVILEGES
FOR ROLE plataforma`, e em produção quem cria as tabelas é `plataforma_rcg`.

Conferências (pgAdmin, role `postgres`; **sem texto selecionado no editor**,
senão ele roda só a seleção):

```sql
SELECT rolname, rolsuper, rolbypassrls FROM pg_roles
WHERE rolname IN ('plataforma_rcg', 'plataforma_app', 'plataforma');

-- tabelas que o plataforma_app não lê (as wa_* ficam de fora de propósito).
-- Pelo oid, e não por format('public.%I'): o Postgres não garante a ordem do
-- WHERE e pode chamar has_table_privilege em tabela de sistema antes do filtro
-- de schema — falhou assim em 2026-10-09 ("public.pg_statistic does not exist").
SELECT c.relname
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
   AND c.relname NOT LIKE 'wa\_%'
   AND NOT has_table_privilege('plataforma_app', c.oid, 'SELECT');
```

Correção, nesta ordem:

```sql
-- 1. senha nova (a da baseline é placeholder de dev)
ALTER ROLE plataforma_app WITH PASSWORD 'SENHA_FORTE';

-- 2. GRANT no que falta, e nas tabelas que as próximas migrations criarem
DO $$
DECLARE t record;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables
           WHERE schemaname = 'public' AND tablename NOT LIKE 'wa\_%'
  LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO plataforma_app', t.tablename);
  END LOOP;
END $$;
ALTER DEFAULT PRIVILEGES FOR ROLE plataforma_rcg IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO plataforma_app;
```

3. Publicar a imagem da API com o `CMD` que lê `MIGRATION_DATABASE_URL`.
4. No Portainer (Stacks → rcgcba → Env): `MIGRATION_DATABASE_URL` com
   `plataforma_rcg`, e `DATABASE_URL` com `plataforma_app` e
   `&connection_limit=10`. Redeploy.
5. Testar login, troca de empresa e um cadastro. Rodar de novo a conferência
   de GRANT: tem de voltar vazia.

O schema não tem `autoincrement`, então não há sequência a liberar.

## Produção: base nova num Postgres novo **[feito na VPS em 2026-10-09 — API sobe; seed ainda não rodado]**

Postgres `pgvector/pgvector:pg16` na stack `postgres` (serviço
`postgres_postgres`, rede `RCGNet`), base `plataforma_rcg` vazia, dona
`plataforma_rcg` (SUPERUSER). O boot da API aplica as migrations sozinho: os
passos abaixo são o que precisou ser feito à mão, na ordem em que os erros
apareceram.

1. **Host nas URLs: `postgres_postgres`**, e não `postgres` — ver "Rede da VPS
   desde 2026-10-09". Com o nome curto: `P1001`.
2. **Valor da variável sem aspas** no Portainer. Com aspas, o Prisma recusa
   antes de conectar: `P1012 ... the URL must start with the protocol`.
3. **A baseline cita a role `plataforma`** (`ALTER DEFAULT PRIVILEGES FOR ROLE
   plataforma`, linha ~2555). Num Postgres sem essa role ela falha com
   `42704 role "plataforma" does not exist`. O Postgres desfaz a migration
   inteira, mas o Prisma deixa o registro como falho e recusa tudo depois
   (`P3009`). Conserto, **só com a base vazia** (conferir antes:
   `SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'`
   = 1, só a `_prisma_migrations`):
   ```sql
   CREATE ROLE plataforma NOLOGIN;
   DELETE FROM _prisma_migrations
    WHERE migration_name = '20260828220000_baseline' AND finished_at IS NULL;
   ```
   Redeploy: as 130 migrations entram. O erro real de uma migration falha está
   em `SELECT logs FROM _prisma_migrations WHERE finished_at IS NULL`.
4. **Senha e GRANT da `plataforma_app`**: a baseline cria a role com senha de
   exemplo, e a API cai em `P1000 Authentication failed ... plataforma_app`.
   Rodar a "Correção" da seção acima (senha = a da `DATABASE_URL`, GRANT e
   `ALTER DEFAULT PRIVILEGES FOR ROLE plataforma_rcg`) e as conferências.
5. **Modo sistema** — conferir que a migration configurou sozinha:
   ```sql
   SELECT d.datname, s.setconfig
     FROM pg_db_role_setting s
     LEFT JOIN pg_database d ON d.oid = s.setdatabase
    WHERE s.setrole = 'plataforma_app'::regrole;
   -- plataforma_rcg | {app.plataforma=on}
   ```
   (`::regdatabase` não existe no Postgres 16.)
6. **`CORS_ORIGIN`** — o endereço exato da página de login
   (`https://crm.rcgdist.com.br`; com o cba, separado por vírgula). A API
   compara texto por texto ([main.ts](../apps/api/src/main.ts), `enableCors`):
   aspas, colchetes, barra no fim ou um subdomínio digitado errado (em
   2026-10-09 estava `https://rcg.rcgdist.com.br`) recusam tudo, e a tela diz
   só "Não foi possível falar com o servidor". Conferir de fora, sem login:
   ```bash
   curl -s -D - -o /dev/null -H "Origin: https://crm.rcgdist.com.br" \
     "https://api.rcgdist.com.br/api/v1/auth/empresa-branding?alias=bjs" \
     | grep -i access-control-allow-origin
   ```
   Tem de voltar a linha `Access-Control-Allow-Origin: https://crm.rcgdist.com.br`.
   **[verificado em 2026-10-09]**
7. **Seed** — **[verificado em 2026-10-29, ambiente de demonstração
   `plataforma.bjsoft.com.br`]**: com a API no ar (`Nest application
   successfully started`), a base ainda está sem empresa, admin, menus nem
   perfis, e o login responde "Credenciais inválidas" (a API valida o usuário
   antes da empresa, então o alias nem chega a ser testado). A imagem da API já
   traz o seed compilado; roda-se dentro do container dela, com a role **dona**
   só nesse comando (a `DATABASE_URL` da API não muda):
   ```bash
   docker exec -e DATABASE_URL="postgresql://plataforma:SENHA_DONA@postgres_postgres:5432/plataforma?schema=public" \
     <container-api> sh -c "cd /app/apps/api && node prisma/dist/seed-base.js"
   ```
   O seed é **destrutivo**: só em base de demonstração ou recém-criada. Cria a
   empresa de alias `bjs` e o admin `admin@bjsoft.com.br` com a senha fixa
   `Admin@123`: trocar no primeiro acesso. A imagem `plataforma-scripts` não é
   necessária para isso.

## Armadilha: `too many clients already` (P2037) **[diagnosticado em 2026-10-07]**

`max_connections` da produção é 100. Sem `connection_limit` na `DATABASE_URL`,
cada subida da API abre até `CPUs × 2 + 1` conexões, e um container que morre
(redeploy, restart, crash) **deixa as dele abertas no servidor** até o
keepalive TCP desistir — ~2 h no padrão do Linux. Meia dúzia de subidas nesse
intervalo lota o servidor; depois as órfãs expiram sozinhas, e quando se olha
o `pg_stat_activity` está tudo limpo.

Prevenção: `&connection_limit=10` na `DATABASE_URL` e keepalive curto no
servidor (role `postgres`):

```sql
ALTER SYSTEM SET tcp_keepalives_idle = 60;
ALTER SYSTEM SET tcp_keepalives_interval = 10;
ALTER SYSTEM SET tcp_keepalives_count = 6;
SELECT pg_reload_conf();
```

Se voltar a acontecer, rode **durante** o erro — conexões `idle` com
`backend_start` antigo confirmam que são órfãs:

```sql
SELECT usename, datname, application_name, state, backend_start, state_change
FROM pg_stat_activity ORDER BY backend_start;
```

## Armadilha: `HTTP 500 INTERNAL_ERROR` porque o schema andou e a migration não **[verificado em dev, 2026-09-22]**

Sintoma: uma rota que sempre funcionou passa a responder
`{"code":"INTERNAL_ERROR","message":"Erro interno inesperado"}`. Em 22/09/2026
isso apareceu três vezes no mesmo dia, em lugares sem relação aparente: o
`POST /api/v1/integracao/produtos` do Protheus, o **login** e o `GET /modulos`
(que derruba a barra lateral inteira).

Causa, sempre a mesma: alguém editou o `schema.prisma` (ou o código passou a ler
um campo novo) **sem criar a migration**. O Prisma gera o SQL a partir do
schema, o Postgres recusa a coluna ou a tabela que não existe, e o filtro de
exceção transforma isso no 500 genérico. Em dev o `prisma generate` ainda faz o
código compilar, o que esconde o problema até a primeira chamada.

O erro real **não** vai para a resposta HTTP — ele está no log da API e na tela
Plataforma → Erros, em uma linha direta:

```
The column `usuarios.perfilPlataformaRole` does not exist in the current database.
The table `public.assinaturas` does not exist in the current database.
```

```bash
# o que o banco tem de diferente do schema (não aplica nada, só imprime o SQL)
docker exec plataforma-comercial-dev-api-1 sh -c \
  "cd /app/apps/api && pnpm exec prisma migrate diff \
   --from-url \"postgresql://plataforma:plataforma@postgres:5432/plataforma_comercial?schema=public\" \
   --to-schema-datamodel ./prisma/schema.prisma --script"
```

Saída vazia = banco e schema em dia. Se sair DDL, falta migration — escreva-a a
partir desse SQL (com a RLS das tabelas que têm `empresaId`) e rode
`migrate deploy`.

**Cuidado ao aproveitar esse SQL:** o diff também propõe `DROP` do que existe no
banco e o schema não declara — o índice vetorial de `produto_ficha_trechos`, por
exemplo, que é criado à mão (ver a seção de pgvector). Copie as criações, nunca
os DROPs.

**Antes de um deploy**, rode o mesmo diff contra o banco de produção: é mais
barato descobrir a coluna faltando aqui do que pelo 500 do cliente.

## Armadilha: rota nova da API não aparece depois de um `docker restart` **[verificado em dev, 2026-09-08]**

Sintoma: você criou um endpoint, reiniciou `plataforma-comercial-dev-api-1`, e o log de
inicialização lista as rotas **sem** a nova — como se o arquivo não existisse. O código
está lá dentro (`docker exec ... grep` no fonte encontra), e mesmo assim o Nest não a
mapeou.

Causa: o container roda `nest start --watch`, e o restart **apaga o `dist/` e recompila
do zero**. A compilação leva de 50 s a 2 min; o processo sobe com o que existia antes de
ela terminar. O `docker logs` mistura os dois streams, então o "successfully started"
parece vir depois do "Found 0 errors" mesmo quando não veio.

O caminho que funciona: reiniciar, **esperar a compilação terminar** e reiniciar de novo.

```bash
docker restart plataforma-comercial-dev-api-1
# espera o dist ficar pronto (não confie no relógio dos logs)
for i in $(seq 1 40); do
  docker exec plataforma-comercial-dev-api-1 \
    sh -c "test -f /app/apps/api/dist/main.js" && break
done
docker restart plataforma-comercial-dev-api-1
docker logs plataforma-comercial-dev-api-1 2>&1 | grep "Mapped {/api/<sua-rota>"
```

Só a última linha prova que subiu: enquanto a rota não aparecer no `Mapped`, qualquer
teste contra ela mede a versão antiga.

## Armadilha: cache do Turbopack corrompido derruba o web em dev **[verificado em 2026-08-11]**

Sintoma: **todas** as rotas do web passam a responder **404** em dev — inclusive `/` e
telas que funcionavam —, e o log do container mostra:

```
Persisting failed: Unable to write SST file 00002373.sst
Caused by: ... Out of memory (os error 12)
```

Não é rota faltando nem erro de código: é o cache de build (`apps/web/.next`, que chegou
a 3,5 GB) inutilizado depois de o Turbopack estourar a memória do container. Reiniciar o
container **não** resolve — o cache continua lá. Apagar e subir de novo resolve:

```bash
docker stop plataforma-comercial-dev-web-1
# no host (PowerShell): Remove-Item -Recurse -Force c:\VPS\rcg\apps\web\.next
docker start plataforma-comercial-dev-web-1
```

A primeira compilação depois disso demora (~25 s por rota); é esperado.

**Visto de novo em 2026-10-07**, com outra mensagem no log — sem o "Out of memory",
depois de vários `docker restart` seguidos do web:

```
Persisting failed: Another write batch or compaction is already active
```

Mesmo sintoma (todas as rotas em 404) e mesma correção acima; o cache tinha ~3 GB.
Esse aviso pode reaparecer logo depois com o cache novo sem derrubar as rotas.

**Na mesma noite, o `docker restart` simples do web corrompeu o cache nas duas
vezes seguidas.** Quando precisar reiniciar o web (código novo que não recarregou),
faça direto o `stop` → apagar `.next` → `start` acima, em vez do `restart`.

**Outro sintoma, sem 404 (2026-10-07):** depois de `docker restart` do web, a tela
continuou com o código **antigo** — a aba nova do orçamento não aparecia e uma
correção já no fonte (e no container) não fazia efeito. Nenhum erro no log. O cache
(`.next/dev`, 5,2 GB) servia a compilação anterior; apagá-lo resolveu. Para conferir
se o código novo entrou, procure um texto dele no build:
`docker exec plataforma-comercial-dev-web-1 grep -rl '<texto novo>' /app/apps/web/.next/dev`.

## SQL avulso de carga/correção de cadastro (`docs/sql/`)

Ajustes pontuais de cadastro que não são estrutura (ex.: sincronizar os vendedores
com a SA3 do ERP) ficam como script versionado em `docs/sql/`, e **não** como
migration — migration é para schema e para menu/rotina/permissão.

Os scripts são idempotentes (casam pela chave natural, ex.: `empresaId` +
`codigoErp`) e resolvem a empresa por `empresas.alias`, para o mesmo arquivo
servir dev e VPS sem editar UUID.

### Dev local **[verificado em 2026-08-11]**

```bash
docker cp docs/sql/<arquivo>.sql plataforma-comercial-dev-postgres-1:/tmp/carga.sql
docker exec plataforma-comercial-dev-postgres-1 \
  psql -U plataforma -d plataforma_comercial -f /tmp/carga.sql
```

Role `plataforma` (a dona) — `plataforma_app` não passa pela RLS e atualizaria 0
linhas em silêncio. Cada script termina com um SELECT de conferência; confira a
saída antes de dar o trabalho por feito.

### VPS **[a confirmar]**

> **PENDENTE:** registrar aqui como o `psql` é alcançado na VPS (container do
> Postgres ou conexão externa) e qual `DATABASE_URL` usar. Enquanto isso não
> estiver preenchido, **pergunte** em vez de montar um comando novo.

## Armadilha: `pnpm run lint` da API tem `--fix`

`apps/api/package.json` define `"lint": "eslint \"{src,apps,libs,test}/**/*.ts\" --fix"`.
Rodar isso reformata o repositório inteiro (já produziu 58 arquivos modificados sem
querer). Para checar sem alterar, lint apenas os arquivos tocados:

```bash
docker exec plataforma-comercial-dev-api-1 sh -c "cd /app/apps/api && pnpm exec eslint <arquivos>"
```

Sempre confira `git diff --stat` depois de qualquer `--fix`.

## 2ª via de DANFE e boleto — o que a operação precisa saber **[a confirmar na VPS]**

Ver [`docs/planos/segunda-via-danfe-boleto.md`](planos/segunda-via-danfe-boleto.md)
para o desenho; aqui só o que muda na operação.

**1. Migrations.** Duas, aplicadas pelo procedimento normal desta página
(`Migrations em produção`), com o role dono (`plataforma`):

- `20260821180000_segunda_via_danfe_boleto` — tabela `contas_bancarias` (com
  RLS) e colunas novas em `titulos_receber` e `notas_saida`.
- `20260821180500_rotina_contas_bancarias` — menu/rotina e permissão do
  Administrador.

**2. Cadastrar o convênio.** Sem uma conta marcada como **padrão** em
Administração › Contas Bancárias, nenhum boleto sai — os títulos importados do
legado não apontam conta nenhuma. Agência, conta e carteira entram no código de
barras: confira com o extrato antes de salvar, porque erro aqui não aparece na
tela, aparece no caixa do banco.

**3. Onde o XML fica.** Na tabela `nota_saida_xml` (migration
`20260824180000`), **não** em disco — a versão anterior gravava em
`uploads/nfe` e foi revista em 2026-08-24. Nada a criar em volume; o XML entra
no dump do banco junto com a nota. Cresce ~40 MB/ano no volume atual de notas,
e uma carga retroativa completa fica em torno de 60–100 MB (o TOAST do
Postgres comprime o TEXT sozinho).

**4. O ERP precisa passar a enviar** (senão a 2ª via nunca fica disponível):

- `POST /integracao/notas-saida/{codigoLegado}/xml` com `{"xml": "..."}` ou
  `{"xmlBase64": "..."}` — o XML autorizado (`nfeProc`). Reenviar substitui.
- No upsert de títulos, os campos `nossoNumero` (obrigatório para haver
  boleto), `carteira`, `contaBancariaDescricao` e, se existirem,
  `codigoBarras` / `linhaDigitavel` já registrados no banco.

**5. Conduzindo a carga retroativa dos XMLs.** O limite do endpoint de envio é
de 120 requisições por minuto por chave. O ERP descobre o que falta com
`GET /integracao/notas-saida?semXml=true` (paginado) e confere o que já
entregou com `GET /integracao/notas-saida/{codigo}/xml`, que devolve
recebimento, tamanho e situação sem trazer o arquivo. Envio no `codigoLegado`
errado se desfaz com `DELETE /integracao/notas-saida/{codigo}/xml`.

---

## Agente IA com a assinatura ChatGPT (provedor Codex) **[verificado em 2026-08-24]**

O provedor **Codex** não usa chave de API: ele autentica com o login OAuth da
assinatura ChatGPT, o mesmo do `codex login`. Isso muda o procedimento de
configuração, e traz limitações que não existem nos outros provedores.

> **Antes de habilitar, saiba o risco.** O endpoint
> (`https://chatgpt.com/backend-api/codex/responses`) é privado e **não
> documentado** pela OpenAI — existe para os aplicativos oficiais do Codex (CLI,
> extensão de IDE). Não há contrato de estabilidade: formato, headers e a
> whitelist de `originator` podem mudar sem aviso e derrubar o agente em
> produção. E usar a assinatura fora daqueles aplicativos pode contrariar os
> termos de uso, com risco de **suspensão da conta**. Para uso comercial
> contínuo, o provedor `openai` com chave de API é o caminho suportado.

### Por que conectar é em duas etapas

O cliente OAuth é o do CLI oficial e tem `redirect_uri` fixo em
`http://localhost:1455/auth/callback`. Não dá para trocar, e uma API numa VPS
não tem como receber esse callback. Então, em **Administração > Agente IA**, com
o provedor Codex selecionado:

1. **Abrir autorização** — abre o login da OpenAI numa aba nova.
2. Depois de autorizar, o navegador tenta ir para `localhost:1455` e **mostra
   erro de conexão. Isso é o esperado, não é falha.**
3. Copiar a URL inteira da barra de endereço e colar no campo **URL de retorno**
   → **Conectar**.

O `code_verifier` do PKCE nunca sai da API, e o pedido expira em 10 minutos.

> A página `/success?id_token=...` **não serve**: ela é a tela final do CLI, e
> nela o código já foi consumido. Quem chegou nela tem o CLI instalado e deve
> usar a aba "Importar do Codex CLI".

### Atalho: importar de um Codex CLI já logado

Na aba **Importar do Codex CLI**, cole o conteúdo de `~/.codex/auth.json`
(Windows: `%USERPROFILE%\.codex\auth.json`). Só o `refresh_token` importa — o
access token do arquivo é ignorado e renovado na hora, o que de quebra valida a
sessão na mesma requisição.

> **Efeito colateral:** o refresh token **rotaciona** a cada renovação e a
> OpenAI invalida o anterior. A partir da importação, a API e o CLI disputam a
> mesma sessão — quando um renova, o outro pode precisar de um novo
> `codex login`. Se o CLI for usado no dia a dia, prefira o fluxo pelo
> navegador, que cria uma sessão separada.

### Limitações do provedor Codex

| Campo da tela | O que acontece |
|---|---|
| Chave de API / Endpoint | Não aparecem — a credencial é a conta conectada. |
| Modelo | Lista **fixa** (o backend não tem `/models`). Os nomes da API pública (`gpt-5`, `gpt-5.1-codex`, `o4-mini`…) são **recusados**; valem só `gpt-5.6-sol`, `gpt-5.6-terra`, `gpt-5.6-luna`, `gpt-5.5`, `gpt-5.4`, `gpt-5.4-mini`. A referência do CLI fica em `~/.codex/models_cache.json`. |
| Temperatura | Escondida — modelos de reasoning não aceitam o parâmetro. |
| Tamanho máximo da resposta | Ignorado: o backend recusa `max_output_tokens` (400 "Unsupported parameter"). O teto é o da assinatura. |
| Máximo de iterações de ferramentas | **Suba para 8–10.** Os modelos do Codex são agênticos e encadeiam várias consultas antes de responder; com o padrão de 5 a conversa termina em "não consegui concluir o raciocínio dentro do limite de passos". |

O erro **429** aqui não é throttle passageiro: é o limite de uso da assinatura,
por janela de horas/semana. Tentar de novo em seguida não resolve.

### Pré-requisito: `AGENTE_IA_CRYPTO_KEY` **[verificado em 2026-08-25]**

Toda credencial do agente — chave de API e os dois tokens OAuth — é gravada
cifrada (AES-256-GCM) em `agente_credenciais`. Sem a variável, gravar falha com:

```
AGENTE_IA_CRYPTO_KEY não configurada — não é possível gravar a chave de API do
agente. Gere 32 bytes em base64 e defina a variável de ambiente.
```

Isso é recusa deliberada, não bug: gravar segredo de terceiro em claro no banco
é o tipo de coisa que ninguém descobre até vazar (ver `agente-cripto.ts`).

**Gerar a chave** (qualquer máquina com Node ou OpenSSL):

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
# ou
openssl rand -base64 32
```

**Definir em produção:** Portainer → Stacks → `rcgcba` → Environment variables →
`AGENTE_IA_CRYPTO_KEY` → redeploy. O `stack.rcgcba.prod.yml` já repassa a
variável; ela **não** é lida de arquivo (`.env.prod.example` é só referência).

Em dev não é preciso fazer nada: o `docker-compose.dev.yml` tem um valor padrão,
que **não** deve ser usado em produção.

> **Guarde a chave.** Trocá-la torna ilegível tudo o que já foi cifrado com a
> anterior — as credenciais gravadas param de funcionar e precisam ser
> regravadas pela tela (a conexão OAuth do Codex precisa ser refeita). O erro,
> nesse caso, é "Não foi possível decifrar a chave de API do agente".

---

## Armadilha: variável do Portainer que não chega ao container **[verificado em 2026-08-25]**

Sintoma: a variável está cadastrada em **Stacks → rcgcba → Environment
variables**, o redeploy rodou, e a aplicação continua dizendo que ela não
existe. Foi o que aconteceu com `AGENTE_IA_CRYPTO_KEY`:

```
AGENTE_IA_CRYPTO_KEY não configurada — não é possível gravar a chave de API do
agente.
```

**Causa:** a aba de variáveis do Portainer **não injeta nada no container**.
Ela só substitui `${VAR}` onde o YML referenciar. Se o `environment:` do
serviço não menciona a variável, ela fica no stack e a aplicação nunca a vê.

**Correção:** acrescentar a linha no serviço, e só então dar update:

```yaml
    environment:
      AGENTE_IA_CRYPTO_KEY: ${AGENTE_IA_CRYPTO_KEY}
```

**Diagnóstico em um comando** — dentro do container, não no host:

```bash
docker exec <container-da-api> printenv AGENTE_IA_CRYPTO_KEY
```

Vazio = falta a linha no YML (ou o serviço não foi recriado). Imprimindo o
valor = o problema é outro (valor inválido dá outra mensagem: "deve ter 32
bytes em base64").

### A causa de fundo: o YML do Portainer diverge do repo

O stack que roda na VPS foi editado pelo Portainer e **não** é atualizado
quando `docker/stack.rcgcba.prod.yml` muda. Toda variável nova que entra no
arquivo do repo reproduz o sintoma acima até alguém acrescentar a linha lá.

> Ao atualizar o stack, **cole o `docker/stack.rcgcba.prod.yml` inteiro** no
> editor do Portainer, em vez de editar linha a linha. O arquivo do repo passa
> a ser a fonte, e as variáveis novas vão junto.

Divergências históricas já encontradas (2026-08-25), do repo para o que rodava na VPS:
`AGENTE_IA_CRYPTO_KEY` e `WHATSAPP_CRYPTO_KEY`.

---

## VPS: Traefik, Portainer e as portas 80/443 **[verificado na VPS, 2026-10-18]**

Os YAMLs da infraestrutura (`traefik.yaml`, `portainer.yaml`) **não estão neste
repo**: ficam em `C:\VPS` na máquina do usuário e são copiados para a VPS.
Deploy pelo terminal da VPS, no manager (nomes de stack confirmados com
`docker stack ls`: `traefik` e `portainer`):

```bash
docker stack deploy -c traefik.yaml traefik
docker stack deploy -c portainer.yaml portainer
docker service ls        # tudo em N/N
```

O Traefik reinicia e fica fora do ar por alguns segundos; faça fora do horário de uso.

**Quem é dono das portas 80/443: o Traefik (`mode: host`).** Nada mais pode
escutar nelas. O `nginx` do sistema (`systemctl`) está **desabilitado**
(`systemctl disable --now nginx`; cópia da config em
`/root/nginx-backup-20261018`). Se ele voltar, o Traefik falha com
`failed to bind host port 0.0.0.0:80/tcp: address already in use` e o nginx
entrega para qualquer domínio o certificado de origem da Cloudflare — o
"SSL que falha às vezes". Os domínios `rcgdist.com`, `www.rcgdist.com` e
`api.rcgdist.com` (que o nginx servia) foram **removidos** de propósito.

O projeto `rcg_comercial` (compose em `/root/dados_vps/rcgdist/rcg_comercial`,
fora do Portainer, `restart: unless-stopped`) é atendido pelo Traefik via o
serviço `rcg-comercial-edge_gateway` (rede `RCGComercialEdge`):
`comercial.rcgdist.com.br` (web) e `api.comercial.rcgdist.com.br` (API).

**Provider do Traefik é `swarm`** (`--providers.swarm.*`), não `docker`: as
labels ficam em `deploy.labels`. Nome de middleware em label, portanto, é
`@swarm`, nunca `@docker`.

**Portainer: versão fixa, a mesma no servidor e no agent** (`2.45.2` em
2026-10-18). Não use `latest` e **não fixe versão menor que a do banco**: o
Portainer não volta de versão e entra em loop com `The database schema version
does not align with the server version`. Descubra a versão da imagem local com
`docker run --rm --entrypoint /portainer portainer/portainer-ce:<tag> --version`.
O flag `--no-setup-token` não existe na 2.33.x. O agent fica numa rede própria
(`portainer_agent`), fora da `RCGNet`, com `AGENT_SECRET` igual nos dois
serviços (valor só no YAML da VPS, nunca no repo).

**Conferência depois de qualquer mudança** (certificado válido = segundo número `0`):

```bash
docker service ls
for d in portainer crm comercial api.comercial s3 minio pga; do
  echo "$d $(curl -s -o /dev/null -w '%{http_code} %{ssl_verify_result}' --max-time 8 https://$d.rcgdist.com.br)"
done
curl -s https://api.comercial.rcgdist.com.br/api/v1/health/ready
```

Esperado: 200/302/403 com `0`; `api.comercial` dá 404 na raiz (use `/health/ready`).

### Armadilha: `api.<cliente>` dá "404 page not found" (ERP e webhook da Evolution GO) **[resolvido em 2026-10-30; webhook a reconferir]**

Sintoma: toda chamada a `https://api.<cliente>/api/v1/...` volta **`404 page not
found` em texto puro** (resposta padrão do Traefik; a API devolveria JSON), enquanto
`https://crm.<cliente>/api/v1/...` responde normalmente. Atinge o ERP (API de
integração) e o callback da Evolution GO (`evogo_evolution-go` loga `webhook failed
... non-2xx response: 404 Not Found`). Em 2026-10-28 e 2026-10-30, cliente RCG.

**Causa:** a stack foi implantada com **`API_HOST` vazio**. O label ficou
`traefik.http.routers.plataforma-<alias>-api.rule = Host(``)`, que não casa com
domínio nenhum. Não era Traefik, API nem DNS. O `crm.<cliente>/api/` funcionava
porque o roteador dele usa `WEB_HOST`, que estava preenchido.
**Mudar a variável no Portainer não atualiza o serviço em execução**: só vale
depois de **Update the stack**. O *Force update* do serviço, que este item
sugeria antes, não resolveria — o valor vazio vem da implantação.

Diagnóstico (no terminal da VPS por SSH; o console de dentro de um container não
tem `docker`):

1. Confirme que é o Traefik: `curl -i https://api.<cliente>/api/v1/integracao/produtos`
   deve dar `401` em JSON; `404` em texto puro = não há rota para o host. Teste de
   fora da VPS pode ser mascarado por antivírus com inspeção HTTPS (Kaspersky e
   afins); compare com o `crm.<cliente>`, que passa pelo mesmo caminho.
2. Veja o que o Traefik realmente recebeu:
   ```sh
   docker service inspect crm_api --format '{{range $k,$v := .Spec.Labels}}{{$k}} = {{$v}}{{"\n"}}{{end}}' | grep "api.rule"
   ```
   `Host(``)` = a causa acima. O esperado é `Host(`api.<cliente>`)`.

Correção: no Portainer, Stacks → a stack → confirme `API_HOST` (sem `https://`,
espaço ou aspas) → **Update the stack** (fora do horário de uso; a API reinicia
por alguns segundos) → repita o passo 2 e o `curl`.

Em 2026-10-30 a variável **não chegou ao serviço** mesmo preenchida; para voltar
foi escrito o domínio direto na linha do roteador, na stack do Portainer
(`...-api.rule=Host(`api.rcgdist.com.br`)`, mantendo `${EMPRESA_ALIAS}` no nome — o
nome do roteador tem que ser igual nas seis linhas). **Pendente:** descobrir por
que `API_HOST` não chega e voltar para a variável; `WHATSAPP_EVOLUTION_WEBHOOK_BASE_URL`
usa o mesmo `${API_HOST}` e pode ter ficado `https://` incompleta — conferir no
serviço e reconferir o webhook da Evolution GO.

Proteção: as stacks versionadas agora usam `${API_HOST:?...}` no roteador da API;
com a variável vazia o deploy **falha** com mensagem, em vez de publicar `Host(``)`.

### Armadilha: `${...}` dentro de `${...}` na stack cola uma `}` no valor **[verificado em 2026-11-25]**

A linha `WHATSAPP_EVOLUTION_WEBHOOK_BASE_URL: ${WHATSAPP_EVOLUTION_WEBHOOK_BASE_URL:-https://${API_HOST}}`
entregava à API `https://api.rcgdist.com.br}` — o Swarm/Portainer fecha a
variável na **primeira** `}` e cola a segunda no fim, **mesmo com a variável
preenchida**. O Node aceitou o endereço; a Evolution GO não
(`invalid character "}" in host name` no log dela) e descartou todo evento:
nenhuma mensagem, recibo ou histórico chegava, e o pareamento funcionava
normalmente (é o outro sentido). Só quebra a instância que **conecta** depois do
deploy — o gateway guarda o endereço na conexão —, por isso parecia "parou ao
reconectar".

Corrigido: a stack passa `WHATSAPP_EVOLUTION_WEBHOOK_BASE_URL: ${WHATSAPP_EVOLUTION_WEBHOOK_BASE_URL:-}`
e `API_HOST: ${API_HOST}`; o padrão `https://<API_HOST>` é montado na API, que
agora recusa domínio com caractere inválido (o erro aparece na tela ao conectar).
**Nunca aninhar `${}` em valor de stack.**

Diagnóstico: Containers → o da Evolution GO → Logs → procurar `webhook failed`;
a URL inteira aparece na linha.

Depois de corrigir a stack **não é preciso reconectar nada**: 30 s depois de
subir, a API reenvia o webhook atual a toda instância conectada
(`WhatsappConexaoVigiaService`, sem QR). A instância que não puder ser
corrigida — e a que o gateway der como fora do ar em duas conferências
seguidas (a cada 10 min) — vira **desconectada** com o motivo, e o vendedor vê
que precisa reconectar. No log da API: `Vigia: sessão … marcada desconectada`.

### Armadilha: serviços do Swarm não se enxergam (`P1001`, timeout até no Redis) **[a confirmar a causa]**

Em 2026-10-18, depois de um reboot da VPS, `crm_api` ficou em 0/1 com
`P1001: Can't reach database server at postgres_postgres:5432`. O Postgres
estava saudável (`pg_isready` por dentro respondia), o nome resolvia, mas
**toda conexão TCP entre containers da `RCGNet` dava timeout** (inclusive
`crm_web` → Redis e Traefik → Postgres). Sem firewall (`ufw` inativo), sem
sobreposição de sub-redes. Recriar o Postgres (`service update --force`) não
adiantou; **`systemctl restart docker` resolveu** (todos os serviços voltaram
1/1 e os containers do compose subiram sozinhos). Provável mesma causa do
`P1001` de 2026-10-09 (seção "base nova num Postgres novo"). Se repetir:
diagnosticar com `nc -zv -w 3 <serviço> <porta>` de dentro de um container
(`docker exec ... sh -c`; a `RCGNet` não é attachable, `docker run --network`
não funciona) e só então reiniciar o Docker — isso derruba tudo por ~1 minuto.

---

## Log de erros (Plataforma > Erros) **[verificado em dev, 2026-09-04]**

Onde alguém olha quando algo falha, sem abrir o log do container. Plano e
decisões em [`docs/planos/log-de-erros.md`](planos/log-de-erros.md).

**Quem vê:** só usuário com `administradorPlataforma` (vem do perfil
"Administrador da Plataforma" do vínculo ativo, não de uma permissão de
rotina comum) — o menu aparece pelo mesmo atributo que abre as demais telas
de Plataforma. Mensagem e stack ficam íntegros na base, e é por isso que a
leitura é fechada: um 500 numa consulta traz dado real de cliente no stack.

**Deploy:** nada além do `migrate deploy` de sempre. A migration
`20260904140000_log_de_erros` **ocupa a tabela `audit_logs`**, que existia no
schema e nunca foi escrita (0 linhas em toda base). Ela troca as colunas
antigas, então:

> Se em alguma base alguém tiver escrito em `audit_logs` fora deste repo, esse
> conteúdo se perde na migration. Confira antes com
> `SELECT count(*) FROM audit_logs;` — o esperado é 0.

A migration também cria `erros_log_config` já com a linha única. Nenhuma das
duas tabelas tem RLS, de propósito (ver `apps/api/prisma/migrations/README.md`).
Nenhum `GRANT` manual é necessário: o `ALTER DEFAULT PRIVILEGES` da baseline
cobre tabela nova para `plataforma_app` — conferido nesta migration.

**Governança (na própria tela, botão "Governança"):**

| Campo | Padrão | O que faz |
|---|---|---|
| Retenção (dias) | 30 | 0 = sem expurgo por tempo |
| Teto por empresa | 5000 | 0 = sem teto; corta as mais antigas |
| Registrar 4xx | desligado | liga erro de preenchimento junto |

O expurgo roda a cada 30 min dentro da API (`ErrosVarreduraService`), com uma
passagem no boot — não há cron externo.

**"Registrar 4xx" é interruptor de investigação**, não configuração
permanente: ligue para reproduzir um caso, desligue depois. Ligado, o log enche
de "campo obrigatório" e esconde o 500 que importa. A mudança leva até **30
segundos** para valer: a configuração fica em cache no processo, porque é lida a
cada erro gravado.

**Se a tela estiver vazia num incidente**, isso agora é informação — antes da
captura no navegador não era. O que continua fora do alcance dela: erro na tela
de login (a rota de report exige sessão) e queda do próprio Postgres (o log
grava nele). Nesses dois casos, o rastro é o console do container.

---

## Armadilha: `whatsapp_contatos` de outra empresa derruba o Histórico do WhatsApp **[diagnosticado em dev, 2026-10-08]**

Sintoma: `GET /whatsapp/gerencial/conversas` responde 500
(`{"code":"INTERNAL_ERROR"}`) para uma empresa inteira — a tela de
**Gerencial > Histórico do WhatsApp** fica vazia/quebrada, mesmo para quem
tem `whatsapp-historico.visualizar`. No log da API:

```
PrismaClientUnknownRequestError: Invalid `tx.whatsappConversa.count()` invocation
Error in batch request 1: Inconsistent query result: Field contato is required to return data, got `null` instead.
```

Causa: alguma `whatsapp_conversas.contatoId` aponta para uma linha de
`whatsapp_contatos` que pertence a **outra** empresa. `whatsapp_contatos` tem
RLS por `empresaId` (correto) — a trava barra a leitura, e isso é o esperado;
o problema é que a relação (`contato`) é obrigatória no schema, e
`listarGerencialConversas` não filtra por `CONTATO_DE_ATENDIMENTO` (de
propósito: o gerencial audita até `@lid`/`@newsletter`, que o Atendimento
normal esconde) — então essa linha corrompida aparece na consulta e o
`findMany` inteiro estoura, derrubando a página para todo mundo da empresa,
não só a conversa quebrada.

Encontrado em dev ao investigar `/gerencial/whatsapp` vazia para a RCG: dois
`whatsapp_contatos` de jid `@lid` (identificador interno do WhatsApp, visto
em `/user/check` — ver a seção de verificação de número) tinham sido
gravados sob a BJSoftware em vez da RCG. **A base de dev é cópia da
produção — o mesmo problema pode estar lá.**

Detectar (rode por empresa, ou sem o `where` para a base inteira):

```sql
SELECT c.id, c."empresaId" emp_conversa, ct."empresaId" emp_contato, ct.jid
FROM whatsapp_conversas c
JOIN whatsapp_contatos ct ON ct.id = c."contatoId"
WHERE c."empresaId" <> ct."empresaId";
```

Corrigir, linha por linha: se já existir um `whatsapp_contatos` correto com o
mesmo `jid` na empresa certa, repor o ponteiro da conversa para ele
(confira que não é a mesma `sessaoId` de outra conversa já nesse contato —
`@@unique(empresaId, sessaoId, contatoId)`). Senão, criar um
`whatsapp_contatos` novo, escopado à empresa certa, copiando
`nomeExibicao`/`telefoneNormalizado`/`tipo` do errado, e repor o ponteiro —
nunca mude o `empresaId` do contato errado: outra empresa pode legitimamente
ter uma conversa apontando para ele.

```sql
BEGIN;
UPDATE whatsapp_conversas SET "contatoId" = '<contato-certo>' WHERE id = '<conversa-quebrada>';
-- ou, sem contato certo existente:
INSERT INTO whatsapp_contatos (id, "empresaId", jid, "nomeExibicao", "telefoneNormalizado", tipo, ignorado, "createdAt", "updatedAt")
VALUES (gen_random_uuid()::text, '<empresa-certa>', '<jid>', '<nome>', '<telefone>', 'geral', false, now(), now())
RETURNING id \gset novo_
UPDATE whatsapp_conversas SET "contatoId" = :'novo_id' WHERE id = '<conversa-quebrada>';
COMMIT;
```

**Não investigado:** como o contato nasceu na empresa errada. Antes de
aplicar essa correção em produção, vale achar a causa — senão o problema
volta na próxima mensagem desse tipo.

## Base própria da Receita (minha-receita) **[dev: carga completa e coleta verificadas em 2026-11-21; VPS: dump restaurado e no ar em 2026-11-21 (2026-11, 969.239 empresas)]**

Plano: `docs/planos/2026-11-20-prospeccao-leads-receita.md`. É o minha-receita
(MIT) com quatro patches da plataforma (`docker/minha-receita/patches`): o filtro
da carga (só as UFs e situações escolhidas), o serviço de controle (estado e carga,
chamado pela API), o download resiliente e a recusa da página de rejeição do
firewall da Receita (ver "Download da Receita" abaixo). **Uso exclusivo da plataforma:** sem Traefik e sem porta
publicada; só a API alcança, pela rede interna. A configuração fica toda em
**Administração > Base da Receita** (estados, situações, URLs, token, fonte e
limites da coleta).

### Dev **[verificado em dev, 2026-11-20]**

Serviços `minha-receita-db-init`, `minha-receita` (API de consulta, porta interna
8000) e `minha-receita-controle` (porta interna 8001) no
`docker/docker-compose.dev.yml`; banco `minha_receita` no Postgres de dev; arquivos
no volume `minha_receita_dados`. Subir ou recriar (a API também, pelas variáveis
`MINHARECEITA_*` novas):

```bash
docker compose -f docker/docker-compose.dev.yml up -d --no-deps minha-receita-db-init minha-receita minha-receita-controle
docker compose -f docker/docker-compose.dev.yml up -d --no-deps api
```

Reconstruir a imagem depois de mexer nos patches: o `docker compose build` pede
`--allow=fs.read=...` (o Dockerfile fica fora do contexto padrão); use o
`docker build` direto, da raiz do repositório:

```bash
docker build -f docker/minha-receita/Dockerfile -t plataforma-minha-receita:dev .
docker compose -f docker/docker-compose.dev.yml up -d --no-deps --force-recreate minha-receita minha-receita-controle
```

**Não recrie o `minha-receita-controle` com uma carga rodando:** a carga é um
processo filho dele e morre junto (o estado volta como "interrompida").

Recursos da carga em dev (2026-11-20): download de 7,9 GB em ~10 min; no `transform`,
**~3,4 GB de RAM e ~5 núcleos** (o contêiner `minha-receita-controle`), deixando o
resto do dev lento. Na VPS, programar a carga para fora do horário de uso.

Disco em dev: a carga baixa 7,9 GB (2026-11) e usa ~15 GB de temporários no volume;
apaga tudo ao terminar. A máquina de dev tinha 164 GB livres em 2026-11-20.

**Primeira carga completa (dev, 2026-11-21)** — mês 2026-11, MS e MT, só ativas:
**969.239 empresas, banco de 2,3 GB**; 71 min no total (download ~25 min,
conferência dos zips ~5 min, `transform` ~40 min). Coleta pela base própria,
3 municípios × 3 CNAEs numa busca só: 267 lidas em ~1 s (a pública recusa mais de
um município ou CNAE por busca). Conferido: `uf=SP` devolve 0 — o filtro da carga
vale.

### Download da Receita: firewall e instabilidade **[visto em dev, 2026-11-20/21]**

O servidor da Receita (`arquivos.receitafederal.gov.br`) oscila: recusa conexão
(`connect: connection refused`) por minutos seguidos e, sob carga, o firewall
dele responde **200 com a página "Request Rejected"** (com um "support ID") no
lugar do pedaço do arquivo. A biblioteca de download original aceitava qualquer
200 e gravava a página dentro do zip: três cargas seguidas morreram em
"zip corrompido" (`not a valid zip file`, `flate: corrupt input`), e a página
aparecia no início de vários pedaços de 4 MiB.

O que a imagem faz desde então:
- **Patch 0004** (corrige a biblioteca em `vendor/`): pedaço só vale com 206 e o
  tamanho exato; tamanho do arquivo vindo em HTML é recusado. Recusado = nova
  tentativa, contando nas tentativas por pedaço.
- **Patch 0003**: conexões, tentativas por pedaço e espera entre elas vêm de
  Administração > Base da Receita (padrão 4 / 30 / 15 s). Se a carga cair por
  download, aumentar tentativas e espera antes de mais conexões — conexão a mais
  é o que provoca o firewall.
- **Controle**: confere o CRC de todos os zips antes do `transform`; apaga os
  defeituosos e baixa de novo (até 3 rodadas). O progresso do download fica no
  volume (`CHUNK_DIR=/dados/.chunk`) e é apagado com os zips, para nenhuma carga
  reaproveitar pedaço de outra.

### Tabelas de referência e CEPs **[verificado em dev, 2026-11-21]**

Plano: `docs/planos/2026-11-21-tabelas-referencia-compartilhadas.md`. Em
Administração > Base da Receita > "Tabelas de referência" há dois botões. Eles
gravam em tabelas **globais**, então valem para todas as empresas.

- **Atualizar referências** (~10 s):
  - O que faz: grava `municipios.codigoReceita` (pela tabela do Tesouro e, para
    município novo, pelo nome), as `naturezas_juridicas` e os CNAEs que a Receita usa e
    o IBGE não publica mais.
  - Quando rodar: **antes de cada carga**. A carga manda ao controle os pares código da
    Receita → IBGE da nossa tabela; sem eles, município novo fica sem IBGE na base. O
    caso visto em 2026-11 foi Boa Esperança do Norte-MT, com 606 empresas que a coleta
    não achava.
  - Se a tela listar município "sem código da Receita", o nome dele não casou. Conferir
    o nome na tabela de municípios.
- **Atualizar CEPs** (~2 min 20 s para MS + MT):
  - O que faz: grava na tabela `ceps`, com `origem = receita`, os CEPs da base própria
    que ainda não estão lá, cada um com o endereço mais frequente entre as empresas
    dele. CEP que já existe, inclusive vindo do ViaCEP, não é alterado.
  - Quando rodar: depois de cada carga.

Publicar a API e a imagem `receita` juntas. O controle anterior ao patch 0005 ignora
os pares no pedido de carga, mas só aceita corpo de até 64 KB. Com MS e MT o pedido
tem ~12 KB e passa; com o Brasil todo (5.571 pares, ~300 KB) a carga é recusada como
"corpo inválido".

### VPS **[escrito em 2026-11-21, não rodado — confirmar cada passo]**

**Banco no Postgres da plataforma** (`postgres_postgres`), mas separado do
`plataforma_comercial`: banco `minha_receita` com role dona `minha_receita`. Foi a
decisão do usuário em 2026-11-21 (opção 2). É o mesmo modelo do banco do Evolution
GO. Por que separado:
- o minha-receita cria tabelas com nomes que a plataforma já usa (`municipios`,
  `cnaes`, `ufs`), e a carga as apaga e recria;
- o backup da plataforma não carrega 2,3 GB de dados públicos.

Para testar, o caminho é **restaurar o dump de MS + MT gerado em dev**, sem rodar a
carga na VPS (ver "Dump da base para a VPS", abaixo).

1. **Publicar a imagem:** `.publish.ps1 -Target receita` (não entra no `all`).
   Anote a tag de versão impressa no fim (`yyyy.MM.dd-HHmm`). Publicar junto a
   API, para levar a migration `20261121100000_referencias_receita` e as rotas de
   referências.
2. **Criar a role e o banco**, com a role dona do Postgres (o mesmo comando do
   Evolution GO):
   ```bash
   docker exec -e PGPASSWORD="SENHA_DE_plataforma_rcg" <container-postgres> \
     psql -U plataforma_rcg -d postgres \
     -c "CREATE ROLE minha_receita WITH LOGIN PASSWORD 'SENHA_FORTE_AQUI';" \
     -c "CREATE DATABASE minha_receita OWNER minha_receita;"
   ```
   A role dona da VPS é `plataforma_rcg` (SUPERUSER), confirmado pelo usuário em
   2026-11-21. O nome do container sai de
   `docker ps --filter name=postgres_postgres --format "{{.Names}}"`. A senha
   escolhida para `minha_receita` vai em `RECEITA_DB_PASSWORD`.
3. **Restaurar o dump** (ver abaixo). Sem ele, o banco fica vazio até a primeira
   carga.
4. **Criar a stack:** Portainer > Stacks > Add stack. **Na VPS ela foi criada como
   `minha_receita`** (2026-11-21), então os serviços são `minha_receita_api` e
   `minha_receita_controle` (os endereços
   abaixo dependem do nome). Colar `docker/stack.receita.prod.yml` inteiro.
   Variáveis conforme `docker/.env.receita.prod.example`, sem aspas (ver
   "Armadilha: variável do Portainer que não chega ao container").
5. **Conferir** `minha_receita_api` e `minha_receita_controle` em 1/1. Sem o dump, o log da
   `minha_receita_api` reclama de `relation "public.cnpj" does not exist` até a primeira
   carga; isso é esperado.
6. **Configurar na plataforma**, em Administração > Base da Receita:
   - API `http://minha_receita_api:8000`, controle `http://minha_receita_controle:8001` e o mesmo
     `RECEITA_CONTROLE_TOKEN`;
   - marcar MS e MT, situação Ativa, e fonte "Base própria";
   - **Atualizar referências** e depois **Atualizar CEPs** (ver "Tabelas de
     referência e CEPs").
   O estado deve mostrar o mês do dump e ~969 mil empresas. **[verificado na VPS,
   2026-11-21: "No ar", 2026-11, 969.239 empresas, 2,2 GB.]** Depois do restore,
   foi preciso **Force update** nos dois serviços (subiram antes das tabelas).
7. **Carga na VPS** (quando houver): ~25 GB livres durante a carga (download e
   temporários), além do banco. O banco ficou com 2,3 GB para MS + MT só ativas (dev,
   2026-11-21); cada estado a mais soma na proporção das empresas dele. A carga escreve
   no Postgres da plataforma por ~40 min: rodar fora do horário de uso.

### Dump da base para a VPS **[gerado e testado em dev, 2026-11-21]**

Gerar em dev, com a base carregada e nenhuma carga rodando:

```bash
docker exec plataforma-comercial-dev-postgres-1 \
  pg_dump -U plataforma -d minha_receita -Fc -Z 6 --no-owner --no-privileges \
  -f /tmp/minha_receita.dump
docker cp plataforma-comercial-dev-postgres-1:/tmp/minha_receita.dump C:/VPS/dumps/
```

`--no-owner --no-privileges`: em dev a dona é a role `plataforma`; na VPS as tabelas
ficam com quem restaura (`minha_receita`).

**Dump de 2026-11-21:** `C:VPSdumpsminha_receita_MS-MT_2026-11.dump`, **fora do
repositório e fora de commit** (decisão do usuário). Conteúdo e verificação:
- mês 2026-11, MS e MT só ativas: 969.239 empresas, 79 + 142 municípios, todos com
  IBGE;
- 243 MB (o banco tem 2,3 GB); SHA-256
  `FAFC1B73F5A4BEE050EB4D4934399CC0B2A8B0569EDA7B7C8687D3E639075773`;
- testado num Postgres 16 limpo, restaurado pela role `minha_receita`, sem
  superusuário: `pg_restore` em 90 s, as 8 tabelas com dona `minha_receita`;
- a imagem da API consultou o banco restaurado: Boa Esperança do Norte (5101837)
  devolveu 606 empresas.

Levar o arquivo ao host da VPS pelo **WinSCP**, o caminho que o usuário usa
(confirmado em 2026-11-21), por exemplo para `/tmp`. Restaurar com o banco do
passo 2 vazio:

```bash
docker ps --filter name=postgres_postgres --format "{{.Names}}"   # nome do container
docker cp /tmp/minha_receita.dump <container-postgres>:/tmp/
docker exec -e PGPASSWORD="SENHA_FORTE_AQUI" <container-postgres> \
  pg_restore -U minha_receita -d minha_receita --no-owner --no-privileges -j 4 \
  /tmp/minha_receita.dump
docker exec <container-postgres> rm /tmp/minha_receita.dump
rm /tmp/minha_receita.dump
```

Atualizar o minha-receita original: trocar `MR_COMMIT` no
`docker/minha-receita/Dockerfile` e publicar de novo. O build falha se os patches
não aplicarem mais ou se os testes da carga quebrarem; nesse caso, refazer os
patches sobre a versão nova.
