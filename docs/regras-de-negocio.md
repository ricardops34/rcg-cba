# Regras de negócio — rcgcba

Regras do domínio comercial da plataforma (não são instruções de como
trabalhar no repo — isso fica em `AGENTS.md`).

## Perfil e hierarquia

Não existe um campo separado de "cargo" — `Perfil` (RBAC, global — compartilhado
por todas as empresas, ex.: Administrador Empresa/Gerente/Supervisor) define
**quais ações** o usuário pode fazer (permissões por rotina). Um perfil à
parte, "Administrador da Plataforma" (`Perfil.administraPlataforma = true`),
concede acesso à administração do SaaS — todas as empresas, catálogo global
— e é o que `PlatformAdminGuard` confere; não é concedível pela API de
Perfis/Usuários (ver `UsuariosService.garantirPodeAtribuirPerfil`).

### Administração é exclusiva de Admin

Todas as rotinas vinculadas ao módulo **Administração** são exclusivas dos
perfis base `Administrador Empresa` e `Administrador da Plataforma`. Perfis
personalizados não recebem essas permissões, mesmo que uma requisição tente
gravá-las diretamente. O primeiro administra somente a empresa ativa; o
segundo também possui a autoridade global `administraPlataforma`.

Usar o Agente IA não é administração: a rotina sem tela `agente` pertence ao
contexto comercial. Apenas `agente-config`, que guarda credenciais e configura
o provedor, permanece no módulo Administração.

Não existe cadastro de "colaborador" separado — hierarquia (`superiorId`),
nome reduzido, código ERP e contato são todos campos do próprio
`UsuarioEmpresa` (o vínculo usuário×empresa). Um usuário multiempresa tem um
vínculo — e portanto uma posição na hierarquia — por empresa. Essa hierarquia
é só informativa (organograma); nenhum módulo comercial filtra dados por ela.

### Carteira pela hierarquia de Vendedores

O que cada um vê (clientes, vendas, títulos, orçamentos, conversas) segue a árvore
do cadastro de **Vendedores** (`superiorId`): ele e todos abaixo. Perfil do tipo
**Vendedor** não alcança inativos abaixo dele, nem quem está abaixo desses
(17/12/2026); os demais perfis alcançam, pelo histórico da equipe. A regra está em
`common/escopo/escopo-vendedores.ts` (`alcancaInativosSql`).

No Acompanhamento da Equipe, em Oportunidades da Carteira e nos e-mails de resumo e de
metas, o perfil do tipo Vendedor vê **só a própria carteira**, mesmo com vendedores
ativos abaixo (`resolverEscopoAcompanhamento`, 17/12/2026).

## Vínculo (perfil) é obrigatório pra logar

Usuário só consegue autenticar numa empresa se tiver um vínculo
(`UsuarioEmpresa`) ativo com ela — o vínculo já exige `perfilId` (não é
opcional), então basta existir pra login funcionar.

- **Todo usuário novo já nasce com vínculo.** `POST /usuarios` cria
  `Usuario` + `UsuarioEmpresa` (com o perfil) numa transação
  (`UsuariosService.create`). Vincular um usuário existente a outra empresa
  (`POST /usuarios/:id/empresas/:empresaId`) usa a mesma rota pra criar ou
  editar o vínculo — perfil, hierarquia e dados de vendedor completos
  (`UsuariosService.vincularEmpresa`).
- Editar hierarquia/nome reduzido/telefone de um vínculo já existente é
  feito na tela de Usuários (seção de empresas vinculadas,
  `UsuarioEmpresasSection`) — não existe uma tela própria de
  "Vendedores"/"Colaboradores".

## Categoria "usada" — quem é o dono do campo

`categorias.usado` marca as categorias que a empresa **acompanha**. É o que
escolhe o que entra na tabela "Vendas Categoria" do Dashboard Comercial: só
categoria com `usado = true` aparece (hoje, 20 das 26 que tiveram venda). Por
isso o total daquela tabela **não bate** com o KPI "Realizado" — o KPI é a
venda inteira, a tabela é a venda do que se acompanha.

Vale só para **categoria raiz**. Subcategoria nasce com `usado` nulo no import
e não entra no dashboard (o agrupamento é por `produto.categoriaId`, que é a
raiz).

