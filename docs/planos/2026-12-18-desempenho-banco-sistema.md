# Desempenho do banco e do sistema

Situação em 2026-12-18: **fases de leitura feitas** (seções 5 e 6); roteiro da
janela na seção 7. Nada foi alterado na produção. Falta: a data da janela e as
decisões da seção 8.

## 1. Pedido

"Temos como fazer um tuning ou otimizar nosso banco ou sistema para melhorar a
performance?"

## 2. O que sabemos

- **VPS:** Hostinger KVM 4. Pelo plano: 4 vCPU, 16 GB de RAM, disco NVMe. Falta
  confirmar com o `nproc` e o `free -h` da fase 1.
- **Painel da Hostinger (18/12/2026, imagem do usuário):** CPU 8%, memória 22%
  (cerca de 3,5 GB de 16 GB), disco 68%, banda 0,17%. A máquina está folgada
  em CPU e memória: a lentidão, se houver, tende a ser de consulta e de
  configuração (o Postgres usando pouca memória), não de falta de máquina. O
  **disco** é o que merece atenção: imagens Docker antigas, backups e a base da
  Receita crescem; acima de 80% o Postgres corre risco.
- **Tudo na mesma máquina**, dividindo CPU e memória:
  - Postgres `postgres_postgres`, com três bases: a plataforma, a da Receita
    (`minha_receita`, grande) e a do Evolution;
  - MinIO, Redis, Traefik e Portainer;
  - API, web e worker do WhatsApp;
  - Ollama, com teto de 4 GB (`stack.servicos.prod.yml`). A busca das fichas
    roda sem embeddings: ver se ele precisa ficar ligado.
- **Stacks na VPS (Portainer, imagem do usuário em 18/12/2026):** `crm` (a
  plataforma), `evogo`, `minha_receita`, `minio`, `portainer`, `postgres`,
  `redis`, `traefik` e `rcg-comercial-edge`, todos Swarm. Há também o projeto
  `rcg_comercial`, em Compose, fora do Portainer
  (`/root/dados_vps/rcgdist/rcg_comercial`, `comercial.rcgdist.com.br`),
  que é outro sistema na mesma máquina. **Não há stack `servicos`**, então o
  Ollama não está rodando e não pesa.
- **Postgres de dev com os valores de fábrica:** `shared_buffers` 128 MB e
  `work_mem` 4 MB. A stack do Postgres da produção não está no repositório:
  pode estar igual.
- **Sem `pg_stat_statements`** em dev. Hoje não há como saber quais consultas
  pesam mais.

## 3. Fases

### Fase 1: medir (só leitura, sem mudar nada)

O usuário roda na VPS e manda a saída:

```bash
nproc; free -h; df -h /
docker stats --no-stream --format "table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}"
PG=$(docker ps --filter name=postgres_postgres --format "{{.Names}}" | head -1)
docker exec $PG psql -U postgres -Atc "select name, setting, unit from pg_settings where name in ('shared_buffers','effective_cache_size','work_mem','maintenance_work_mem','max_connections','random_page_cost','effective_io_concurrency','shared_preload_libraries','max_worker_processes','max_parallel_workers_per_gather')"
docker exec $PG psql -U postgres -Atc "select datname, pg_size_pretty(pg_database_size(datname)) from pg_database order by pg_database_size(datname) desc"
docker exec $PG psql -U postgres -Atc "select datname, count(*) from pg_stat_activity group by 1"
docker exec $PG psql -U postgres -d plataforma_rcg -Atc "select relname, seq_scan, idx_scan, n_live_tup, pg_size_pretty(pg_total_relation_size(relid)) from pg_stat_user_tables order by seq_scan * n_live_tup desc limit 20"
docker exec $PG psql -U postgres -d plataforma_rcg -Atc "select relname, n_dead_tup, last_autovacuum, last_autoanalyze from pg_stat_user_tables order by n_dead_tup desc limit 10"
```

O usuário e a senha do `psql` são os da stack do Postgres. O nome da base da
plataforma está no runbook (`plataforma_rcg`).

E diz quais telas estão lentas e em que horário.

### Fase 2: Postgres (configuração da stack, com reinício do banco)

Valores de partida para 16 GB **divididos com os outros serviços**, a ajustar
pelos números da fase 1:

| Parâmetro | Partida | Por quê |
|---|---|---|
| `shared_buffers` | 2GB | cache próprio do Postgres; ~1/8 da RAM porque a máquina é dividida |
| `effective_cache_size` | 6GB | informa ao planejador o cache do sistema; não reserva memória |
| `work_mem` | 16MB | ordenação e junção em memória, por operação |
| `maintenance_work_mem` | 512MB | índice e vacuum mais rápidos |
| `random_page_cost` | 1.1 | disco NVMe: o índice deixa de parecer caro |
| `effective_io_concurrency` | 200 | NVMe |
| `shared_preload_libraries` | pg_stat_statements | mede as consultas (fase 3) |

