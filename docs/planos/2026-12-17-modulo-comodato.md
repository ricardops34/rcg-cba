# Módulo Comodato: solicitação, contrato, aditivo, retirada e manutenção

Status: **proposta (17/12/2026), em aprovação.** Nada foi programado.

**Onde paramos:** o PDF vai para aprovação. Quando voltar, gravar as respostas na seção 8 e
começar pela Fase 0 e pela Fase 1. As decisões 5 e 6 já têm parte respondida.

Pedido do usuário: novo módulo para controlar o comodato do começo ao fim —
solicitação aprovada pelo cliente, contrato, aditivos, retirada com termo e nota
de retorno, e manutenção com ordem de serviço, peças e substituição.

Resumo para aprovação, em PDF:
[2026-12-17-modulo-comodato-aprovacao.pdf](2026-12-17-modulo-comodato-aprovacao.pdf).

Complementa [equipamentos-comodato.md](equipamentos-comodato.md) (cadastro dos
equipamentos, saldo, baixa e aviso "sem consumo"), que continua valendo.

## 1. Situação de hoje (medida na base de dev, cópia da produção)

| O que | Número |
|---|---|
| Notas de remessa (CFOP 5908/6908), desde 2009 | 5.294; 382 em 2025 e 278 em 2026 até setembro |
| Clientes com equipamento em poder, pelo saldo das notas | 1.408 |
| Pares cliente × equipamento com saldo | 5.243 (33.034 unidades) |
| Pares com saldo **negativo** (voltou mais do que saiu) | 99 |
| Notas de retorno de 2023 a 2026 | 303: **293 de emissão própria**, 10 emitidas pelo cliente |
| Itens de retorno com a nota de origem preenchida | 0 (falta reenviar as notas de entrada) |
| Contratos registrados | nenhum: só existe a nota |

Três conclusões que moldam o plano:

1. **Emissão própria é o caminho principal do retorno.** A nota do cliente é a
   exceção, e não o contrário.
2. **Há 1.408 clientes sem contrato no sistema.** Sem uma carga inicial, o módulo
   nasceria só com o que for novo, e a retirada de equipamento antigo não teria
   contrato para baixar.
3. **O ERP já distingue o pedido de comodato** (`C5_YTPVEN = 04`), mas a integração
   manda sempre `01` (venda) e usa o TES de venda do produto. Isso precisa mudar
   antes do primeiro pedido.

## 2. Fluxo geral

```mermaid
flowchart TD
    S["SOLICITAÇÃO<br/>cliente, equipamentos, consumíveis"] --> AI{"Aprovação<br/>interna"}
    AI -- devolve --> S
    AI -- aprova --> AC{"Cliente aprova<br/>pelo link"}
    AC -- recusa, com motivo --> SF["Recusada"]
    AC -- aprova --> T{"Cliente já tem<br/>contrato vigente?"}
    T -- não --> C["CONTRATO gerado<br/>a partir da solicitação"]
    T -- sim --> AD["ADITIVO<br/>anexado ao contrato"]
    C --> AS{"Assinatura do cliente<br/>e conferência interna"}
    AD --> AS
    AS -- aprovado --> PV["Pedido de venda<br/>tipo Comodato no ERP"]
    PV --> NF["Nota de remessa<br/>CFOP 5908 / 6908"]
    NF --> EP(["EQUIPAMENTO EM PODER DO CLIENTE"])

    EP --> R["RETIRADA<br/>itens que voltam"]
    EP --> M["MANUTENÇÃO<br/>ordem de serviço"]

    R --> TR["Termo de retirada<br/>assinado pelo cliente"]
    TR --> AR{"Conferência<br/>e aprovação"}
    AR --> NR["Nota de ENTRADA do retorno<br/>CFOP 1909 / 2909<br/>emissão própria ou do cliente"]
    NR --> FIM(["Saldo do contrato baixado"])
    FIM -. saldo zero .-> ENC["Contrato encerrado"]

    M --> RES{"Resultado"}
    RES -- consertado --> EP
    RES -- trocado --> SUB["Retirada + aditivo<br/>gerados juntos"]
    SUB --> R
    SUB --> AD
    RES -- sem conserto --> R
```

## 3. Cada documento, passo a passo

### 3.1 Solicitação de Comodato

```mermaid
stateDiagram-v2
    [*] --> Rascunho
    Rascunho --> EmAprovacao: enviar para aprovação
    EmAprovacao --> Rascunho: devolvida com motivo
    EmAprovacao --> EnviadaAoCliente: aprovada, gera o link
    EnviadaAoCliente --> Aprovada: cliente aprova
    EnviadaAoCliente --> Recusada: cliente recusa
    EnviadaAoCliente --> Vencida: passou da validade
    Aprovada --> [*]: vira contrato ou aditivo
```