**O dono do campo é a plataforma, não o ERP** — decidido em 2026-08-21, quando
a edição pela tela foi criada (Cadastros > Categorias, chave na coluna "Usada",
requer `categorias.editar`). O import da base legada passou a gravar `usado`
**apenas na criação** da categoria: o legado dá o valor inicial e não mexe mais
(`prisma/import-auxiliares.ts`). Antes, o `update` do upsert reescrevia o campo
a cada carga — a marcação feita na tela era desfeita em silêncio, e o único
sintoma era o dashboard voltar ao que era.

Se um dia o ERP voltar a ser a fonte da verdade disso, é esse `update` que
precisa mudar de volta — e a edição na tela deve sair junto, senão as duas
pontas brigam.

## Duplicata, série e categoria — o que conta como venda nas análises

Dashboards (Comercial e Gerencial), Objetivos, Consultas e as ferramentas do
WhatsApp do funcionário apuram a venda pelo mesmo corte, `corteDeVenda` em
`apps/api/src/common/vendas/venda-analitica.ts`:

1. **A nota gerou duplicata** (F2_DUPL, `notas_saida.geraDuplicata`). Se gerou,
   **todos** os itens dela contam — inclusive um comodato que foi junto na
   nota de venda —; se não gerou, nenhum conta. Nota de comodato, bonificação,
   demonstração e transferência não gera duplicata. Não há corte por CFOP nem
   por TES: é a nota que decide.
2. **A série está em `VENDAS_SERIES_NOTA`** (Administração > Parâmetros; na RCG,
   `1`). O RPS de serviço (série 3) gera duplicata, então só a série o separa.
3. **A categoria é acompanhada** (Cadastros > Categorias, "Usada"; em branco
   conta). A categoria filtra **entre as vendas**: como o comodato já saiu pela
   duplicata, uma categoria de equipamento como SABONETEIRAS/DISPENSER'S pode
   ficar marcada, e a venda de dispenser conta.

Mais o corte fixo: nota ativa, tipo Normal, fora de comodato.

### Comodato nas notas

`comodato` existe na nota de saída e na de entrada, no cabeçalho e no item, e
a integração marca pelo CFOP (`integracao/common/comodato.ts`) desde
2026-10-06. Antes o campo vinha do ERP, que sempre mandava falso, inclusive
nas 5 mil remessas:

- **item:** remessa (saída, CFOP 5908/6908) ou retorno (entrada tipo `D`, CFOP
  1909/2909). O comodato **recebido** de fornecedor (1908/2908, 5909/6909) não
  é marcado;
- **cabeçalho:** só quando **todos** os itens vivos são de comodato. A nota
  mista (a venda que levou um dispenser junto) continua sendo venda, porque
  as análises tiram a nota inteira quando o cabeçalho é comodato.

A marcação não mexe no corte de venda: a nota só de comodato não gera
duplicata. A exceção são 4 remessas de dez/2009 (R$ 570) que geraram duplicata
e saíram da venda daquele mês. Quem muda é a Posição de Cliente, que ainda usa
o critério de condição de pagamento: a remessa saiu do "total comprado" e foi
para a aba Comodato.

A devolução não diz qual remessa está devolvendo: a nota de entrada não guarda
a nota de origem (D1_NFORI/D1_SERIORI/D1_ITEMORI, que a integração não
recebe). O saldo em poder do cliente sai do item da remessa: `quantidade −
quantidadeDev` (D2_QTDEDEV).

A aba **Equipamentos** da Posição de Cliente usa outra conta, por decisão do
usuário em 2026-10-07: o saldo é **do produto**, não da remessa. Enviado = itens
de remessa (5908/6908); devolvido = itens das notas de retorno do cliente
(1909/2909), sem vínculo entre elas. Conferido contra o D2_QTDEDEV: bate em 93%
dos pares cliente × produto. Conta o **item** de comodato, e não a nota (o
equipamento que foi junto numa nota de venda também conta), desde a primeira
remessa (2009): equipamento baixado no ERP sem nota de retorno continua como
saldo, e produto que voltou sem remessa nas notas fica com saldo negativo, em
vermelho.

