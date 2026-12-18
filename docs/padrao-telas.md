# Padrão das telas

Pedido do usuário (2026-12-04): o sistema precisa ter um padrão em telas,
listagens, fontes, legendas, filtros e botões, "para não ter telas soltas que
parecem de sistemas diferentes".

**Toda tela nova segue este documento.** Tela antiga que for alterada passa a
segui-lo na parte mexida. Se o padrão precisar mudar, mude este documento e o
componente compartilhado juntos — nunca só uma tela.

## Decisões do usuário (2026-12-04)

1. **O título fica só na barra do topo.** A barra já mostra título e subtítulo
   de toda rota, vindos do cadastro de menu
   (`useTituloDaTela`: nome do menu em cima, módulo e grupo embaixo; tela fora
   do menu entra na lista `FORA_DO_MENU` do mesmo arquivo). A página não repete o título
   (`<h1>`) — começa direto pela barra de busca e ações, ou pelo conteúdo.
2. **Confirmação é o diálogo do sistema.** Nada de `window.confirm`: use
   `confirmar()` (abaixo).
3. **A padronização das telas existentes começa pelas listagens**, depois
   formulários, depois relatórios e consultas. Cada etapa publicada antes da
   próxima. O andamento fica em
   [planos/2026-12-04-padrao-visual-telas.md](planos/2026-12-04-padrao-visual-telas.md).

## Componentes de referência

| Para | Use | Onde |
|---|---|---|
| Barra da listagem (busca, filtros, Atualizar, Novo) | `CrudHeader` | `components/crud/crud-header.tsx` |
| Tabela de listagem | `EntityTable` | `components/crud/entity-table.tsx` |
| Parâmetros que afetam a tela (só administrador) | `ParametrosDaTela`, já na barra do topo; cadastrar a rota | `contracts/src/parametros-tela.ts` |
| Ordenar pelo cabeçalho | `sortKey` na coluna do `EntityTable` | |
| Escolher colunas (engrenagem) | `storageKey` no `EntityTable` | |
| Tamanho da página lembrado | `useTamanhoPagina` | `hooks/use-tamanho-pagina.ts` |
| Lista que a API devolve inteira (paginar e ordenar no navegador) | `useListaLocal` | `hooks/use-lista-local.ts` |
| Filtros da listagem | `FiltersPopover` (botão **Filtros**) | `components/crud/filters-popover.tsx` |
| Filtros da listagem quando são muitos (cortina, com Limpar e Aplicar) | `FiltersSheet` | `components/crud/filters-sheet.tsx` |
| Filtro rápido de seleção única | `QuickFilterGroup` / `StatusQuickFilter` | `components/crud/` |
| Filtro de vendedor | `VendedoresMultiSelect` (busca, vários, nº de clientes) | `components/crud/vendedores-multi-select.tsx` |
| Escolha de um vendedor | `VendedorSelect` (busca, um só, extras) | `components/crud/vendedor-select.tsx` |
| Filtros na URL (voltar mantém o filtro) | `useFiltrosUrl` | `hooks/use-filtros-url.ts` |
| Situação ativo/inativo | `StatusDot` | `components/crud/status-dot.tsx` |
| Selo de status com cor | `Badge` | `components/ui/badge.tsx` |
| Relatório paginado | `RelatorioPaginado` + `PainelFiltros` + `SeletorColunas` | `components/relatorios/` |
| Confirmar ação | `confirmar()` | `components/ui/confirmar.tsx` |
| Data | `dataCivilBr` | `lib/data.ts` |
| Dinheiro, número, % | `moeda`, `numero`, `percentual` | `lib/formato.ts` |
| Código do cliente | `codigoClienteErp` | `lib/codigo-cliente.ts` |
| Carregando | `Skeleton` | `components/ui/skeleton.tsx` |
| Aviso de sucesso ou erro | `toast` (sonner) | |

Não crie uma versão local de nenhum destes. Se faltar algo, acrescente ao
componente compartilhado.

## Estrutura de uma tela

- **Título:** só na barra do topo (cadastro de menu). Nada de `<h1>` na página.
- **Listagem:** `CrudHeader` em cima e `EntityTable` embaixo. Sem `Card` em
  volta da tabela; sem segunda barra de ações. Lista que vem inteira da API
  usa `useListaLocal`, que entrega paginação e ordenação prontas para a tabela.
- **Seção dentro da tela** (ex.: "Coletas", "Histórico de envios"): rótulo
  `text-sm font-semibold` acima da `EntityTable`, sem `Card` em volta.