- **Conteúdo:** cliente, contato que assina, local de instalação, equipamentos
  (quantidade), consumíveis (quantidade, prazo e valor previsto) e
  justificativa.
- **Consumíveis:** a tela sugere os produtos aplicáveis do equipamento, que já são
  cadastrados em Equipamentos de Comodato. Eles são **compromisso de compra**: não
  entram na remessa, são vendidos por orçamento normal. Comodato é empréstimo de bem
  que volta, e consumível não volta.
- **Retorno do investimento:** custo dos equipamentos ÷ compra mensal prevista, com
  o histórico de compras do cliente ao lado, para quem aprova decidir. Só quem aprova
  vê: mostra custo.
- **Aprovação interna** (acrescentada por mim, ver decisão 1): evita oferecer ao
  cliente um equipamento que a empresa não quer ceder.
- **Link do cliente:** o mesmo do orçamento. Responde uma vez, recusa exige motivo e
  alteração na solicitação derruba o link.

#### 3.1.1 Armazém e saldo do equipamento

Decisão do usuário (17/12/2026): os equipamentos de comodato ficam em **armazéns
específicos, com saldo**, e a inclusão da solicitação apresenta a escolha do armazém com o
saldo do equipamento em cada um.

Ao incluir o equipamento, a tela mostra uma linha por armazém de comodato:

| Coluna | De onde vem |
|---|---|
| Armazém | código e nome |
| Saldo | saldo físico do ERP |
| Comprometido | quantidades de outros contratos e aditivos aprovados, ainda sem pedido no ERP |
| Disponível | disponível do ERP (já desconta reserva e pedido) − comprometido |

- A escolha é **por item**: equipamentos da mesma solicitação podem sair de armazéns
  diferentes, e a mesma quantidade pode ser dividida entre dois.
- Vem selecionado o armazém com saldo suficiente; havendo mais de um, a pessoa escolhe.
- Aparece a hora da última atualização do saldo. Na aprovação do contrato o saldo é
  conferido de novo, e o armazém pode ser trocado até ali.
- **Sem saldo** (proposta, decisão 11): permite solicitar com aviso, e o pedido só vai ao
  ERP quando houver saldo.
- O armazém escolhido vai no item do pedido (`C6_LOCAL`). Hoje a integração manda sempre o
  armazém padrão do produto, que em 65 dos 267 equipamentos é o de **revenda**.
- A mesma escolha vale no aditivo e na substituição. Na **retirada**, escolhe-se o armazém
  de **entrada**, conforme o estado: comodato, ou comodato com defeito.

**O que falta para isso funcionar** (conferido na base de dev):

- O ERP tem os armazéns `12 COMODATO` e `14 COMODATO DEFEITO` (e os antigos `02` e `04`),
  mas **a plataforma não recebe o saldo deles**: só chega o do `11 REVENDA`, por decisão de
  26/09/2026 (`MV_BJAPI16`).
- Precisa de um parâmetro novo no ERP com os armazéns de comodato (o próximo livre,
  `MV_BJAPI18`, a confirmar) e da marca `armazens.comodato`, ao lado da `revenda` que já
  existe. Nenhuma tabela nova: o saldo continua em `estoques`.
- **Cuidado com a ordem.** Na base de dev todos os armazéns estão marcados como revenda,
  inclusive os de comodato. Se o saldo de comodato chegar antes de corrigir essa marca, ele
  soma no estoque de venda do orçamento. Sequência: compilar, reenviar **armazéns**,
  conferir as marcas e só então enviar o **estoque**.
- Armazém de comodato continua fora da tela de Estoque, do orçamento e dos relatórios de
  venda, que filtram só revenda.

### 3.2 Contrato de Comodato

```mermaid
stateDiagram-v2
    [*] --> AguardandoAssinatura: solicitação aprovada
    AguardandoAssinatura --> EmConferencia: cliente assinou
    EmConferencia --> AguardandoAssinatura: devolvido
    EmConferencia --> Vigente: aprovado, gera o pedido
    AguardandoAssinatura --> Cancelado
    Vigente --> Encerrado: saldo zerado e encerramento confirmado
```

- **Um contrato vigente por cliente** (por CNPJ/loja). Equipamento novo entra por
  aditivo.
- O texto sai de um **modelo da empresa**, com os campos preenchidos e a relação de
  equipamentos em anexo (PDF).
- **Valor do equipamento (decisão do usuário, 17/12/2026): custo da última compra + um
  percentual informado na geração do contrato.** Ver 3.2.1.
- A aprovação grava o pedido na fila do ERP. Ela **não** muda o saldo: quem muda é a
  nota de remessa autorizada.