O equipamento que não volta por nota se **baixa** na própria aba (decisão de
2026-10-07): a baixa guarda a quantidade, o motivo e quem baixou, sai do saldo
(enviado − devolvido − baixado) e do aviso, e entra no histórico de
atendimento do cliente. Desfazer não apaga — marca a baixa como desfeita, com
quem desfez. Pode baixar quem tem acesso ao cliente (Posição de Cliente, dentro
da carteira).

**Aviso de comodato sem consumo:** cliente com saldo de um equipamento
cadastrado (Gerencial > Equipamentos de Comodato, ativo e com produtos
aplicáveis) que não comprou nenhum aplicável nos **últimos 30 dias**. Conta
qualquer nota de saída normal ativa — a bonificação do papel também abastece o
dispenser. Aparece como ícone na lista da Posição, com filtro, e o assistente
responde pela ferramenta `comodato_sem_consumo`. A regra mora em
`apps/api/src/modules/clientes/comodato-sql.ts`.

Como se chegou aqui (2026-09-29, dump da produção e consulta no ERP): o
critério antigo de "com financeiro" era ter condição de pagamento, mas a nota
de comodato da RCG também tem. Tentou-se tirar comodato e bonificação por CFOP
(parâmetro `VENDAS_CFOPS_EXCLUIDOS`, já retirado), e sobravam diferenças: o
sistema anterior conta um comodato de R$ 785,40 dentro de uma nota de venda
(TES 502, que não gera duplicata — mas a nota gerou). Com a regra da
duplicata, 10 de 11 vendedores bateram ao centavo com o sistema anterior; o
11º (E-COMMERCE, +R$ 235,44) é erro dele — a nota 000117238 foi excluída e
reemitida no ERP e ele descartou a válida. As consultas estão em
`docs/sql/2026-09-29-diagnostico-dashboard-gerencial.sql` e
`docs/sql/2026-09-29-conferencia-tes-erp.sql`.

As notas anteriores ao campo foram preenchidas pelos títulos a receber
(migration `20260930120000_nota_saida_duplicata`). Nota que chega por uma
integração que ainda não manda o F2_DUPL fica com `geraDuplicata` nulo e cai no
critério antigo (condição de pagamento) até o ERP reenviá-la.

Um corte novo de "o que é venda" entra em `corteDeVenda`, nunca num serviço só
— senão uma tela passa a responder diferente das outras para a mesma pergunta.

**Positivação é cliente único por vendedor; valor é de quem emitiu a nota** —
confirmado pelo usuário em 2026-09-29. Quando o mesmo cliente recebe no mês
notas de dois vendedores, cada vendedor o positiva na própria linha e fica com
o valor da própria nota.

**No Dashboard Gerencial, os cartões "Clientes" e "Base" são a soma das
linhas** — decisão do usuário em 2026-09-30, que substituiu a de contar o
cliente uma vez só no total da empresa. Com clientes distintos, o cartão (353)
e o rodapé da tabela (358) mostravam números diferentes para a mesma coisa em
09/2026. A soma é também como o sistema anterior contava.

**Cliente sem vendedor é cliente ativo cujo vendedor está inativo** (ou
excluído, ou sem vendedor no cadastro) — confirmado pelo usuário em
2026-09-29. A carteira do ESCRITORIO **não** entra: é um vendedor ativo. O
sistema anterior contava essa carteira e mostrava 124; pela regra, em 09/2026
são 18 (carteiras de ELISA, CAFFARO e VINICIO). Critério em
`CLIENTE_SEM_VENDEDOR_ATIVO` (`objetivos.service.ts`).

**Ticket médio = total de vendas ÷ número de vendas (notas)** — confirmado
pelo usuário em 2026-09-29. A nota conta se tiver ao menos um item que passou
pelo corte de venda; nota só de comodato, bonificação ou categoria não
acompanhada soma zero no realizado e não entra no divisor. O sistema anterior
dividia por um número (101) que não corresponde a nenhuma contagem de notas
na base.

## Campos complementares do produto — o que é da empresa, não do ERP

O cadastro de produto é read-only por natureza: os dados entram pelo import e
são reescritos na próxima carga. As **duas** exceções são a foto e os campos
complementares, e as duas vivem fora da tabela `produtos` justamente por isso.

