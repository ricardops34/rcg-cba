# Trabalhar o lead (ficha, tentativas, próximo passo, etapas, telefone)

Pedido do usuário em 2026-12-03. Situação: **plano, aguardando as decisões abaixo**.
Nada implementado.

## Problema

Em `/comercial/leads` o lead é só um cartão com botões que levam a outros lugares
(Agenda, Atendimento, Orçamento, Cliente). Não há onde o vendedor **volte** ao lead
para ver o que já foi feito, anotar e decidir o próximo passo — que é como os CRMs de
mercado (Salesforce, HubSpot, Pipedrive, RD Station CRM, Agendor) organizam o trabalho.

Pesa mais no lead da **Receita**: prospecção ativa, lead frio, muitas vezes sem
telefone. São várias tentativas até falar com alguém, e hoje nenhuma delas fica
registrada de forma simples.

## O que já existe (03/12)

- `leads`: dono (`vendedorId`), `assumidoEm`, `primeiroAtendimentoEm`, temperatura
  com motivo da IA, situação `novo | em_atendimento | convertido | descartado`,
  `observacao` (um texto só), telefone opcional, `email`, `telefone2`, dados da Receita.
- `lead_eventos`: linha do tempo (coletado, distribuído, assumido, atividade,
  whatsapp, orçamento, convertido, descartado, reaberto…) — mostrada no diálogo
  "Histórico", só leitura.
- `atividades.leadId`: atividade ligada ao lead, com `tipo` (ligação, reunião,
  e-mail, visita, tarefa, retorno WhatsApp) e `dataVencimento`. **Exige
  `vendedorId`** — por isso o botão "Atividade" só aparece com o lead entregue.
- Descarte com motivo de lista ("Não virou cliente") e reabertura.
- Ações em `apps/web/src/components/comercial/lead-acoes.tsx`, usadas na lista e no
  balão do Mapa de Leads.

## Proposta

### 1. Ficha do lead

Cortina lateral ao clicar no cartão (lista e Mapa de Leads abrem a mesma):

- **Cabeçalho**: nome, temperatura, etapa, dono, origem; os botões que já existem.
- **Dados**: o que hoje está no diálogo "Dados" (Receita, CNPJ, endereço), editável
  por quem pode.
- **Linha do tempo**: `lead_eventos` + atividades + anotações, do mais recente para
  o mais antigo, com filtro por tipo.
- **Anotar**: campo de texto no topo da linha do tempo. Grava como evento novo
  (`anotacao`), não no `observacao` — anotação tem autor e data.
- **Próximo passo** (item 3) em destaque.

O diálogo "Histórico" deixa de existir; o cartão continua com os atalhos.

### 2. Registrar tentativa de contato

Botão **"Registrei contato"** na ficha e no cartão: canal (ligação, WhatsApp,
e-mail, visita) + resultado em um clique:

- falou com o responsável / falou com outra pessoa / não atendeu / caixa postal /
  número errado / pediu retorno.

Grava atividade **já concluída** ligada ao lead + evento na linha do tempo. "Pediu
retorno" abre direto o próximo passo. "Número errado" oferece apagar o telefone.
A primeira tentativa marca `primeiroAtendimentoEm` (já é a regra para atividade).

### 3. Próximo passo

- É a **atividade aberta mais próxima** do lead — não um campo novo.
- O cartão mostra: "Próximo: ligar — amanhã 10h", em vermelho quando vencido, e
  "sem próximo passo" quando não houver.
- Filtros na lista: **atrasados**, **sem próximo passo**, **hoje**.
- Ao registrar uma tentativa ou concluir uma atividade, a tela pergunta "qual o
  próximo passo?" (pode pular — ver decisão B).

### 4. Etapas

Campo novo `etapa` no lead, enquanto ele está aberto:

`novo → tentando contato → em conversa → qualificado`

- Avança sozinha quando dá: primeira tentativa → *tentando contato*; resultado
  "falou com o responsável" ou conversa respondida → *em conversa*. *Qualificado*
  é decisão do vendedor.
- `situacao` continua dizendo se o lead está aberto, convertido ou descartado; a
  etapa só vale enquanto está aberto.
- Filtro por etapa na lista; quadro de colunas é a decisão C.

### 5. Completar telefone

- Na ficha, telefone/e-mail/contato editáveis (hoje só pelo "Dados").
- **Contatos do lead**: mais de uma pessoa (dono, comprador), com nome, cargo,
  telefone e e-mail; ao virar cliente, viram `cliente_contatos`.
- Serviço externo para achar telefone fica fora por ora (decisão D).

## Fora deste plano

Cadência automática, alerta de lead parado no sino, relatórios de conversão por
origem e motivo de perda. Entram depois que 1–5 estiverem em uso.

## Decisões pendentes do usuário

- **A. Lead na fila (sem vendedor)**: supervisão/admin pode registrar tentativa e
  próximo passo nele? Hoje atividade exige vendedor. Opções: (a) não — só depois de
  entregar; (b) sim, e a atividade fica em nome de quem registrou.
- **B. Próximo passo obrigatório?** Ao registrar tentativa: obrigar a marcar, ou
  só sugerir.
- **C. Etapas**: só filtro na lista, ou também quadro de colunas arrastável?
  E os nomes das etapas acima servem?
- **D. Telefone por serviço externo**: deixar só manual por enquanto?

## Ordem de entrega sugerida

1. Ficha + anotação (1) — base para o resto.
2. Tentativa + próximo passo (2 e 3).
3. Etapas (4).
4. Contatos do lead (5).

Cada passo: commit no main ao terminar, nota em `historico-versoes.ts`, conferência
visual antes de publicar.