- A tela do contrato tem quatro quantidades por equipamento: **contratada, enviada,
  devolvida e em poder**. Contratada diferente de enviada é pendência visível.

#### 3.2.1 Valor do equipamento

`valor unitário = custo da última compra × (1 + percentual ÷ 100)`

- **Custo da última compra** (decisão do usuário, 17/12/2026): valor unitário do
  equipamento na nota de entrada de compra mais recente. Sai das notas que a
  plataforma já recebe; devolução e retorno de comodato não contam. A nota e a data
  usadas ficam registradas no item.

- O percentual vem preenchido com o parâmetro **`COMODATO_PERC_SOBRE_CUSTO`**
  ("Percentual de referência sobre o custo do equipamento") e pode ser alterado por
  quem gera o contrato. O mesmo vale para o aditivo.
- Custo, percentual e valor ficam **gravados no item** quando o contrato é gerado.
  Mudança posterior de custo ou do parâmetro não altera contrato existente.
- O mesmo valor vai para o contrato, o pedido e a nota de remessa. A nota de retorno
  usa o valor da remessa de origem.
- **O cliente só vê o valor final**, e o vendedor também: custo e percentual aparecem
  apenas para quem gera ou aprova o contrato, e a API não os devolve aos demais.
- **Equipamento sem compra registrada não gera contrato sozinho:** a tela aponta o
  item e pede o custo a quem gera, registrando quem informou. Na base de dev, 204 dos
  267 equipamentos têm compra; dos 73 que saíram em comodato em 2026, 66 têm.
- **Referência para o parâmetro:** nas 578 linhas de remessa de 2026 com compra
  conhecida, o valor da nota foi em geral 2,8 vezes o custo da última compra (cerca de
  +180%); metade ficou entre 2,4 e 3,2 vezes.
- A definir: se o IPI e o frete da compra entram no custo (107 dos 204 tiveram IPI).

### 3.3 Aditivo

- Mesmo caminho da solicitação, já ligado ao contrato: aprovação interna → cliente →
  assinatura → pedido → nota.
- Numeração por contrato: `Contrato 125 — Aditivo 03`.
- Pode também mudar vigência ou a condição de consumo sem mexer em equipamento; nesse caso
  não gera pedido.

### 3.4 Retirada

```mermaid
flowchart LR
    A["Solicitada<br/>itens e motivo"] --> B["Autorizada<br/>e agendada"]
    B --> C["Coletada<br/>estado de cada item, fotos"]
    C --> D["Termo assinado<br/>pelo cliente"]
    D --> E{"Quem emite<br/>a nota?"}
    E -- "emissão própria" --> F["ERP gera a nota<br/>de entrada 1909 / 2909"]
    E -- "cliente emite" --> G["Nota do cliente 5909 / 6909<br/>chega pela Central de Notas"]
    G --> I["Lançada no ERP como<br/>nota de entrada 1909 / 2909"]
    F --> H["Concluída<br/>saldo baixado"]
    I --> H
```

- A tela só oferece itens **com saldo no cliente** e mostra de qual remessa saíram,
  da mais antiga para a mais nova.
- **Quantidade coletada pode ser menor que a pedida.** Para o que faltar: continua em
  poder, ou é perda/dano, que vira baixa com motivo e, se for o caso, cobrança.
- O **termo de retirada** é gerado na coleta e assinado na tela do celular ou no papel
  fotografado.
- **A nota de retorno é sempre documento de entrada** (usuário, 17/12/2026), de emissão
  própria ou do cliente: fica em Notas de Entrada, e é a entrada lançada que baixa o
  saldo. A nota do cliente apenas recebida da SEFAZ ainda não baixa.
- A retirada só conclui com essa nota de entrada. Equipamento recolhido sem nota fica na
  lista **"Coletado sem nota"**.
- **Nota do cliente:** a Central de Notas já busca os documentos na SEFAZ; o módulo
  casa pelo cliente, produto e nota de origem e pede confirmação.

### 3.5 Manutenção (ordem de serviço)

```mermaid
flowchart TD
    O["Aberta<br/>equipamento, defeito, prioridade"] --> P["Agendada<br/>técnico e data"]
    P --> X["Em atendimento<br/>laudo, peças, fotos"]
    X --> Q{"Solução"}
    Q -- "consertado no local" --> Z["Concluída<br/>assinatura do cliente"]
    Q -- "troca por igual" --> I["Retirada + remessa<br/>mesmo produto, outra série"]
    Q -- "troca por diferente" --> J["Retirada + aditivo<br/>aprovados juntos"]
    Q -- "sem conserto" --> K["Retirada<br/>ou baixa por perda"]
    I --> Z
    J --> Z
    K --> Z
```

- **Quem abre:** vendedor, administrativo ou supervisor. Cliente por WhatsApp ou
  portal fica para depois.