A empresa define quais campos quer em Administração > Campos do Produto
(`produto_campos`) e preenche o valor em cada produto (`produto_campo_valores`,
com `produtos.editar`). São dados que o ERP não tem: diluição de um químico,
aplicação de uma autopeça, tensão de um elétrico, validade, dimensões.

Por que não colunas novas em `produtos`: cada empresa quer as suas. Ou o
cadastro nasceria com dezenas de colunas vazias, ou cada cliente pediria uma
migration.

Três decisões que não são óbvias:

- **A chave não muda.** `peso-bruto` é o identificador estável pelo qual a IA e
  as integrações referenciam o campo; renomear o rótulo na tela não pode
  quebrar quem já lê.
- **O tipo trava assim que alguém preenche.** Mudar de "texto" para "número" um
  campo já usado deixaria valores que não conversam com o tipo. O caminho é
  criar outro campo e desativar o antigo.
- **Desativar não é excluir, e excluir não apaga valor.** O campo some do
  formulário, mas o que os produtos têm gravado continua lá — restaurar o campo
  traz o cadastro inteiro de volta.

O valor é gravado como **texto**, em formato canônico (número com ponto
decimal, booleano `true`/`false`, data `AAAA-MM-DD`). Quem converte a entrada
é `normalizarValorDoCampo` (`modules/produto-campos/normalizar-valor.ts`), que
aceita o jeito de digitar em português e recusa o resto — é a única defesa
entre o que se digita e o que a tela, os relatórios e a IA vão ler.

`visivelAgente` é o que a empresa usa para guardar aqui algo interno (custo de
embalagem, margem) sem que chegue a quem pergunta pelo WhatsApp. O recorte é
feito na consulta (`valoresDoProduto({ apenasAgente: true })`), não numa
instrução de prompt.

## Fichas técnicas: importação em lote

Duas portas para a mesma ficha, e elas resolvem problemas diferentes:

- **uma a uma**, pelo assistente (anexo na conversa) — quando alguém tem um
  PDF na mão e sabe de que produto é;
- **em lote**, em `/comercial/produtos/fichas` (`produtos.importar`) — quando
  chega a pasta inteira do fabricante.

No lote, o **vínculo é pelo conteúdo do PDF**, não pelo nome do arquivo. É a
diferença para a importação de fotos, que casa pelo nome: o fabricante nomeia
a ficha pelo catálogo dele, e o código que interessa está impresso na página.

Quem lê é o modelo; quem **procura no catálogo é o servidor**. O modelo
devolve o que está escrito no documento (código do fabricante, nome do
produto) e o servidor consulta — primeiro por código (`codigoFornecedor`,
`codigoErp`, `codigoBarras`), e só depois pelo nome. Se o modelo devolvesse um
id, bastaria alucinar um para pendurar a ficha no produto errado, e ninguém
perceberia até um vendedor mandar a ficha errada a um cliente.

Achou **um** produto: vincula e grava. Achou nenhum ou mais de um: para, e a
tela pede a decisão de uma pessoa — com o que foi lido do documento à vista. O
texto já extraído é reaproveitado no vínculo manual; o PDF não é lido de novo.

A busca por nome usa `unaccent` dos dois lados, e não o `contains` do Prisma:
o `mode: insensitive` ignora maiúsculas, **não** acentos, e ficha de
fabricante costuma vir sem acentuação — "Cafe torrado 500g" não encontrava o
"Café torrado 500g" do catálogo.

**A fila roda empresa por empresa.** A tabela tem RLS, então uma varredura que
consultasse sem `withTenant` voltaria vazia e a fila ficaria parada sem erro
nenhum — foi o que aconteceu no primeiro teste. O caminho é o mesmo da
varredura de notificações: começa por `empresas`, que não tem RLS.

## Produtos relacionados: similar e aplicação

Uma tabela só (`produto_relacionados`) para dois usos, porque a pergunta é a
mesma — "que outros produtos têm a ver com este?" — e o que muda é o `tipo`.
Como os campos complementares e as fotos, nada aqui vem do ERP: é
conhecimento de quem vende.

