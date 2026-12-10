# Concorrentes no cliente e contatos vazios sem aprovação

Pedido do usuário (2026-12-09):

1. Cadastro de **Concorrentes** no módulo Gerencial.
2. No cliente: **Atendido por concorrente** (sim/não) e **Concorrente**, com a
   opção de cadastrar o concorrente na hora.
3. Os dois campos também se editam na **Posição de Cliente**.
4. Contatos do cliente **vazios** podem ser preenchidos pelo vendedor, no
   cadastro e na Posição de Cliente, **sem aprovação**.

## Decisões do usuário (2026-12-09)

- Contatos que entram na regra: os 4 contatos do ERP (nome, tipo, telefone,
  WhatsApp, e-mail) **e** o telefone e o e-mail principais do cliente.
- Cadastrar concorrente na hora: **quem edita o cliente** (`clientes.editar`),
  só com o nome. Editar/desativar concorrentes fica na tela do Gerencial
  (rotina `concorrentes`).

## Como foi feito

### Concorrentes
- Tabela `concorrentes` (empresa, nome, CNPJ opcional, observação, ativo,
  auditoria, exclusão lógica), RLS por empresa na mesma migration. Nome único
  por empresa (sem caixa/acento duplicado).
- Rotina `concorrentes` no Gerencial (`/gerencial/concorrentes`), no catálogo.
  Permissão por migration: Gerente e Supervisor com tudo; Diretor recebe pela
  regra do catálogo (não é Administração).
- `GET /concorrentes/opcoes` (ativos, para escolher) e
  `POST /concorrentes/rapido` (só o nome) liberados para `clientes.editar` —
  é o "cadastrar na hora" do cliente.

### No cliente
- Colunas `atendidoConcorrente` (bool) e `concorrenteId` (FK) em `clientes`.
  São da plataforma: **não vão ao ERP** (fora de `CAMPOS_ENVIO_ERP`) e o
  contrato da integração não as recebe.
- Passam pela fila de alterações para ficar no histórico, mas **sempre
  aplicadas direto** (sem aprovação). Desmarcar "Atendido por concorrente"
  limpa o concorrente.

### Contatos vazios sem aprovação
- No `PATCH /clientes/:id`, os campos de contato que **estão vazios no
  cadastro** são separados e gravados direto (registro próprio na fila, como
  já se faz com a coordenada vazia), e continuam indo ao ERP. O resto segue a
  regra de sempre (aprovação para quem não aprova).
- Tipo e "é WhatsApp" de um contato contam como vazios quando o contato inteiro
  (nome, telefone e e-mail) está vazio.
- Campo vazio é preenchível mesmo que Admin > Campos do Cliente o tenha
  bloqueado: a regra do usuário vale acima da configuração.
- Na Posição de Cliente, aba Dados: botão **Completar contatos** abre uma
  janela só com os campos vazios.

## Estado (2026-12-09)
- Feito e commitado: migration `20261209120000_concorrentes` (aplicada em dev),
  módulo `concorrentes` na API, regra em `preenchimento-livre.ts` (com teste) e
  `contatoVazioNoCadastro` nos contratos (tela e API usam a mesma), tela
  Gerencial > Concorrentes, campos no cadastro (aba Comercial) e, na Posição de
  Cliente, o lápis do Concorrente e o botão **Completar contatos** na aba Dados.
- Verificado: compilação, testes de clientes, rotas mapeadas na API de dev.
- **Não verificado:** o fluxo com um usuário vendedor de verdade (salvar e ver
  o contato gravado sem cair na fila de aprovação).

## Mudança de 2026-12-10: liberado pela Posição, não por editar cliente
O usuário não quer dar `clientes.editar` ao vendedor. Decisão: **quem tem acesso
à Posição de Cliente** (`posicao-cliente.visualizar`) grava a concorrência e
completa contatos vazios — sem permissão nova.
- Rota própria `PATCH /clientes/:id/complemento` (posicao-cliente.visualizar
  ou clientes.editar). Contrato `clienteComplementoSchema` (estrito: só
  concorrência + campos de `CAMPOS_CONTATO_LIVRES`). Contato que já tem valor é
  recusado (400); mesma carteira da Posição (`resolverEscopoVendedores`).
- `POST /concorrentes/rapido` aceita também posicao-cliente.visualizar.
- Tela: o lápis do Concorrente e o "Completar contatos" usam a rota nova e
  aparecem para quem vê a Posição (ou edita o cliente).
- Verificado na API de dev com token de vendedor só com posicao-cliente:
  contato preenchido → 400; campo fora da lista → 400; sem posicao → 403;
  cliente fora da carteira → 404; `PATCH /clientes/:id` → 403; concorrência
  sem mudança → 200 sem registro. **Não testado** gravar valor novo (base de
  dev é cópia da produção) nem a tela.

## Pendências
- Conferência visual com login de vendedor e publicar.
- Ideias não pedidas (não feitas): filtro/coluna de concorrente na Posição de
  Cliente e nos relatórios.