- **Peças:** produto e quantidade, marcadas como **por conta da empresa** ou
  **cobradas** (mau uso). As cobradas geram um orçamento comum, pelo fluxo que já
  existe.
- **Troca por diferente:** a ordem gera os dois documentos de uma vez, ligados a ela;
  o cliente assina **um termo de substituição**, e a ordem só conclui com as duas
  notas.
- **Troca por igual:** o contrato não muda, então não há aditivo; as notas de retorno
  e de remessa continuam necessárias.
- O histórico por equipamento mostra quantas ordens e quanto em peças ele consumiu.

### 3.6 Efeito no controle de comodato que já existe

Decisão do usuário (17/12/2026): **o envio e a retirada alteram o controle atual** —
aba Equipamentos da Posição de Cliente, saldo, baixas e aviso "sem consumo". O módulo
não cria um segundo controle.

| Momento | Saldo em poder | O que o controle atual passa a mostrar |
|---|---|---|
| Contrato ou aditivo aprovado | não muda | "A enviar", com o número do contrato |
| Nota de remessa emitida (5908/6908) | **sobe** | a remessa, ligada ao contrato ou aditivo |
| Retirada autorizada | não muda | "Em retirada"; a quantidade fica reservada |
| Equipamento coletado, sem nota | não muda | "Coletado, aguardando nota" |
| Nota de entrada do retorno (1909/2909) | **desce** | o retorno, ligado à remessa e à retirada |
| Perda ou dano na retirada | **desce** | uma baixa, com o motivo e a retirada de origem |
| Troca de equipamento | desce um, sobe o outro | os dois movimentos, ligados à ordem de serviço |

O saldo já é calculado pelas notas e baixas, então sobe e desce sozinho quando a nota
chega do ERP. O que precisa mudar no controle atual:

- **Baixa manual e retorno não podem descontar duas vezes.** Se o equipamento já foi
  baixado à mão e depois volta com nota, a baixa correspondente é desfeita, com
  registro. Hoje isso deixaria o saldo negativo.
- **O botão Baixar fica só para perda, quebra ou acerto.** Equipamento que volta para a
  empresa segue pela Retirada.
- **Aviso "sem consumo"** deixa de contar o que já foi coletado e aguarda a nota.
- A cortina do equipamento (remessa, retornos e saldo) ganha contrato, retirada e ordem
  de serviço.
- Remessa ou retorno digitado direto no ERP continua alterando o saldo e aparece no
  painel como "sem documento", para ser ligado ao contrato.

### 3.7 Consumíveis do contrato e aviso de compra

Decisão do usuário (17/12/2026): **os consumíveis podem ser digitados no contrato e
atualizam o controle atual, para apontar a necessidade de compra.**

**No contrato** (usuário, 17/12/2026):

1. Ao incluir o equipamento, se já existe o relacionamento equipamento × consumíveis, a
   tela **apresenta a lista para escolha**. Os da solicitação já vêm marcados.
2. Quem gera o contrato marca os que o cliente vai usar e informa a **quantidade
   e o prazo** de cada um (ver 3.7.1).
3. Pode **adicionar outros produtos** que não estão na lista. O item adicionado
   **atualiza o relacionamento** e passa a aparecer na lista dos próximos contratos com o
   mesmo equipamento.
4. Equipamento ainda sem relacionamento começa com a lista vazia, e os primeiros itens
   adicionados a criam.

**Tudo na própria tela do contrato** (usuário, 17/12/2026): quem está no contrato não
precisa sair para Equipamentos de Comodato, cadastrar e voltar para selecionar. Na lista do
equipamento há um campo de busca por código ou descrição; o produto escolhido entra já
marcado, pronto para receber a quantidade, sem perder o que foi digitado. Quem gera o
contrato não precisa de permissão na tela de Equipamentos de Comodato para isso.

Deixar de marcar um item só o tira deste contrato; o relacionamento continua. A mesma
escolha vale na solicitação e no aditivo.

**Ao aprovar o contrato, ele alimenta o controle de hoje:**

- O par equipamento + consumível entra nos **produtos aplicáveis** (relação `aplicacao`,
  a mesma de Equipamentos de Comodato), se ainda não estiver lá. A base de dev, cópia de
  setembro, não tem nenhum aplicável; conferir na produção o que já foi cadastrado. O que
  existir já aparece na lista do contrato, e os contratos completam o resto.
- Esse cadastro vale para todos os clientes. A **quantidade e o prazo** ficam só
  no contrato, porque mudam de cliente para cliente.
- Continua valendo a trava atual: produto de categoria de equipamento não entra como
  consumível.
- Tirar o consumível de um contrato não o apaga do cadastro geral.