- **Tabela simples continua valendo** onde não é listagem: itens de um
  formulário (itens do orçamento), detalhe dentro de cortina ou diálogo (log de
  erros), fila de trabalho de um passo (arquivos a enviar) e quadro-resumo com
  linha de total (Acompanhamento, relatórios).
- **Formulário:** cortina (`Sheet`) ou janela, com o botão principal à direita
  no rodapé: **Cancelar** (outline) à esquerda dele, **Salvar** (principal).
- **Detalhe com várias partes:** abas (`Tabs`), não seções empilhadas sem fim.
- **Relatório:** `PainelFiltros` em cima, resultado embaixo, exportação e
  engrenagem de colunas no canto da tabela.

## Barra da listagem

Use `CrudHeader`.

- Busca à esquerda; ações agrupadas à direita.
- Filtros e ações específicas entram na propriedade `actions`, antes de
  **Atualizar** e da ação principal **Novo**, fornecidas pelo componente.
- Ações secundárias usam `Button variant="outline"`, no tamanho padrão.
  A criação usa o botão principal do próprio `CrudHeader`.
- Não coloque uma ação da listagem em uma segunda barra independente.
  A quebra de linha em telas estreitas é controlada pelo componente compartilhado.
- Filtros rápidos (`QuickFilterGroup`) e navegação de período podem ficar
  abaixo da barra, à esquerda.
- Ações de geração que exigem parâmetros abrem um diálogo com campos rotulados,
  validação pelo contrato compartilhado e botões Cancelar/Confirmar. Durante o
  processamento, impeça envios duplicados. Use os parâmetros enviados na
  mensagem de sucesso, sem depender de filtros que possam mudar enquanto a
  requisição roda.

Referência: `/admin/feriados` mantém **Gerar feriados nacionais**, **Atualizar**
e **Novo feriado** no mesmo `CrudHeader`.

## Filtros

- **Filtros de lista** ficam no botão **Filtros** (`FiltersPopover`), com o
  ponto indicando filtro ativo e **Limpar filtros** no fim. Com muitos campos
  (mais ou menos oito ou mais), o mesmo botão abre a cortina `FiltersSheet`:
  um campo por linha, rascunho e **Aplicar** (decisão do usuário, 13/12/2026,
  na Central de Notas).
- **Listagem não leva cartões de resumo em cima.** O que pede ação vira filtro
  rápido com a contagem ao lado; em vermelho quando é erro (mesma decisão).
- Intervalo tem um rótulo só (**Emitido entre**) e os dois campos na linha.
- **Seleção única frequente** (Todos/Ativos/Inativos, períodos curtos) usa
  `QuickFilterGroup`, à vista.
- **Relatórios** usam `PainelFiltros`, com os campos sempre visíveis e o
  resumo dos filtros aplicados.
- Rótulo de campo em cima do campo, curto, sem dois-pontos.
- Busca de cliente pesquisa razão social, nome fantasia e código; a de produto,
  código e descrição.
- **Nome do vendedor** em tela, relatório, exportação e e-mail é o **reduzido**
  (`nomeReduzido || nome`; no SQL, `COALESCE(NULLIF(v."nomeReduzido", ''),
  v."nome")`). O completo fica no cadastro de Vendedores e para desempatar
  reduzidos iguais (usuário, 16/12/2026).
- Filtro de **Vendedor** é sempre o `VendedoresMultiSelect`; vazio = toda a
  carteira. Nunca um `Select` simples com a lista de nomes.
- Campo que escolhe **um** vendedor (entregar um lead, dono de algo) usa o
  `VendedorSelect` (`components/crud/vendedor-select.tsx`): busca, só ativos
  do escopo, em ordem de nome, nome completo ao lado quando o reduzido se
  repete; `extras` para "Sem vendedor (na fila)" e `nomeAtual` para o
  vendedor que já não está na lista. Telas antigas com `Select` simples
  passam a ele quando forem mexidas.
  - `opcoes`: lista própria da tela (vendedores da UF escolhida, os dos pinos
    do mapa); sem ela, o escopo do usuário. Bloqueado aparece marcado.
  - `extras`: opções que não são vendedor, no topo ("Sem vendedor (fila)").
  - `compacto`: barra de filtros em linha (mapas, Leads) — botão baixo e
    lista por cima do mapa.
  - Na API, a consulta aceita `vendedorIds` (lista) e continua aceitando o
    `vendedorId` antigo; o serviço usa `vendedoresDoFiltro(query)` com
    `combinarFiltroVendedor`/`escopoDeLeituraDoDocumento`, que nunca alargam
    o escopo. No navegador, `apiFetch` manda lista separada por vírgula.
