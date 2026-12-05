# Padrão visual das telas — andamento

Pedido de 2026-12-04: um padrão único de telas, listagens, fontes, legendas,
filtros e botões. O padrão em si está em [../padrao-telas.md](../padrao-telas.md);
aqui fica o andamento da migração das telas existentes.

## Decisões do usuário (2026-12-04)

- Título só na barra do topo.
- Confirmação pelo diálogo do sistema (`confirmar()`), no lugar de `window.confirm`.
- Ordem: listagens → formulários → relatórios e consultas; cada etapa publicada
  antes da próxima.
- **Primeiro passo: deixar o padrão anotado para as telas novas seguirem.**
  A migração das antigas começa quando o usuário mandar.

## Feito

- `docs/padrao-telas.md` (substitui `docs/padroes-listagens.md`), referenciado
  em `CLAUDE.md` e `AGENTS.md`.
- `components/ui/confirmar.tsx`: `confirmar()` + `ConfirmarHost` montado no
  shell (`app/(app)/layout.tsx`).
- `lib/formato.ts`: `moeda`, `numero`, `percentual`.

## Levantamento das divergências (2026-12-04)

Contagem em `apps/web/src`, 144 páginas:

| Item | Situação |
|---|---|
| `<h1>` dentro da página | 89 arquivos — repetem o título da barra |
| Tabela montada à mão (`<Table>`) | 33 arquivos; `EntityTable` em 43 |
| `CrudHeader` | 43 arquivos |
| Filtros | `FiltersPopover` 23, `StatusQuickFilter` 28, `QuickFilterGroup` 12, `PainelFiltros` 4 |
| `window.confirm` | 12 usos em 9 arquivos |
| Data por `toLocaleDateString` | 26 arquivos (risco de dia anterior em data civil) |
| Moeda formatada localmente (`const moeda = ...`) | ~39 arquivos |

## Etapa 1 — datas (2026-12-04, feita)

Dos 26 arquivos com `toLocaleDateString`, a maioria formata data e hora ou
datas gravadas à meia-noite local (previsão da oportunidade, vencimento da
atividade, expiração da chave de integração) e já estava certa. O dia anterior
aparecia em três lugares, todos de campo `@db.Date`:

- Cadastros > Tabelas de Preço: vigência na listagem e no detalhe;
- Consultas > Vendas por CNAE: emissão da nota.

Os três passaram a `dataCivilBr`.

## Próximas etapas

1. Listagens: tabelas à mão → `EntityTable`; tirar `<h1>`; filtros e colunas no
   padrão; `window.confirm` → `confirmar()`.
2. Formulários.
3. Relatórios e consultas.