#### 3.7.1 O contrato como condição comercial

Decisão do usuário (17/12/2026): **o contrato de comodato é uma condição comercial. Ele
estipula itens que devem ser consumidos em um espaço de tempo; quando isso não ocorre, o
sistema avisa e sugere os itens no orçamento.**

**A condição:** cada consumível tem **quantidade** e **prazo** (a cada 30, 60, 90 dias ou
outro número). Exemplo: 10 caixas de papel a cada 30 dias. A condição aparece no texto do
contrato que o cliente assina.

**Como se mede:**

- O prazo começa na nota de remessa e se renova a cada período.
- Conta o que foi **faturado** ao cliente no período, menos as devoluções. Orçamento aberto
  ou pedido ainda não faturado não cumpre, mas aparece como "em andamento".
- **Quais produtos contam:** os do cadastro **equipamento × consumível** (usuário,
  17/12/2026). Se o cliente compra outro produto da lista daquele equipamento, vale como
  consumo, e a troca de marca não vira aviso falso. Não se usa a relação de similares.
- Quando a lista do equipamento tem consumíveis de tipos diferentes (a dosadora usa
  detergente e secante), um não cumpre o outro: o produto substitui o item do contrato se
  for da mesma subcategoria (proposta).
- **Compra acima do contratado vale para o período seguinte** (proposta): como o próprio
  sistema pode sugerir quantidade maior, não faz sentido avisar logo depois que falta.

| Situação no período | O que aparece |
|---|---|
| Comprou o previsto | Cumprido |
| Falta comprar e o prazo está perto do fim | **A vencer**, com a quantidade que falta |
| Prazo terminou e comprou só uma parte | **Abaixo do contratado**, com a diferença |
| Prazo terminou sem nenhuma compra | **Sem consumo** |
| Dois períodos seguidos sem cumprir | o mesmo, com aviso também ao supervisor |
| Cliente com equipamento e sem contrato | a regra atual: nenhum aplicável comprado em 30 dias |

**Avisos:**

- Sino do vendedor da carteira, agrupado por cliente: um aviso por período, e não um por
  item nem um por dia.
- Lista e aba Equipamentos da Posição de Cliente, Oportunidades da Carteira, painel do
  módulo e assistente de IA. Regra num lugar só, `clientes/comodato-sql.ts`.

**Sugestão no orçamento:** ao abrir orçamento para um cliente com condição pendente:

- A aba **Sugestão**, que já existe, mostra primeiro o grupo **"Contrato de comodato"**, com
  item, contratado, comprado, **consumo médio** e quantidade sugerida; um botão inclui todos
  ou um a um.
- **Quantidade sugerida** (usuário, 17/12/2026): a maior entre o que falta do contrato e o
  consumo médio do cliente no mesmo prazo. Exemplo: contrato de 10 a cada 30 dias e média de
  14 → sugere 14. A média usa o faturado, menos devoluções, no **período configurável**
  (usuário, 17/12/2026): parâmetro `COMODATO_MESES_MEDIA_CONSUMO`, valor inicial proposto de
  6 meses. Cliente com menos meses de compra que o mínimo (`COMODATO_MESES_MINIMO_MEDIA`,
  proposto 3) usa só o contrato.
- **Quantidade menor que a contratada gera advertência, mas não impede a venda** (usuário,
  17/12/2026). Vale também para o item que ficou de fora. Aparece na aba **Advertências**,
  que já existe, com contratado, digitado e diferença. Entre o contratado e a média não há
  advertência: a média é só sugestão.
- Na geração do contrato, para quem já compra o item, a tela mostra o consumo médio ao lado
  da quantidade, para ajudar a definir a condição.
- O preço é o da tabela do cliente, pelas regras normais do orçamento.
- Do aviso, o vendedor também abre um orçamento novo já com o que falta.

**Mudar a condição** (item, quantidade ou prazo) depois da assinatura é mudar o acordo:
vai por **aditivo sem equipamento**, que não gera pedido nem nota.

## 4. Regras que ficam em código

1. **Pedido de comodato sem TES de remessa configurado não sai.** Nunca cai no TES de
   venda do produto: ele geraria cobrança ao cliente por um equipamento emprestado.
2. **O saldo tem uma fonte só:** notas de remessa − notas de retorno − baixas, a regra
   que já está em `clientes/comodato-sql.ts`. O contrato lê esse saldo e não guarda
   outro.
3. Não se retira mais do que o saldo em poder, somadas as retiradas em andamento.
4. Documento aprovado não se edita: corrige-se por aditivo, retirada ou cancelamento.
   Com pedido já no ERP, o cancelamento começa no ERP.