**`similar`** é **simétrico**: se A substitui B, B substitui A. A relação é
gravada **uma vez** e lida dos dois lados. Cadastrar os dois sentidos daria
duas linhas para o mesmo fato, que divergiriam na primeira vez que alguém
apagasse uma — por isso o service recusa o inverso com 409.

**`aplicacao`** é **direcional**, e é o caso do comodato: a dosadora
emprestada ao cliente e os químicos que ela dilui. Cadastra-se no
equipamento; do lado do consumível a mesma linha é lida como "usado em".
Cada linha devolvida traz `origem`, que é o que decide o rótulo.

O produto que pode ser comodatado tem cadastro próprio desde 2026-10-07:
**Gerencial > Equipamentos de Comodato** (`equipamentos_comodato`, ver
`docs/planos/equipamentos-comodato.md`). É o cabeçalho; os itens dessa tela
**são** esta relação `aplicacao` — editar lá ou no card "Relacionados" do
produto dá no mesmo. O flag das notas (`notas_saida.comodato`,
`notas_saida_itens.comodato`) diz outra coisa: que aquela **remessa** foi
empréstimo, não venda (ver "Comodato nas notas", abaixo).

A relação pode ser desfeita **pela ponta que estiver aberta na tela**. Quem vê
"usado em" está vendo algo cadastrado do outro lado; obrigá-lo a navegar até o
outro produto para corrigir seria uma pegadinha.

## 2ª via de DANFE e boleto

Decidido em 2026-08-21. Detalhe de implementação em
[`docs/planos/segunda-via-danfe-boleto.md`](planos/segunda-via-danfe-boleto.md).

**A plataforma não emite documento fiscal nem registra cobrança.** Ela
_reimprime_ o que já existe:

- **DANFE**: renderizado a partir do **XML autorizado** que o ERP empurra
  (`POST /integracao/notas-saida/:codigo/xml`). Sem XML não há DANFE — a rota
  responde 409, em vez de montar um documento fiscal a partir das colunas da
  nota. Nota cancelada sai com carimbo; nota cujo XML não traz protocolo sai
  marcada como sem valor fiscal.
- **Boleto**: montado com o **nosso número registrado pelo ERP** e o convênio
  cadastrado em Administração › Contas Bancárias. Sem nosso número não há
  boleto: a numeração é de quem registrou a cobrança no banco.

**Título vencido sai com valor atualizado** — saldo + multa (uma vez) + juros
por dia × dias de atraso, **com os valores que o ERP manda no título**
(`multaValor`, `jurosValorDia`: o que o BjBoletos calculou e imprimiu). Desde
2026-10-09 (decisão do usuário) o percentual da conta bancária não entra:
título sem esses valores não tem encargo, porque cobrar o que o boleto na mão
do cliente não diz seria cobrar o que ninguém combinou. A composição do valor é
impressa nas instruções da ficha.

**A emissão para em 30 dias de atraso.** Do 31º dia em diante nem a rota emite
nem a tela oferece o botão — passado esse prazo a cobrança já costuma estar em
outro rito (negativação, protesto, acordo).

Quando há encargo aplicado, o código de barras é **recalculado**: o que o ERP
registrou carrega o valor original. Fora esse caso, o código registrado pelo
ERP sempre prevalece sobre o cálculo local — divergir do que está no banco é
pior do que não imprimir.

Os mesmos arquivos saem em três lugares, pela mesma rota: Posição de Cliente,
as rotinas de Notas de Saída / Títulos a Receber, e o atendimento por WhatsApp
(que anexa o PDF na conversa e põe a linha digitável na legenda).

**Toda geração e todo envio ficam no histórico de atendimento do cliente**, como
atividade concluída — o mesmo lugar em que o envio de proposta já aparece (CRM ›
Atividades, filtrando por cliente). Quem gera pela tela grava "2ª via gerada";
quem manda pela conversa grava "enviado pelo WhatsApp" — nunca os dois para a
mesma ação. A descrição guarda o que importa depois: no boleto, a composição do
valor quando houve atraso; no DANFE, a data de emissão e o aviso de nota
cancelada.

## Faixa institucional é por empresa

Decidido em 2026-08-28.