A mudança é feita no `command` da stack do Postgres
(`-c shared_buffers=2GB ...`) e pede reinício: a API, o Evolution e a Receita
ficam sem banco por alguns segundos. **Precisa do comando exato e da janela
definidos com o usuário**, registrados depois no runbook.

### Fase 3: consultas e aplicação

- `CREATE EXTENSION pg_stat_statements` na base da plataforma. Depois de uns
  dias de uso, ver as 20 consultas de maior tempo total.
- Índices para as tabelas que a fase 1 mostrar com muita varredura sequencial,
  em migration, com `CREATE INDEX CONCURRENTLY` quando a tabela for grande.
- API: registrar as rotas acima de 1 s (tempo e rota no log de erros, sem
  dados pessoais), para casar tela lenta com consulta.
- Pool do Prisma (`connection_limit` na `DATABASE_URL`) dimensionado com o
  `max_connections`.
- Cache no Redis do que muda pouco e é muito lido (catálogo de menus,
  parâmetros, permissões), se as medições apontarem.

### Fase 4: a máquina

- Disco em 68%: ver o que ocupa (`docker system df`, `du -sh` dos volumes) e
  limpar imagens antigas (`docker image prune` com confirmação do usuário).

- Ollama: não está implantado (sem stack `servicos`); nada a fazer.
- `rcg_comercial` (Compose): **continua em uso** (usuário, 18/12/2026). Fica,
  e entra na conta da memória e do disco; ver no `docker stats` quanto consome.
- Se a Receita disputar memória com a plataforma, pensar em separar as duas.

## 4. Decisões pendentes

1. ~~Confirmar CPU e RAM da VPS.~~ 15 GB de RAM, 11 GB livres (18/12/2026).
2. Janela para o REINDEX (collation) e para reiniciar o Postgres (fase 2).
3. ~~O `rcg_comercial` ainda está em uso?~~ Sim (18/12/2026): fica.

## 5. Resultado da fase 1 (18/12/2026, saída enviada pelo usuário)

**Máquina:** 15 GB de RAM, 3,7 GB usados, 11 GB disponíveis (a maior parte em
cache do sistema), sem swap. Disco: 193 GB, 85 GB usados (44%; o painel da
Hostinger mostra 68%, que deve incluir snapshots/backups).

**Serviços:** tudo pequeno, menos o `crm_api`, que estava em **114% de CPU** no
momento da leitura (mais de um núcleo). O Postgres usa 1,1 GB de um teto de
**4 GB** do container. O `rcg_comercial` soma cerca de 1,5 GB.

**Postgres: tudo nos valores de fábrica.**

| Parâmetro | Hoje | Observação |
|---|---|---|
| `shared_buffers` | 128 MB | a tabela de itens de saída sozinha tem 415 MB |
| `effective_cache_size` | 4 GB | |
| `work_mem` | 4 MB | |
| `maintenance_work_mem` | 64 MB | |
| `random_page_cost` | 4 | valor de disco mecânico; o disco é NVMe |
| `effective_io_concurrency` | 1 | |
| `shared_preload_libraries` | vazio | sem `pg_stat_statements` |
| `max_connections` | 100 | 5 conexões abertas na plataforma: sobra |

**Bases:** `minha_receita` 2,2 GB, `plataforma_rcg` 1,7 GB, `evogo` 46 MB,
`appdb` 7 MB.

**Varredura sequencial (tabela inteira lida):**

| Tabela | Varreduras seq. | Linhas | Tamanho |
|---|---|---|---|
| `notas_saida_itens` | 359.944 | 492 mil | 415 MB |
| `notas_saida` | 38.362 | 190 mil | 255 MB |
| `notas_entrada_itens` | 19.056 | 177 mil | 141 MB |
| `titulos_receber` | 4.718 | 218 mil | 234 MB |
| `orcamentos` | 4.638 | 10 mil | 13 MB |

As demais com muitas varreduras são pequenas (`categorias`, `vendedores`,
`condicoes_pagamento`, `integracao_endpoint_configs`): ler 100 linhas inteiras
é tão rápido quanto pelo índice, não pesa.

