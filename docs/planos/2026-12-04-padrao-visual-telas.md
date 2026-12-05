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

## Etapas 2 a 4 (2026-12-04, feitas juntas, um publish só)

**Listagens** — passaram a `EntityTable` (ordenação, engrenagem de colunas,
paginação lembrada; `useListaLocal` nas listas que a API devolve inteiras):
Oportunidades da Carteira, Prospecção (coletas), Plataforma > Administradores,
administradores da empresa, Admin > SMS (histórico, com a paginação do
servidor), Admin > WhatsApp (instâncias), Alterações de clientes (antes só as 50
primeiras; agora pagina), Resumo por e-mail (quem recebe e histórico) e
Integração > Cargas (processamento, com a seleção em lote da própria tabela).
Ficaram como tabela simples, por não serem listagens: a fila de arquivos do
upload de cargas, o log de erros da carga e o quadro-resumo do Acompanhamento
(colunas por aba e linha de total) — este ganhou o `Select` do sistema no
lugar do `<select>` nativo.

**Confirmações** — o levantamento contava 12 `window.confirm`; com o
`confirm()` solto eram **64 em 48 arquivos**. Todas viraram `confirmar()` por
um script com o compilador TypeScript (troca a chamada e torna a função
`async`). Botão vermelho quando a frase começa por Excluir/Remover/Descartar
etc.; o verbo da frase vira o texto do botão. `ConfirmarHost` foi para o
layout raiz (páginas públicas incluídas). Conferido que nenhuma troca caiu em
evento que precisa de `preventDefault` antes do `await`.

**Títulos** — o `<h1>` fixo da rotina saiu de 42 telas (Admin, Plataforma,
Comercial, Gerencial, Relatórios, Consultas), junto com o selo decorativo e o
quadrado de ícone ao lado; a frase explicativa ficou, em `text-sm`.
Mantidos os títulos que mostram o registro aberto (nome do produto, da nota,
do armazém...), os de formulário ("Novo CEP"), a saudação do início, o período
da Agenda, a ajuda e as telas de acesso.

**Dinheiro** — 31 arquivos trocaram a `moeda` local por `lib/formato.ts`
(mesmo resultado na tela). `components/consultas/filtros-consulta.tsx` mantém
o dela, que formata diferente e é exportado.

Verificação: `tsc` limpo; lint dos arquivos tocados comparado com o de antes
das mudanças — nenhum erro ou aviso novo (os que restam já existiam).

## Etapa 5 — filtros de vendedor (2026-12-05)

Levantamento: 18 telas filtravam vendedor com `Select` de um só. Migradas
para o `VendedoresMultiSelect`:

- listagens: Clientes, Posição de Clientes, Notas de Saída, Títulos a Receber,
  Agenda, Atividades, Oportunidades (lista e kanban), Orçamentos, Objetivos,
  Sugestão de Compra;
- Dashboard Comercial (e o detalhe da categoria) e Dashboard Gerencial;
- Mapa de Clientes (tela e janela), Mapa de Leads, Leads, Relatórios de
  Leads, Histórico do WhatsApp.

Ficaram `Select` de propósito, por serem campo de formulário (um vendedor):
rotas de visita, regiões, formulários de cliente/orçamento/atividade/
oportunidade/objetivo, distribuição de lead.

API: `vendedorIds` em 18 esquemas de consulta, com o `vendedorId` antigo
ainda aceito; `combinarFiltroVendedor` e `escopoDeLeituraDoDocumento`
aceitam lista. Leads aceitam "fila" na lista (sem vendedor **ou** os
escolhidos); visões salvas antigas (`vendedor`) continuam abrindo.

Corrigido junto: nas rotas de visita, o `vendedorId` pedido substituía o
escopo (dava para ver rota de vendedor de fora da equipe).

## Etapa 6 — formulários e botões (2026-12-05)

- Rodapés Cancelar/Salvar: 39 pares conferidos; 3 corrigidos (Cancelar
  `outline` e à esquerda) — desenho de região, etiquetas de lead, respostas
  rápidas.
- Botão só com ícone: 74 ganharam `aria-label` (Ações, Voltar, Excluir/
  Remover, Editar, Fechar, Anterior/Próximo, Copiar…); os de dentro de
  `Tooltip` ou com `sr-only` já estavam certos.
- Avisos (`toast`): 6 sem exclamação nem "com sucesso".

Fica fora: cores fixas do Tailwind (~86 arquivos, muitas são cor de status ou
de gráfico) — pedir antes de mexer, porque muda a aparência.

## Falta

- Conferência visual: listagens migradas (desktop e celular), diálogo de
  confirmação, telas sem o título, filtros de vendedor (principalmente dentro
  do botão Filtros e nos mapas).
- Formulários, tela a tela, pela lista do fim do guia.