A barra do topo (selo de associação, certificação, marca de grupo) era **fixa no
código**: cor magenta e a arte da allia, iguais para todas as empresas, na tela
de login e dentro do sistema. Virou configuração da empresa, em Administração ›
Empresas: ligar/desligar, cor de fundo e imagem.

O motivo é que a faixa é **marca de terceiro**. A empresa que não é associada não
deve exibir o selo, e a associada a outra entidade exibe o dela. Um valor fixo no
código só estava certo enquanto havia uma empresa.

**Ela não aparece no login.** Ali ainda não se sabe em qual empresa o usuário vai
entrar — mostrar o selo de uma para quem vai logar em outra seria pior do que não
mostrar nada. A tela de login continua com o branding que já tinha (logo e nome
fantasia por `?empresa=<alias>`).

**Sem imagem, não há faixa.** A cor sozinha renderiza uma tarja vazia no topo,
que parece defeito. O `bannerAtivo` liga a exibição, mas quem decide se há o que
exibir é o `bannerImagemUrl`.

## Quem enxerga qual conversa de WhatsApp

Descrito em 2026-09-19 a partir de `WhatsappConversasService.filtroSessao` —
até aqui a regra vivia só no comentário do código.

A lista da tela de Atendimento (`/comercial/atendimento`) tem **duas origens**, e
elas não se somam por acaso:

| Origem               | De quem é a conversa      | O que recorta                                |
| -------------------- | ------------------------- | -------------------------------------------- |
| Aparelho do vendedor | de quem é dono da sessão  | o escopo de leitura: a própria, ou a do time |
| Número institucional | a sessão **não tem dono** | a quem a IA direcionou                       |

Para a diferença entre os dois números e os catálogos de IA de cada um, ver
[o mapa das ferramentas](ferramentas/README.md) — aqui a pergunta é só quem vê.

### Conversa em triagem não é de ninguém

Enquanto o atendimento está em `bot`, a conversa do institucional **não aparece
para vendedor nenhum**, e o sino não toca. É o que impede o número geral de
encher a caixa de todo mundo com "oi" de desconhecido.

Ela entra na lista quando a IA direciona (`aguardando`), e aí sim o sino toca —
para quem a IA escolheu, e só.

### A fila sem dono

Direcionada **sem vendedor escolhido** — o cliente não soube dizer com quem fala,
ou o assunto é administrativo — a conversa aparece para **todos que atendem**, e
o primeiro que assumir leva.

Isso também cobre o caso de erro: se o modelo informar um `vendedorId` inventado
ou de outra empresa, a validação derruba para `null` e a conversa cai nessa fila.
**Conversa entregue a ninguém é pior do que conversa na fila** — na fila alguém
pega; entregue a um id inexistente, ela some.

### Atender não muda o canal

O vendedor responde de dentro da plataforma, e a resposta sai **pelo número
institucional**. Para o cliente, quem fala com ele continua sendo a empresa — a
conversa nunca migra para o WhatsApp pessoal do vendedor. Ver
[Direcionar não é transferir](ferramentas/whatsapp-cliente.md).

### O que o assistente interno alcança é menos

Supervisor e gerente enxergam a equipe **nesta tela**, pelo escopo de leitura.
Pelo agente de IA, não: ele usa `mensagensDaPropriaConexao`, e cada um lê só a
própria conexão.

A distinção é deliberada (2026-08-25): **monitorar é olhar o que está gravado;
perguntar ao assistente manda o texto para fora.**

## Custo de compra não é para a equipe de venda

Decidido em 2026-09-08, quando entraram as notas de entrada.

As duas rotinas novas de compras — **Fornecedores** e **Notas de Entrada** —
nascem permitidas apenas para **Administrador Empresa e Diretor** (e, por ter
acesso total, Administrador da Plataforma), mais **Administrativo**
(visualizar) — ver ADMINISTRATIVO_PERMISSOES. Vendedor, Supervisor e Gerente
não veem o menu e levam 403 na API, mesmo tendo acesso a Notas de Saída.

O motivo é o valor da linha. A nota de entrada registra por quanto a mercadoria
foi comprada; cruzada com a nota de saída, que a equipe já enxerga, ela entrega
a margem de tudo que se vende. Isso é decisão de quem administra liberar, caso a
caso, e não algo que deva vir ligado por padrão.