**O ponto quente é `notas_saida_itens`:** 360 mil leituras completas de 415 MB.
Com `random_page_cost = 4` o planejador acha o índice caro e prefere ler tudo;
com `shared_buffers` de 128 MB a tabela não cabe no cache do banco. Os índices
existentes cobrem produto e cliente; não há um por empresa + data de emissão,
filtro de 19 consultas em código. **Antes de criar índice, a fase 2**
(`random_page_cost` e `pg_stat_statements`), para medir de verdade quais
consultas leem a tabela inteira.

**Vacuum atrasado:** `notas_saida_itens` com 41 mil linhas mortas e último
autovacuum em 22/11; `titulos_receber` em 26/10. A carga do ERP regrava muito.
Na fase 2, autovacuum mais frequente nessas tabelas
(`autovacuum_vacuum_scale_factor` 0,05 por tabela, em migration).

**Achado mais sério: collation version mismatch.** Todas as bases avisam
`created using collation version 2.36, but the operating system provides
version 2.41`. A imagem do Postgres trocou de sistema (glibc) por baixo dos
dados. A ordem do texto mudou entre as versões, e **índice de texto montado na
versão antiga pode não achar registros ou deixar passar duplicados** em chave
única de texto (as `chave` da integração, e-mail, CNPJ). Correção: `REINDEX`
das bases e depois `ALTER DATABASE ... REFRESH COLLATION VERSION`, numa janela,
base por base. **Isto vem antes do tuning.**

## 6. Segunda rodada de leitura (só leitura)

```bash
PG=$(docker ps --filter name=postgres_postgres --format "{{.Names}}" | head -1)
docker exec $PG psql -U postgres -Atc "select version()"
docker service inspect postgres_postgres --format '{{.Spec.TaskTemplate.ContainerSpec.Image}} {{json .Spec.TaskTemplate.ContainerSpec.Args}}'
docker exec $PG psql -U postgres -Atc "select datname, datcollate, datcollversion from pg_database"
for i in 1 2 3 4 5 6; do docker stats --no-stream --format "{{.Name}} {{.CPUPerc}} {{.MemUsage}}" | grep -E "crm_api|postgres_postgres"; sleep 10; done
docker service logs --since 10m crm_api 2>&1 | tail -40
```

- versão e imagem do Postgres e os argumentos atuais da stack, para montar o
  comando exato da fase 2;
- a collation de cada base;
- se o `crm_api` fica alto o tempo todo ou só em picos (varreduras de 5 em 5
  minutos, rastreio, cargas do ERP).

### Resultado da segunda rodada (18/12/2026)

- **PostgreSQL 16.16** em Debian com glibc 2.41, imagem `pgvector/pgvector:pg16`
  (tag que anda). **É a causa do aviso de collation:** num redeploy a tag trouxe
  uma imagem com Debian mais novo, sobre dados criados na glibc 2.36. A tag
  `pg16` pode trocar de novo no próximo pull.
- Argumentos da stack: **nenhum** (`null`): a configuração é a de fábrica.
- Todas as bases em `en_US.utf8`, versão 2.36: `postgres`, `appdb`,
  `template1`, `evogo`, `plataforma_rcg`, `minha_receita`.
- `crm_api`: 28%, 4% e 7% de CPU em três leituras seguidas. **São picos, não
  carga constante** (varreduras e cargas do ERP); os 114% da fase 1 foram um
  deles. Fica para a fase 3 (rotas lentas), sem urgência.

## 7. Roteiro da janela (proposta, aguardando data)

Fora do horário de uso, com a carga da Receita parada. Tudo na VPS, por SSH,
com `PG=$(docker ps --filter name=postgres_postgres --format "{{.Names}}" | head -1)`.

**Passo 1: backup** (disco tem 109 GB livres). A `minha_receita` tem o dump de
21/11 e se recarrega por ele.

```bash
mkdir -p /root/backup-pg-20261218
for db in plataforma_rcg evogo appdb; do
  docker exec $PG pg_dump -U postgres -d $db -Fc -f /tmp/$db.dump &&
  docker cp $PG:/tmp/$db.dump /root/backup-pg-20261218/ &&
  docker exec $PG rm /tmp/$db.dump
done
ls -lh /root/backup-pg-20261218
```

**Passo 2: reconstruir os índices e marcar a collation nova**, base por base.
`CONCURRENTLY` não trava as tabelas: a plataforma segue no ar.

```bash
for db in plataforma_rcg evogo appdb minha_receita postgres; do
  echo "== $db"
  docker exec $PG psql -U postgres -d $db -v ON_ERROR_STOP=1 -c "REINDEX DATABASE CONCURRENTLY $db" &&
  docker exec $PG psql -U postgres -d $db -c "ALTER DATABASE $db REFRESH COLLATION VERSION" || break
done
docker exec $PG psql -U postgres -d template1 -c "REINDEX DATABASE template1" -c "ALTER DATABASE template1 REFRESH COLLATION VERSION"
```