- Filtros que devem sobreviver ao "voltar" ficam na URL (`useFiltrosUrl`).

## Colunas e dados

- **Cliente:** como na Posição de Cliente — coluna **Código** (`font-mono
  text-xs`, formato de `codigoClienteErp`) e coluna **Razão Social** (`font-medium`).
  Nome fantasia, quando a tela precisar, em coluna própria **Nome Fantasia**.
  Cada tela mantém os dados que só ela tem.
- **Clicar no cliente** (fora de Cadastros > Clientes) abre a **Posição de
  Cliente em cortina** (`PosicaoClienteSheet`), nunca o cadastro para edição.
  O cadastro se vê de dentro da posição, pelo botão **Visualizar cliente**
  (só leitura). Regra do usuário de 04/12/2026.
- **Produto:** **Código** (`font-mono text-xs`) e **Descrição**.
- **Datas:** `dd/mm/aaaa`. Campo `@db.Date` no banco (emissão, vencimento,
  vigência, última compra) ou gravado à meia-noite UTC: sempre `dataCivilBr` —
  `toLocaleDateString` mostra o dia anterior no fuso de MT. Data e hora
  (`createdAt`, envio, acesso): `toLocaleString("pt-BR")`, que usa o fuso local.
- **Dinheiro:** `moeda()` — `R$ 1.234,56`, alinhado à direita (`text-right`),
  com o cabeçalho também à direita.
- **Quantidades e percentuais:** `numero()` / `percentual()`, à direita.
- **Vazio:** `—`, nunca célula em branco nem "null".
- **Situação ativo/inativo:** `StatusDot`. **Status de processo** (orçamento,
  pedido, lead): `Badge` com a cor fixa daquele status, definida uma vez num
  arquivo `*-status.ts` (exemplo: `components/crud/orcamento-status.ts`).
- Cabeçalhos abreviados seguem o que já existe: **Últ. Compra**, **Qtd.**,
  **Vl. Total**.
- No celular, a listagem usa `mobileCard` do `EntityTable`, com a mesma
  ordem de informação: identificação, situação, valores.

## Botões

| Ação | Variante |
|---|---|
| Principal da tela ou do formulário (Novo, Salvar, Gerar) | padrão (`default`) |
| Secundária (Atualizar, Exportar, Filtros, Cancelar) | `outline` |
| Ação em linha da tabela, ícone de barra | `ghost`, tamanho `icon` / `icon-sm` |
| Excluir, descartar | `destructive`, sempre com `confirmar()` |
| Navegar para outro lugar dentro do texto | `link` |

- Um único botão principal por área.
- Botão com texto leva o ícone à esquerda (`size-4`); botão só com ícone
  leva `Tooltip` e `aria-label`.
- Os textos são verbos no infinitivo: **Salvar**, **Excluir**, **Gerar**,
  **Exportar**. Nada de "OK" ou "Sim".
- **PDF e Excel só aparecem para quem tem `exportar` na rotina** (usuário,
  16/12/2026, módulo Administrativo; Relatórios e Consultas já eram assim):
  `hasPermission(rotina, "exportar")`. Arquivo gerado na API tem a mesma trava
  na rota. **Documento fiscal fica fora dela** (DANFE, DACTE, DANFSe, XML): quem vê a
  nota vê, imprime e baixa.
- Durante o envio, o botão fica desabilitado; o ícone pode girar
  (`animate-spin`).

## Confirmações

```tsx
import { confirmar } from "@/components/ui/confirmar";

if (!(await confirmar({
  titulo: "Excluir a foto?",
  descricao: "A foto sai do produto e não pode ser recuperada.",
  acao: "Excluir",
  destrutiva: true,
}))) return;
```

O título é a pergunta; a descrição, a consequência; o botão, o verbo. Sem
`descricao`, o diálogo separa sozinho: o título vai até o primeiro "?" e o
resto vira a descrição. `ConfirmarHost` fica no layout raiz, então vale também
nas páginas públicas (link do orçamento, segunda via).

## Textos, fontes e legendas

- Fonte única do tema — não troque família nem use tamanhos fora da escala
  do Tailwind (`text-xs`, `text-sm`, `text-base`...).
- Corpo das telas e tabelas: `text-sm`. Legendas, ajudas e totais secundários:
  `text-xs text-muted-foreground`.