Por isso a ausência dessas duas rotinas em `VENDEDOR_PERMISSOES` e
`SUPERVISAO_PERMISSOES` (em `apps/api/prisma/catalogo-sistema.ts`) **é a regra**,
não um esquecimento — há um comentário no arquivo dizendo isso. Para liberar
para outro perfil, o caminho é a tela de Perfis, ou uma migration escrita para
aquela decisão.

**A exceção é a devolução.** A SF1 do ERP guarda dois documentos: `tipo = 'N'` é
compra, e `tipo = 'D'` é devolução de venda — nesta, o participante é o
**cliente**, não um fornecedor. A devolução aparece em aba própria na Posição de
Cliente, e ali vale a permissão **do histórico do cliente**, não a de
`notas-entrada`: o vendedor da carteira precisa saber que o cliente devolveu, e
a devolução não carrega custo de compra — carrega o preço de venda que voltou,
que ele já conhece. A tela de Notas de Entrada continua fechada para ele.

**A devolução não abate as apurações.** Objetivos, Consultas e Dashboard
continuam apurando o realizado líquido por `NotaSaidaItem.vlrDev`, gravado na
própria nota de venda pelo ERP. A nota de entrada `'D'` é registro visível, não
uma segunda fonte do mesmo número — somar as duas contaria a mesma devolução
duas vezes. Por isso `totalDevolvido` aparece no resumo da posição sem descontar
`totalComprado`.

**Fornecedor não é cliente com outro nome.** É tabela própria, sem carteira,
tabela de preço, limite de crédito ou histórico de atendimento — reaproveitar
`clientes` obrigaria toda consulta comercial a filtrar "só os que compram de
nós". E `produtos.codigoFornecedor` continua sendo outra coisa: é o código do
item no catálogo do fornecedor, texto solto, e não aponta para o cadastro.

### WhatsApp único do usuário (01/10/2026)

O telefone do usuário é o WhatsApp, único no grupo econômico. `/perfil` e
`/admin/usuarios` editam o mesmo número, sincronizado com os vendedores vinculados
nas empresas do grupo. `usuarios.celular` é o campo canônico; `usuarios.telefone`
é um espelho mantido por compatibilidade. Alterar o número (também via vendedor
ou integração ERP) invalida as confirmações anteriores em todas as empresas.
Ao vincular um vendedor a uma conta existente, prevalece o número da conta;
quando ela não tem número, aproveita-se o do vendedor.

### Modelos de E-mail e Identidade Visual (01/10/2026)

Em `/admin/email`, a plataforma disponibiliza editor visual de modelos de e-mail
(Cobrança, Nota Fiscal e Boleto) e identidade visual por empresa:
- **Padrão do Sistema**: Textos e layouts padrão imutáveis definidos em constantes de contrato
  (`EMAIL_MODELOS_PADRAO`). Quando a empresa não possui customização gravada, o fallback para
  o padrão é transparente. A ação "Restaurar Padrão" remove os parâmetros customizados da
  empresa em `parametro_empresas` com isolamento por RLS via `withTenant`.
- **Tags Dinâmicas**: Suporte a interpolação `{{tag}}` e `{{ tag }}` com catálogo interativo
  de inserção rápida (`cliente.*`, `empresa.*`, `colaborador.*`, `nota.*`, `boleto.*`, `cobranca.*`).
- **Logo da Empresa Inline (CID)**: O logotipo da empresa é lido do disco local e anexado com
  `cid:logo-empresa` (`contentDisposition: 'inline'`). Não depende de download de URLs externas,
  evitando bloqueio automático de imagens e avisos de segurança no Outlook e Gmail.
- **Assinatura do Colaborador & Reply-To**: E-mails disparados manualmente injetam no rodapé
  o card institucional com nome, cargo/departamento e telefone do colaborador logado.
  O cabeçalho `Reply-To` é configurado com o e-mail do colaborador remetente, garantindo que
  respostas e comprovantes enviados pelos clientes cheguem diretamente à pessoa responsável.
- **Pré-visualização em Tempo Real**: Simulador interativo split-screen com dados de demonstração
  refletindo exatamente o comportamento dos clientes de e-mail corporativos.