5. Quem solicita não aprova a própria solicitação (exceto administrador).
6. Vendedor vê e cria só para a própria carteira.
7. Contrato não encerra com saldo em poder nem com ordem de serviço aberta.
8. Pedido de comodato **não** entra em vendas, objetivos, comissão nem no histórico de
   orçamentos. Hoje, o pedido que o ERP devolve sem orçamento correspondente é
   recusado ou vira histórico de venda
   (`integracao/pedidos/integracao-pedidos.service.ts`); o comodato precisa ser
   reconhecido antes disso.

## 5. Dados

### Reaproveitado

| Necessidade | O que já existe |
|---|---|
| Equipamento e consumíveis aplicáveis | `equipamentos_comodato` + relação `aplicacao` |
| Saldo, perda e aviso sem consumo | notas + `comodato_baixas` + `comodato-sql.ts` |
| Remessa × retorno | `notaOrigem/serieOrigem/itemOrigem` da nota de entrada |
| Link público do cliente | `orcamento_links`, ampliada para apontar também para comodato |
| Nota de retorno do cliente | Central de Notas |
| Peça cobrada | orçamento comum |
| Agenda da coleta e do técnico, histórico do cliente | `atividades` |
| Avisos, e-mail, PDF, arquivos | sino, `emails_enviados`, gerador de PDF, MinIO |

### Tabelas novas (precisam do seu ok)

São quatro. Os cinco documentos têm o mesmo esqueleto (cliente, itens, aprovação,
assinatura, ERP), então dividem uma tabela em vez de ter uma cada.

| Tabela | O que guarda que nenhuma outra guarda |
|---|---|
| `comodato_contratos` | o acordo: número, cliente, vigência, situação, texto usado |
| `comodato_documentos` | solicitação, aditivo, retirada e ordem de serviço (`tipo`): situação, aprovações, assinatura, dados da ordem, situação no ERP, documento de origem |
| `comodato_documento_itens` | item, papel (equipamento, consumível, peça), quantidades pedida e realizada, equipamento a que o consumível se aplica, quantidade e prazo de consumo, custo, percentual, valor, número de série, estado na volta, armazém, nota de origem |
| `comodato_anexos` | contrato assinado, termo, fotos e laudo |

Por que não usar `orcamentos`: todo relatório de vendas, objetivo e tela de orçamento
teria de passar a excluir comodato, e um esquecimento viraria venda que não existiu.

Em tabela existente: `armazens.comodato`, `equipamentos_comodato.controlaSerie` (dosadora controla,
saboneteira não) e `orcamento_links.comodatoDocumentoId`. Todas as tabelas novas
nascem com a policy de RLS na mesma migration.

## 6. Integração com o ERP

| Sentido | O que muda |
|---|---|
| Plataforma → ERP, **remessa** | Fila própria `GET /integracao/comodatos/pendentes`; o ERP gera o pedido pela mesma rotina do orçamento, com tipo `04`, TES de remessa, armazém escolhido no item e sem tabela de preço |
| ERP → plataforma, **saldo dos armazéns de comodato** | Hoje não chega; parâmetro novo e marca no armazém (3.1.1) |
| ERP → plataforma, situação | O pedido traz o id da plataforma (`C5_XIDPLA`); passa a ser procurado também nos documentos de comodato |
| ERP → plataforma, nota de remessa | Já chega; falta ligar ao documento pelo pedido |
| Plataforma → ERP, **retorno próprio** | Nota de entrada com formulário próprio, citando a nota de origem de cada item. Transmissão à SEFAZ continua no ERP |
| ERP → plataforma, nota de retorno | Já chega, com a nota de origem; falta ligar à retirada |
| Peças por conta da empresa | Baixa de estoque no ERP — decisão 8 |

Fila separada de propósito: a versão do ERP ainda não atualizada não enxerga os
comodatos e não os transforma em pedido de venda por engano.

**A conferir no ERP antes de programar o retorno:** abrir uma nota 1909 própria
recente e copiar tipo, TES, formulário e vínculo com a origem; ver se o TES de remessa
controla poder de terceiros. A tabela de TES está vazia na base de dev, e por isso não
consegui verificar daqui.

## 7. Telas, permissões e parâmetros

Módulo **Comodato** no menu:

| Menu | Para quê |
|---|---|
| Painel | pendências por etapa, contratos a vencer, coletado sem nota, sem consumo, valor em poder |
| Solicitações | solicitações e aditivos |
| Contratos | lista e detalhe (itens, documentos, notas, ordens, anexos) |
| Retiradas | da solicitação à nota |
| Manutenção | ordens de serviço |
| Equipamentos | a tela atual, que sai do Gerencial |
| Configurações | parâmetros do módulo e modelos de texto |

A Posição de Cliente ganha, na aba Equipamentos, o contrato e os botões Solicitar,
Retirar e Abrir manutenção. Celular tem prioridade em retirada e manutenção.

