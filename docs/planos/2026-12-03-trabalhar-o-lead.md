# Trabalhar o lead — ficha, etapas, kanban, automação e relatórios

Pedido do usuário em 2026-12-03 ("onde trabalhamos o lead?" → "o que um CRM de mercado
tem?" → "pesquise as melhores ferramentas e vamos adicionar funções iguais, inclusive
os relatórios" → "relatórios gerenciais só para supervisores e gerentes").

Situação: **Fases 1 a 4 implementadas em 03/12.** Commits: Fase 1 304776c9 + 4f3b9aae; Fase 2 a3b1b40a + c60e234d; Fases 3 e 4 af572da1 + 7fc4b935. Migrations `20261203120000`, `20261203190000`, `20261203220000` e `20261203230000` aplicadas em dev; API sobe, a varredura de avisos gravou avisos reais e o relatório foi conferido com os dados de dev. **Falta conferência visual e publicar.** Fica para depois: sugestão de próximo passo pela IA e resumo por e-mail.

## Problema

Em `/comercial/leads` o lead é só um cartão com botões que levam a outros lugares
(Agenda, Atendimento, Orçamento, Cliente). Não há onde voltar ao lead para ver o que já
foi feito, anotar e decidir o próximo passo, nem como medir o trabalho da equipe. Pesa
mais no lead da **Receita**: prospecção ativa, lead frio, muitas vezes sem telefone.

## Pesquisa (03/12)

| Ferramenta | O que tem de relevante para nós |
|---|---|
| **HubSpot** (objeto Lead, Sales Hub) | Etapas padrão **Novo → Tentativa → Conectado → Qualificado/Desqualificado**, que **avançam sozinhas pela atividade** do vendedor; "espaço de prospecção" só com os leads do vendedor e **próxima atividade sugerida**; relatório de funil por etapa |
| **Pipedrive** (Leads Inbox) | Caixa própria para lead não qualificado, separada do funil de negócios; anotação, atividade e e-mail pelo próprio lead; **anotação fixada** e próximas atividades em destaque ("Focus"); **etiquetas** e filtros salvos; histórico; arquivar; relatório de **conversão por origem** e tempo até converter; Pulse (IA) sugere a próxima ação |
| **Salesforce / Dynamics** | **Regras de distribuição** (território, segmento, rodízio, dono padrão); **detecção de duplicados** que barra a qualificação |
| **RD Station CRM** | Vários funis; **tarefas por regra** e **cadências** (sequência de tarefas); automação que move etapa, cria tarefa, troca dono; relatórios de volume por etapa, tarefas e **motivos de perda** |
| **Agendor** | Calendário de atividades com lembretes, **registro de ligação**, mapa de vendas, KPIs, **resumo semanal/mensal por e-mail**; assistente que sugere próximos passos pelo WhatsApp |
| **Relatórios** (Pipedrive, HubSpot, Followup Boss, Zenoti) | **Velocidade de resposta** (até o 1º contato, por canal); **conversão por origem**; **tempo médio em cada etapa**; tempo até converter; painel do gestor com **ranking por vendedor** (recebidos, convertidos, taxa, tempo) |

Fontes: pipedrive.com (features/manage-leads-deals, support: leads-inbox, insights
lead conversion), knowledge.hubspot.com (manage-leads) e community.hubspot.com (Lead
Management in Prospecting Workspace), rdstation.com (produtos/crm, automação, funil),
agendor.com.br (soluções), help.followupboss.com, help.zenoti.com, geckoboard.com.

## O que já temos (03/12)

- Lead único para WhatsApp, Receita e manual; temperatura com o motivo da IA;
  situação `novo | em_atendimento | convertido | descartado`.
- Distribuição pela supervisão (individual, em lote pelo mapa, sugestão por região),
  "Assumir", `assumidoEm`, `primeiroAtendimentoEm`, aviso no sino ao vendedor.
- `lead_eventos` (linha do tempo) e `lead_distribuicoes`.
- Atividade ligada ao lead (exige vendedor), WhatsApp, orçamento e "Virar cliente"
  a partir do lead; descarte com motivo de lista e reabertura.
- CNPJ único por empresa, ligação automática ao cliente com o mesmo CNPJ.
- Mapa de Leads com as mesmas ações; ficha da Receita.

## Decisões do usuário (03/12)

- **A.** O lead pode ser trabalhado **antes de ser atribuído** (supervisão/admin
  registra contato, anotação, próximo passo e etapa no lead da fila).
- **B.** Próximo passo é **opcional**, mas tudo gera **evidência** (quem, quando, o
  quê) e o **tempo entre etapas** fica medido.
- **C.** Etapas com tela **tipo Kanban**.
- **D.** **Sem serviços externos** por enquanto (nada de enriquecimento pago).
- Relatórios **gerenciais, só para supervisores e gerentes**.

## Fase 1 — Trabalho diário (em implementação)

### 1.1 Etapas + Kanban
- Campo `etapa` no lead: `novo → tentando_contato → em_conversa → qualificado`
  (as padrão do HubSpot). `etapaEm` guarda desde quando está nela.
- `situacao` continua dizendo aberto/convertido/descartado; a etapa vale enquanto
  aberto.
- **Avança sozinha**: primeira tentativa registrada → *tentando contato*; resultado
  "falou com o responsável", conversa de WhatsApp ou orçamento → *em conversa*.
  Nunca volta sozinha. *Qualificado* é do vendedor.
- **Toda troca vira evento `etapa`** com de/para e o tempo que ficou na anterior
  (decisão B) — é o dado dos relatórios de tempo por etapa.
- Leads existentes: quem já tem `primeiroAtendimentoEm` começa em *tentando
  contato*; os demais em *novo*.
- **Kanban** na própria tela de Leads (alternância Lista | Kanban): uma coluna por
  etapa, só abertos, arrastar troca a etapa; cartão com temperatura, dono, próximo
  passo e há quanto tempo está na etapa; mesmos filtros da lista.

### 1.2 Registrar contato (evidência)
- Botão **"Registrar contato"**: canal (ligação, WhatsApp, e-mail, visita) +
  resultado em um clique — falou com o responsável / falou com outra pessoa / não
  atendeu / caixa postal / número errado / pediu retorno — + observação opcional.
- Grava evento `contato` (quem, quando, canal, resultado), soma `tentativas`,
  atualiza `ultimoContatoEm`.
- Com dono: o primeiro contato marca `primeiroAtendimentoEm` (regra atual).
- "Número errado" oferece apagar o telefone. "Pediu retorno" abre o próximo passo.

### 1.3 Próximo passo
- No próprio lead (`proximoPassoEm`, `proximoPassoTipo`, `proximoPassoDescricao`) —
  e não como atividade da Agenda, porque atividade exige vendedor e a decisão A pede
  trabalhar o lead da fila. Um por lead (como a "próxima atividade" do Pipedrive).
- Opcional (decisão B). Registrar um contato encerra o passo atual; o mesmo diálogo
  oferece marcar o seguinte.
- Cartão mostra "Próximo: ligar — amanhã 10h" (vermelho se vencido; "sem próximo
  passo" quando vazio). Filtros: **atrasados**, **hoje**, **sem próximo passo**.
- Cada marcação/limpeza vira evento `proximo_passo`.

### 1.4 Ficha do lead
- Cortina lateral ao clicar no cartão (lista, Kanban e Mapa de Leads abrem a mesma).
- Cabeçalho (nome, temperatura, etapa, dono, origem) + ações que já existem.
- Próximo passo em destaque; **anotação fixada** (Pipedrive).
- **Anotar**: texto livre que vira evento `anotacao` (autor e data).
- **Linha do tempo** com filtro (contatos, anotações, etapas, distribuição, tudo).
- Substitui o diálogo "Histórico".

### Acesso (código, não prompt)
Mesma regra do `PATCH /leads/:id`: quem distribui mexe em qualquer lead (inclusive
da fila — decisão A); quem não distribui só nos leads dele. Escrita exige
`leads.editar`.

## Fase 2 — Organização (implementada em 03/12)

Decisões de implementação: etiquetas são criadas/alteradas só por quem distribui (a API confere) e aplicadas por quem trabalha o lead; criar lead usa a permissão `leads.editar` (não há `leads.cadastrar` no catálogo); mesclar não apaga — o duplicado fica descartado com `mescladoEmId`; duplicados de outra carteira aparecem só como contagem; pessoas viram `cliente_contatos` na conversão (e-mail repetido fica de fora, sem segundo principal).


- **Etiquetas** livres por empresa (Pipedrive), com cor; filtro por etiqueta.
- **Visões salvas**: filtros com nome, por usuário ("meus atrasados", "quentes sem
  contato").
- **Contatos do lead**: várias pessoas (dono, comprador) com cargo, telefone, e-mail;
  viram `cliente_contatos` ao virar cliente.
- **Duplicados**: aviso quando telefone/CNPJ já é de outro lead ou de cliente;
  **mesclar** dois leads (linha do tempo junta).
- **Novo lead manual** pela tela (origem `manual`).

## Fase 3 — Automação e alertas (implementada em 03/12)

Como ficou: cadência = sequência de passos (dia, o quê), aplicada pela ficha ou em lote; cada contato registrado marca o passo seguinte (o passo marcado à mão vence, mas a cadência anda), falar com o responsável encerra. Rodízio na distribuição em lote, equilibrando pela carga de leads abertos. Avisos **consolidados por pessoa e período** (um por lead enterraria o sino): passo vencido/hoje (diário; no lead da fila vai a quem marcou), não assumido há `LEAD_AVISO_NAO_ASSUMIDO_HORAS` (diário, vendedor e superior), sem contato há `LEAD_AVISO_PARADO_DIAS` (semanal), resumo de segunda (só sino, sem push). Liga/desliga: `LEAD_AVISOS_LIGADOS`. Resumo por e-mail e sugestão pela IA ficaram de fora.


- **Cadências**: modelo de sequência (ex.: dia 0 WhatsApp, dia 2 ligação, dia 5
  visita); ao aplicar num lead, cada contato registrado marca o próximo passo seguinte
  sozinho. Parar ao converter/descartar.
- **Distribuição automática**: por região de atuação (já existe a sugestão) e
  **rodízio** entre vendedores escolhidos; dono padrão quando nenhuma regra serve.
- **Alertas no sino** (com prazos em parâmetro): lead novo na fila há X h; entregue e
  não assumido há X h; próximo passo vencido; sem contato há X dias.
- **Resumo semanal** no sino (e por e-mail, se o SMTP estiver configurado) para
  vendedor e supervisão.
- **Sugestão de próximo passo pela IA** a partir da conversa (Agendor/Pipedrive) —
  depois das cadências.

## Fase 4 — Relatórios (implementada em 03/12)

Tela CRM > Relatórios de Leads (`/comercial/leads/relatorios`), rotina `leads-relatorios` para Supervisor, Gerente, Diretor e administradores (migration + catálogo + `SUPERVISAO_PERMISSOES`). Forma: números, tabelas e barras de uma cor. "Safra" = leads que entraram no período.


**Relatórios gerenciais: só supervisores e gerentes** (decisão de 03/12). Rotina
própria de permissão (Supervisor, Gerente, Diretor, Administrador), e a API confere
também que o usuário **distribui** (tem equipe abaixo ou não tem limite de carteira) —
vendedor sem equipe não acessa, nem com a permissão dada por engano. Recorte pela
hierarquia (`resolverEscopoVendedores`): o supervisor vê a equipe, o gerente tudo
abaixo dele.

O vendedor não tem relatório: acompanha o próprio trabalho na lista e no Kanban
(contadores por etapa, filtros de atrasados e sem próximo passo).

### Supervisor — "Equipe"
- Tabela por vendedor: recebidos, assumidos, tempo até assumir, tempo até o 1º
  contato, tentativas por lead, convertidos, descartados (por motivo), taxa,
  atrasados.
- Fila sem dono: quantidade e idade.
- Leads parados (sem contato há X dias) por vendedor.

### Gerente — "Funil de leads"
- **Funil por etapa** com a taxa de passagem entre etapas.
- **Tempo médio em cada etapa** (dos eventos `etapa`).
- **Conversão por origem** (WhatsApp × Receita × manual) e por CNAE/município/região.
- **Motivos de perda**.
- **Velocidade de resposta × conversão** (faixas: < 1 h, < 1 dia, < 3 dias, mais).
- Evolução mensal (novos, convertidos, taxa) e ranking de equipes.
- **Resultado dos convertidos**: orçamentos gerados a partir do lead e faturamento do
  cliente depois da conversão.

A Fase 1 é pré-requisito: etapas, contatos e eventos com data são os dados que esses
relatórios leem.

## Fora por ora

Enriquecimento pago, telefonia integrada, envio de e-mail pela plataforma, pontuação
numérica de lead (a temperatura da IA continua).

## Entrega

Cada fase (ou bloco grande dela): commit no main, nota em `historico-versoes.ts`,
conferência visual antes de publicar.

## Conteúdo pronto (pedido de 03/12, commit 4376f783)

"Algumas cadências, etiquetas e visões iniciais para ajudar o uso e o entendimento."

- **Cadências** (por empresa): Prospecção (lead frio) — 5 passos em 20 dias;
  Lead quente (pediu contato) — 4 passos em 7 dias; Reativação (lead parado) —
  3 passos em 10 dias.
- **Etiquetas** (por empresa): Indicação, Grande potencial, Compra de
  concorrente, Pediu amostra, Rede / várias lojas, Retomar mais tarde.
- Fonte única: `src/modules/leads/conteudo-inicial-leads.ts`. Entra pela
  migration `20261204120000_leads_conteudo_inicial` (empresas existentes), pela
  criação de empresa e, ao subir a API, nas empresas sem a marca
  `LEAD_CONTEUDO_INICIAL` (as do seed — o seed não pode importar de `src/`).
  Com a marca, a empresa que excluiu não recebe de novo.
- **Visões prontas** (na tela, iguais para todos): Para fazer hoje, Atrasados,
  Sem próximo passo, Funil no Kanban, Quentes em atendimento, Prospecção
  (Receita) no Kanban; para a supervisão, Fila sem vendedor e Entregues e não
  assumidos.

## O que oferecer ao lead (pedido de 07/12)

"Usar a sugestão de venda no lead com base nos CNAEs do lead."

- `GET /leads/:id/sugestao`, calculado na hora (nada gravado), pelo mesmo motor da
  sugestão de compra (`SugestaoCompraService.paraLead`). Mesmo recorte de quem vê o lead.
- Até 10 produtos da **atividade principal** (degraus subclasse → classe → grupo) e
  até 10 das **secundárias** (só subclasse exata, com pelo menos 5 clientes que
  compraram: empresa registra CNAE secundário que não exerce).
- Preço da tabela padrão da praça do lead, a mesma do orçamento avulso.
- Aparece na ficha do lead aberto (seção "O que oferecer") e na aba Sugestão do
  orçamento feito para o lead.
- Testado em dev com CNAEs simulados (transação desfeita): 0,6 s. Falta conferência
  visual e publicar.

## Ajustar os dados e cadência (pedido de 07/12)

- Botão **Dados**: edita também empresa, nome do contato, telefones, e-mail, interesse
  e temperatura. O histórico separa "completou" (estava vazio) de "alterou".
- Passo de cadência com a hora já passada não nasce mais atrasado: fica para hoje às
  18h; com menos de 1 h até lá, ou no fim de semana, para as 9h do próximo dia útil.
- Aplicar cadência pergunta antes. Retirar tira também o passo que ela marcou; o
  marcado à mão fica.
- Sugerido e ainda não aprovado: lista de orçamentos na ficha, anexos e ficha em abas.

## Temperatura, orçamento e escolha do vendedor (pedido de 09/12)

- Ficha do lead: seletor de **temperatura** ao lado da etapa (quem edita, lead aberto).
- Botão **Orçamento** sempre visível para quem cadastra orçamento; lead sem vendedor
  avisa para escolher o vendedor primeiro, porque o orçamento fica na carteira dele.
- O aviso "Atrasado: WhatsApp — 07/12 17:35" não era defeito: a cadência foi aplicada
  antes da correção de f8888c16. Some com Retirar, Registrar contato ou Trocar passo.
- Escolha de **um** vendedor virou componente padrão, o `VendedorSelect`
  (`components/crud/vendedor-select.tsx`). Ele tem busca, lista só os ativos do escopo
  em ordem de nome e mostra o nome completo quando dois FABIO se repetem. Já está no
  cartão, na distribuição em lote e no "Entregar a" do novo lead. A tela de leads
  passou a usar `useVendedoresEscopo` no lugar de `/escopo/vendedores`.
- Commits dc35c873 + f21295ef (notas). Falta conferência visual e publicar.