- Títulos de seção dentro da tela: `text-sm font-semibold`.
- Códigos e números de documento: `font-mono text-xs`.
- Cores só pelas variáveis do tema (`primary`, `muted-foreground`, `success`,
  `destructive`, `warning`); nada de cor fixa (`#...`, `text-blue-600`) fora de
  gráfico.
- Legenda de gráfico e de mapa abaixo do conteúdo, em `text-xs`, com a mesma
  cor usada no desenho.
- Mensagem de lista vazia diz o porquê e o que fazer ("Nenhum orçamento no
  período. Mude o período nos Filtros.").
- Sucesso e erro de ação: `toast`, uma frase, sem ponto de exclamação.

## Ao revisar uma tela

- Título só na barra do topo?
- `CrudHeader` + `EntityTable`, sem barra ou tabela montada à mão?
- Filtros no padrão (Filtros / filtro rápido / PainelFiltros)?
- Cliente, produto, data, dinheiro e vazio nos formatos acima?
- Botões nas variantes certas, um principal só, textos no infinitivo?
- Confirmação por `confirmar()`?
- Celular conferido (`mobileCard`, quebra da barra)?
- Parâmetros que a tela usa no catálogo do botão **Parâmetros** (abaixo)?

## Parâmetros da tela

Pedido do usuário (2026-12-16): toda tela afetada por parâmetro mostra ao
administrador quais são e o valor em vigor, no botão **Parâmetros** da barra do
topo. O botão aparece sozinho; o que se faz é cadastrar, em
`packages/contracts/src/parametros-tela.ts`:

- **Parâmetro novo:** uma linha em `PARAMETROS_CATALOGO` (nome em linguagem de
  usuário, tipo e o padrão que o código usa) e a chave na rota de **cada** tela
  que ele afeta, em `PARAMETROS_POR_ROTA`.
- **Tela nova:** a rota em `PARAMETROS_POR_ROTA`, com os parâmetros que ela lê,
  inclusive os já existentes. Tela sem parâmetro não precisa de nada.
- **Não entra:** parâmetro que só se edita e se vê na própria tela de
  configuração (E-mail, SMS, Resumo por e-mail...). Vai na lista de exceções do
  teste, com o motivo.

O teste `parametros-tela.spec.ts`, da API, falha quando o código lê um parâmetro
que não está no catálogo nem nas exceções.

## Configuração de rotina: parâmetros e página por função

Decisão do usuário (2026-12-17): **configuração de rotina que puder ser
resolvida com parâmetro é parâmetro, não tabela**, e cada função ganha uma
**página de configuração** em Administração que reúne os parâmetros dela, como
E-mail, SMS e WhatsApp. Exemplos: Administração > Documentos Fiscais e
Administração > Entregas e Fretes.

- **Nada de tabela de um registro só ou de uma coluna só** (usuário,
  2026-12-17): configuração única da empresa (singleton) ou lista de um valor só
  é parâmetro. Ex.: a política de senha já foi uma tabela singleton global e
  virou parâmetros por empresa.
- **Parâmetro, não tabela:** liga/desliga, valores, endereço, usuário e senha de
  um serviço, prazos, listas curtas (separadas por ponto e vírgula) — tudo que é
  um valor por empresa. Tabela só quando há várias linhas com estrutura própria
  (ex.: uma configuração por transportadora, por perfil, por vendedor), e com o
  ok do usuário (regra de não duplicar tabelas).
- **Parâmetro novo:** migration que insere em `parametros_empresa` para todas as
  empresas (`ON CONFLICT DO NOTHING`), a mesma linha em `prisma/seed-base.ts` e o
  registro em `packages/contracts/src/parametros-tela.ts` (catálogo + rota das
  telas que ele afeta). Senha e token: tipo `senha` (gravado cifrado).
- **Página da função:** `apps/web/src/app/(app)/admin/<funcao>/page.tsx` com o
  componente `ConfiguracaoParametros`
  (`components/admin/configuracao-parametros.tsx`): seções com título,
  descrição e os campos (rótulo de usuário, ajuda, opções fechadas quando
  houver). Ele lê e grava pela API dos parâmetros, senha em branco mantém a
  atual. Ações próprias (ex.: "Testar a caixa") vão no `rodape` da seção.
- **Menu:** em `prisma/catalogo-sistema.ts`, módulo Administração, no grupo que
  couber (Integrações e IA, Comunicação...), seguido de `sincronizar-catalogo`.
- **Telas da função** continuam mostrando os mesmos parâmetros no botão
  Parâmetros da barra do topo; Administração > Parâmetros segue com a lista
  completa.

