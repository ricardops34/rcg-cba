# Desempenho do banco e do sistema

Situação em 2026-12-18: **plano; fase 1 (medição) aguardando o usuário rodar os
comandos na VPS**. Nada foi alterado na produção.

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

1. Confirmar CPU e RAM da VPS (fase 1).
2. Janela para reiniciar o Postgres (fase 2).
3. ~~O `rcg_comercial` ainda está em uso?~~ Sim (18/12/2026): fica.