| Perfil (pelo tipo) | Pode (proposta) |
|---|---|
| Vendedor | criar solicitação, retirada e ordem para a própria carteira; acompanhar |
| Supervisor | o mesmo, na equipe |
| Gerente, Diretor | aprovar solicitação, aditivo e retirada |
| Administrativo | conferir contrato e assinatura, liberar ao ERP, conduzir retirada e manutenção |
| Administrador | tudo, mais modelos e parâmetros |

### Configurações do módulo

Decisão do usuário (17/12/2026): os períodos da média são configuráveis por parâmetro, em
uma **tela de configuração do módulo, criada quando o projeto for aprovado**.

Menu **Comodato > Configurações**, só para administrador. Ela edita os mesmos parâmetros da
empresa que aparecem em Administração > Parâmetros e no botão Parâmetros das telas: é um
lugar só de gravação, sem tabela nova. Vale por empresa.

| Grupo | Configuração | Valor inicial proposto |
|---|---|---|
| Consumo | Meses usados na média (`COMODATO_MESES_MEDIA_CONSUMO`) | 6 |
| Consumo | Mínimo de meses com compra para usar a média (`COMODATO_MESES_MINIMO_MEDIA`) | 3 |
| Consumo | Dias de aviso antes do fim do prazo de consumo | 7 |
| Consumo | Períodos seguidos sem cumprir para avisar o supervisor | 2 |
| Valor | Percentual de referência sobre o custo (`COMODATO_PERC_SOBRE_CUSTO`) | a definir |
| Contrato | Vigência padrão e dias de aviso antes do vencimento | a definir |
| Contrato | Modelo do texto do contrato, do aditivo e do termo | do jurídico |
| Solicitação | Validade e valor que dispensa aprovação interna | a definir |
| Fiscal | TES de remessa e TES de retorno | a definir |
| Manutenção | Prazo da ordem de serviço por prioridade | a definir |

## 8. Decisões que preciso de você

| # | Pergunta | Recomendo |
|---|---|---|
| 1 | A solicitação passa por aprovação interna **antes** de ir ao cliente? Quem aprova? | Sim, Gerente ou Diretor |
| 2 | Um contrato por cliente com aditivos, ou um por solicitação? | Um por cliente |
| 3 | Como o cliente assina? | Aceite pelo link (nome, CPF, data, IP e cópia do texto), aceitando também o papel assinado anexado. Serviço de assinatura digital fica para depois, se o jurídico pedir |
| 4 | O cliente aprova a solicitação **e depois** assina o contrato. Manter as duas etapas? | Manter, como você descreveu, com opção de fazer as duas no mesmo link quando o valor for baixo |
| 5 | Consumo abaixo do contratado | **Decidido (17/12/2026):** avisa e sugere no orçamento. Falta dizer o que fazer se continuar: recomendo a gerência avaliar a retirada, sem cobrança automática |
| 6 | Valor do equipamento no contrato e na nota | **Decidido (17/12/2026):** custo da última compra + percentual informado na geração do contrato, com parâmetro de referência. Falta dizer o percentual inicial e se IPI e frete entram no custo |
| 7 | Quais equipamentos controlam número de série? | Só os de valor alto, como dosadoras |
| 8 | Peça por conta da empresa: a plataforma baixa no ERP ou só registra? | Só registrar no começo |
| 9 | Contratos dos 1.408 clientes atuais: gerar? | Gerar pelo saldo, marcados "a regularizar", sem enviar nada ao cliente nem ao ERP |
| 10 | Autoriza as quatro tabelas novas da seção 5? | Sim |
| 11 | Pode solicitar equipamento sem saldo no armazém? | Sim, com aviso; o pedido só vai ao ERP com saldo |
| 12 | Os armazéns de comodato são só o 12 e o 14? O 02 e o 04 têm o mesmo nome e estão ativos | Confirmar com o estoque |
| 13 | O saldo do cliente baixa com a nota de entrada ou já na coleta? | Com a nota; até lá aparece "Coletado, aguardando nota" |
| 14 | O que o cliente compra acima do contratado vale para o período seguinte? | Sim |
| 15 | Um produto da lista do equipamento só substitui o item do contrato se for da mesma subcategoria? | Sim |

Também dependem de terceiros: **modelo do contrato e do termo** (jurídico) e
**tributação da remessa, do retorno próprio e da troca** (contador), inclusive quando o
cliente contribuinte é obrigado a emitir a nota de devolução. O hábito atual é emissão
própria em 97% dos casos.

## 9. Plano de desenvolvimento

Cada fase pode ser publicada sozinha e já tem uso.