- Se um índice **único** falhar por duplicado, o laço para e mostra qual: a
  versão antiga deixou entrar um repetido. **Não seguir**: mandar a saída, e o
  duplicado é tratado antes de repetir. O índice que falhou deixa uma sobra
  `..._ccnew` inválida, que se apaga depois.
- Conferência: o aviso `collation version mismatch` some dos comandos `psql`.

**Passo 3: fixar a imagem** na stack do Postgres pelo digest que está rodando
(`pgvector/pgvector:pg16@sha256:e6d8e5e37ceb25639628e11ca011b90ff6f2b7beb9c2698b2575f3b0038a4c30`),
para a glibc não trocar de novo sem aviso.

**Passo 4: configuração (fase 2)**, na stack do Postgres no Portainer. Pede
reinício: plataforma, WhatsApp e Receita ficam fora por alguns segundos. Valores
para o teto de memória subir de 4 GB para 6 GB (sobram 11 GB na máquina):

```yaml
    command:
      - postgres
      - -c
      - shared_buffers=1536MB
      - -c
      - effective_cache_size=4GB
      - -c
      - work_mem=16MB
      - -c
      - maintenance_work_mem=256MB
      - -c
      - random_page_cost=1.1
      - -c
      - effective_io_concurrency=200
      - -c
      - shared_preload_libraries=pg_stat_statements
      - -c
      - pg_stat_statements.track=top
```

**Stack `postgres` como fica** (recebida do usuário em 18/12/2026; só o serviço
`postgres` muda, o `pgadmin` fica como está). As senhas continuam as da stack
no Portainer, **nunca neste arquivo**:

```yaml
  postgres:
    # Fixada pelo digest que já roda (passo 3): a tag pg16 sozinha trocou a
    # glibc num redeploy e causou o aviso de collation.
    image: pgvector/pgvector:pg16@sha256:e6d8e5e37ceb25639628e11ca011b90ff6f2b7beb9c2698b2575f3b0038a4c30
    command:
      - postgres
      - -c
      - shared_buffers=1536MB
      - -c
      - effective_cache_size=4GB
      - -c
      - work_mem=16MB
      - -c
      - maintenance_work_mem=256MB
      - -c
      - random_page_cost=1.1
      - -c
      - effective_io_concurrency=200
      - -c
      - shared_preload_libraries=pg_stat_statements
      - -c
      - pg_stat_statements.track=top
    environment:            # igual ao de hoje (POSTGRES_DB, USER, PASSWORD, TZ, PGTZ)
    # networks, ports, volumes, healthcheck: iguais
    deploy:
      # mode, replicas, placement, restart_policy: iguais
      resources:
        limits:
          cpus: "2"
          memory: 6144M     # era 4096M
```

Aplicar com **Update the stack** no Portainer (reinicia o Postgres). Depois do
reinício: `CREATE EXTENSION pg_stat_statements` na `plataforma_rcg` e conferir
os valores com o `select ... from pg_settings` da fase 1.

**Segurança vista na stack (18/12/2026):** o `ports` publica a 5432 em modo
`host`, ou seja, o Postgres escuta no IP público da VPS com o usuário
`postgres` (superusuário). Os serviços da `RCGNet` não precisam disso. Ver a
seção 8.

**Passo 5: registrar no runbook** os comandos que rodaram e o resultado.

## 8. Segurança da stack do Postgres (18/12/2026)

- **Porta 5432 publicada no IP público** (`ports`, modo `host`). Teste de fora
  (do computador do usuário, 18/12/2026): **não respondeu**, então hoje algum
  firewall na frente (provavelmente o da Hostinger) bloqueia. Mas porta
  publicada pelo Docker passa por cima do `ufw` da máquina: a proteção depende
  só desse firewall externo. Proposta: tirar o bloco `ports` do serviço
  `postgres`, se nada fora da VPS usa a 5432 (pgAdmin no computador, ferramenta
  de BI, ERP). Quem está na `RCGNet` (plataforma, Evolution, Receita, pgAdmin
  web) continua acessando por `postgres_postgres:5432`.
- **As senhas do `postgres` e do pgAdmin foram coladas na conversa** com o
  assistente ao mandar o YAML. Recomendação: trocá-las. A do `postgres` é a do
  superusuário; as URLs de banco das outras stacks não a usam (usam as roles
  próprias), mas conferir antes.
- `pgadmin` em `dpage/pgadmin4:latest`: fixar a versão (o comentário diz
  9.18.0), pelo mesmo motivo da imagem do Postgres.