### Fase 0 — Preparação
- [ ] Respostas da seção 8
- [ ] Modelo do contrato e do termo
- [ ] Carga de TES; definir os de remessa e de retorno
- [ ] Reenviar as notas de entrada com a nota de origem
- [ ] Conferir no ERP uma remessa 5908 e um retorno 1909 recentes
- [ ] Revisar os 99 saldos negativos
- [ ] Definir o percentual de referência e o que compõe o custo (IPI, frete)

### Fase 1 — Base e solicitação
- [ ] Migration das tabelas com RLS, módulo, menus, rotinas, permissões e planos
- [ ] Contratos (`packages/contracts`) e regras de situação, com testes
- [ ] Tela Configurações, com os parâmetros de cada fase entrando junto com ela
- [ ] Saldo dos armazéns de comodato: AdvPL, marca no armazém, carga na ordem certa (3.1.1)
- [ ] Escolha do armazém com saldo, comprometido e disponível
- [ ] Solicitação: lista, formulário, consumíveis sugeridos, retorno do investimento
- [ ] Aprovação interna, com aviso no sino
- [ ] PDF e link do cliente
- **Pronto quando:** um vendedor cria, o gerente aprova e o cliente responde pelo celular.

### Fase 2 — Contrato e aditivo
- [ ] Valor do equipamento: custo da última compra + percentual, com o parâmetro de referência
- [ ] Modelo de texto por empresa, geração do contrato e do aditivo em PDF
- [ ] Assinatura pelo link e anexo do papel assinado
- [ ] Consumíveis no contrato: lista do equipamento para escolha e inclusão de novos, alimentando os aplicáveis, com quantidade e prazo (3.7)
- [ ] Apuração do consumo por período e avisos (3.7.1)
- [ ] Orçamento: grupo "Contrato de comodato" na aba Sugestão, com consumo médio, lembrete em Advertências e
  orçamento aberto a partir do aviso
- [ ] Conferência interna, vigência, aviso de vencimento, encerramento
- [ ] Tela do contrato com contratado × enviado × devolvido × em poder
- [ ] Contratos iniciais dos clientes atuais
- **Pronto quando:** todo cliente com saldo tem contrato, e o aditivo aparece nele. O pedido
  ainda é digitado no ERP.

### Fase 3 — Pedido e nota de remessa
- [ ] Fila de pendentes, retorno do pedido, recusa do ERP e nova tentativa
- [ ] AdvPL: pedido tipo 04 com TES de remessa e armazém do item; recusar se faltar TES
- [ ] Controle atual: "A enviar" e remessa ligada ao contrato (3.6)
- [ ] Ligar pedido e nota ao documento; tirar comodato do histórico de vendas
- **Pronto quando:** um contrato aprovado vira nota 5908 sem digitação, e o saldo sobe.

### Fase 4 — Retirada
- [ ] Solicitação, agenda, coleta no celular, fotos, termo e assinatura
- [ ] Armazém de entrada conforme o estado do equipamento
- [ ] Divergência de quantidade, perda e dano
- [ ] Ligar a nota de retorno que volta do ERP ou da Central de Notas
- [ ] Lista "Coletado sem nota"
- [ ] Controle atual: em retirada, coletado, baixa sem desconto duplo e aviso (3.6)
- [ ] AdvPL: gerar a nota de entrada de emissão própria
- **Pronto quando:** a retirada termina com a nota 1909 e o saldo desce. A geração automática
  é o último item: até lá a nota é digitada no ERP e a plataforma a reconhece.

### Fase 5 — Manutenção
- [ ] Ordem de serviço, agenda do técnico, laudo, fotos, assinatura
- [ ] Peças por conta da empresa e peças cobradas, com orçamento
- [ ] Substituição por igual e por diferente
- [ ] Histórico e custo por equipamento
- **Pronto quando:** uma troca por modelo diferente gera retirada e aditivo ligados e a ordem
  conclui com as duas notas.

### Fase 6 — Gestão
- [ ] Painel do módulo
- [ ] Compra prevista × realizada por contrato
- [ ] Relatórios: em poder por cliente e vendedor, valor investido, a vencer
- [ ] Consultas do assistente de IA (somente leitura)

A cada fase: ajuda da tela, parâmetros no botão Parâmetros, nota no histórico de
versões e conferência visual no computador e no celular.

## 10. Riscos

| Risco | Como o plano trata |
|---|---|
| Equipamento faturado como venda | TES obrigatório e fila separada (regra 1, seção 6) |
| Retorno próprio no ERP é o ponto mais incerto | Último item da Fase 4; o processo funciona antes dele |
| Saldo antigo errado contamina os contratos iniciais | Contrato "a regularizar" e revisão dos negativos |
| Equipe contornar o módulo e digitar no ERP | Remessa 5908 sem documento aparece no painel como pendência |
