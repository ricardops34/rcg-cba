# Resumo comercial por e-mail (vendedor, supervisor, gerente)

Pedido do usuário em 2026-12-03, depois das Fases 1–4 de
[2026-12-03-trabalhar-o-lead.md](2026-12-03-trabalhar-o-lead.md): "resumo por
e-mail, incluindo os indicadores de acompanhamento de meta, atendimento de
carteira. Enviando para os vendedores (a carteira individual) e para gerente e
supervisor o resumo da equipe. Parâmetros para configurar o envio e uma tela para
a manutenção deles: periodicidade, itens (Leads, Metas, Cobertura...)". Depois:
"habilitar/desabilitar envio para gerente, supervisor e vendedor", "o envio é
automático" e "enviar para o e-mail do cadastro de vendedor/usuário".

Situação: **implementado em 03/12** (commits 96f22a86 e o de ajustes da prévia). Migration `20261204100000_resumo_email` aplicada em dev; destinatários e prévia conferidos com dados de dev. **Envio começa desligado** — falta a conferência visual da tela, um teste de envio real e publicar.

Conferido em dev (03/12): 2 vendedores, 1 supervisor, 1 gerente e 1 diretoria, todos com e-mail. Achado: o usuário de um administrador está ligado ao cadastro de vendedor "PECAS E SERVICOS" (vínculo vazio), então recebe como vendedor; marcar esse cadastro como vínculo "sistema" o tira da lista.

## Decisões do usuário (03/12)

- Envio **automático**, nos dias e hora configurados.
- **Vendedor** recebe a carteira individual; **supervisor e gerente** recebem o
  resumo da equipe (a hierarquia de Vendedores).
- Liga/desliga **por público**: vendedor, supervisor, gerente.
- Periodicidade e itens configuráveis numa tela própria.

## Desenho

### Quem é quem
- **Vendedor**: cadastro de vendedor com usuário e e-mail, sem ninguém abaixo.
- **Supervisor / Gerente**: pelo **tipo do perfil** do usuário (Supervisor, Gerente). Sem
  um desses perfis, quem tem equipe abaixo conta como supervisor, e quem tem
  supervisores abaixo, como gerente (o cadastro só distingue "vendedor" e
  "superior").
- **Diretoria** (extra, desligado por padrão): usuários com carteira completa
  (Diretor, administradores) sem cadastro de vendedor recebem o resumo da empresa.
- **Administrativo não recebe** resumo nem metas (usuário, 16/12/2026), mesmo com
  carteira completa ou cadastro de vendedor. Os demais e-mails da tela seguem iguais.
- Destino (decisão de 03/12): o **e-mail do cadastro de vendedor**; vazio, o
  e-mail do usuário vinculado (o de login). A diretoria, sem cadastro de
  vendedor, recebe no e-mail do usuário. Sem nenhum, não sai (fica no histórico).

### Itens (cada público escolhe os seus)
| Item | Vendedor (a carteira dele) | Equipe (uma linha por vendedor + total) |
|---|---|---|
| **Metas** | meta × realizado do mês (valor e clientes positivados), % e ritmo (% do mês decorrido) | idem, por vendedor |
| **Cobertura de carteira** | clientes ativos, cobertos (compraram ou foram contatados na janela), sem movimento | idem, por vendedor |
| **Leads** | abertos, passo atrasado, sem próximo passo, viraram cliente / descartados no período | idem + fila sem vendedor |
| **Orçamentos** | feitos, aprovados (valor), em aberto, conversão | idem |
| **Atendimento WhatsApp** | conversas, tempo médio até a 1ª resposta, sem resposta | idem |
| **Agenda** | atividades atrasadas e da próxima semana | idem |

Os números são os mesmos das telas (painel de metas, acompanhamento da equipe,
leads): o resumo chama os mesmos serviços.

### Período
- Diária: do último dia útil até ontem, desde 07/12 (metas: o mês desse dia útil).
- Semanal: os 7 dias anteriores (metas: o mês corrente).
- Mensal: o mês anterior fechado (metas: o mês anterior).
- Cobertura: janela própria em dias (parâmetro), porque é "quem eu toquei nos
  últimos N dias".

### Parâmetros (Administração > Resumo por e-mail)
| Parâmetro | Padrão |
|---|---|
| `RESUMO_EMAIL_ATIVO` | **desligado** — ligar é decisão de cada empresa |
| `RESUMO_VENDEDOR_ATIVO` / `RESUMO_SUPERVISOR_ATIVO` / `RESUMO_GERENTE_ATIVO` | ligados |
| `RESUMO_DIRETORIA_ATIVO` | desligado |
| `RESUMO_VENDEDOR_PERIODICIDADE` / `RESUMO_EQUIPE_PERIODICIDADE` | semanal |
| `RESUMO_VENDEDOR_DIA` / `RESUMO_EQUIPE_DIA` | 1 (segunda; no mensal, dia do mês) |
| `RESUMO_HORA` | 08:00 (ajustada ao horário da empresa, desde 07/12) |
| `RESUMO_VENDEDOR_ITENS` | metas, cobertura, leads, orcamentos, agenda |
| `RESUMO_EQUIPE_ITENS` | metas, cobertura, leads, orcamentos, atendimento |
| `RESUMO_COBERTURA_DIAS` | 30 |

Usa o SMTP da empresa (Administração > E-mail); sem SMTP, nada sai e a tela avisa.

### Tela
Configuração acima, **Prévia** (escolhe uma pessoa e vê o e-mail dela),
**Enviar teste para mim** e **Histórico** dos últimos envios (quem, quando,
período, enviado ou o erro). Rotina `resumo-email`, só administradores (como
Administração > E-mail).

### Envio
Varredura a cada 15 min: se é o dia e já passou da hora, envia a quem ainda não
recebeu aquele período (`resumo_email_envios`, único por pessoa + público +
período). API reiniciada no meio não duplica.

## Visual e itens da carteira (03/12, depois da primeira versão)

- **Visual** (pedido: "mais bonito e atrativo"; "não tem logo, gráficos é texto
  puro"): layout padrão de e-mail da empresa (logo embutido, cor da Identidade
  Visual), saudação, 4 números em destaque, barras e gráfico de colunas em
  HTML de tabela (abre em todo programa de e-mail — por isso não precisou de
  PDF, que o usuário autorizou se gráfico no corpo não fosse possível).
  Situação sempre em cor **e** texto ("No ritmo"/"Atenção"/"Abaixo"; para
  pendências, "Em dia"/"Atenção"/"Crítico").
- **Semana e mês** (pedido): leads, orçamentos e atendimento mostram o período
  e o acumulado do mês lado a lado.
- **Itens novos** (pedido): evolução de vendas (6 meses; projeção do mês só a
  partir de 20% do mês — antes engana), clientes não atendidos com chance de
  compra (compram com regularidade, passaram do ciclo e não foram contatados
  na janela), risco de perda (4+ meses de compra no ano e parados há mais que
  o dobro do ciclo, mínimo 45 dias), comodato sem venda, e "atendidos" na
  cobertura. Migration `20261204140000` acrescentou os itens às listas gravadas.
- **LGPD** (decisão do usuário: "nunca enviar dados protegidos por e-mail"): o
  e-mail leva só quantidades e valores somados; nenhum nome, documento ou
  contato de cliente. Há teste garantindo que o detalhe do comodato (que tem
  nomes) não chega ao HTML. Os nomes de **vendedores** aparecem nas tabelas
  enviadas ao supervisor/gerente deles.
- **Comercial > Oportunidades da Carteira** (commit a713be9c): a lista dos
  clientes de chance de compra, risco de perda e comodato sem venda, com os
  mesmos critérios do e-mail; recorte pela carteira (vendedor: a dele;
  supervisão: a equipe). Cada seção do e-mail tem "Ver a lista no sistema",
  que abre a aba certa. Rotina `oportunidades-carteira` (migration
  `20261204160000`): Vendedor, Supervisor, Gerente, Diretor e administradores.
  Conferido: testes, migration e SQL na base de dev; a chamada ponta a ponta da
  tela não foi feita (usuários de teste sem aceite dos Termos de Uso).

## Formato final: resumo e estatísticas (03/12, noite)

Decisões do usuário, em sequência: "enviar conteúdo gigante não atende — a ideia
são resumos, os dados detalhados somente na plataforma"; "no e-mail não vamos
enviar links"; "resumo e estatísticas — cards, gráficos".

- O e-mail é **uma grade de cartões** (um por item: número principal, situação
  em cor e texto, uma linha de estatística, barrinha em meta e cobertura) e
  **um gráfico compacto** de vendas dos últimos 6 meses. Saíram as tabelas por
  vendedor e as listas.
- **Nenhum link**: cada cartão diz em texto onde está o detalhe ("Detalhes em
  Comercial > Dashboard"); vendedor → telas dele, equipe → telas gerenciais.
  Até o link do rodapé padrão da plataforma é tirado no resumo (os outros
  e-mails não mudam). Teste garante zero `<a`/`href` e nenhum nome de cliente.
- Projeção do mês só a partir de 20% do mês.

## Só em dia útil e no horário da empresa (07/12)

Decisões do usuário: resumo e acompanhamento das metas só saem em dia útil
(feriados da empresa contam) e dentro do horário de atendimento da empresa.

- Horário em `empresa_horarios_atendimento`, agora editável em Administração >
  Empresas (primeira aba), com intervalo. Sem cadastro: seg. a sex., 08:00–18:00.
- Hora marcada antes de abrir ou no intervalo vai na abertura seguinte; perto
  ou depois de fechar, uma hora antes do fechamento. Conferido a cada pessoa.
- **Nada retroativo** (usuário, 16/12/2026): a varredura, de 5 em 5 min, envia só até 30
  min depois da hora (`JANELA_MIN`). Perdeu a hora, espera o próximo envio; vale para
  todos os e-mails, inclusive o aniversário. Ligado, reagendado ou com pessoa nova depois
  da hora do dia, mesmo dentro da folga: só no próximo (`ligadoATempo`).
- Sábado não é dia útil, mesmo com a empresa aberta.
- Semanal (segunda a sexta) e mensal que caem em dia sem envio vão no próximo
  dia com envio, com a chave e o período do dia original.
- Diária de segunda cobre de sexta a domingo (decisão do usuário). Se o mês virou
  no fim de semana, as metas são as do mês que fechou.
- Saiu `RESUMO_SO_DIAS_UTEIS` (migration `20261207120000`).
- Não vale para o aniversário (vai no dia) nem para o teste pedido na tela.

## Revisão das Oportunidades da Carteira (13/12/2026)

- **Cliente que também é fornecedor não entra** (pedido do usuário): mesmo
  CNPJ/CPF de um fornecedor ativo. Vale nas três abas, no resumo por e-mail e no
  comodato do Acompanhamento da equipe (`clientes/cliente-fornecedor-sql.ts`).
  Outra filial do mesmo grupo não conta.
- **Vendedor vazio**: no comodato era defeito (a lista era cortada em 100
  clientes antes do filtro de vendedor, e o filtro casava pelo nome); na chance
  de compra e no risco é o critério. A tela passou a mostrar a carteira e por que
  os outros clientes ficaram de fora (`motivoDeFora`).
- Critérios de chance e de risco não mudaram.

## Largura, tema escuro e metas por semana (15/12/2026)

Pedidos do usuário: os e-mails eram "uma tira", ruins de ler no tema escuro
(principalmente os gráficos), e o de metas devia dividir o mês em semanas.

- **Largura**: até 1280 px (`painel` em `layoutEmail`). Os blocos ficam lado a
  lado e quebram conforme a janela (`blocos()`); no Outlook do Windows, tabela
  em comentário `mso`.
- **Tema escuro**: cada cor clara tem a escura em `ESCURO` (`email-layout.ts`).
  **Cor nova no corpo dos resumos precisa entrar nessa lista.** Gmail e Outlook
  não leem essas regras e escurecem por conta própria: por isso os gráficos usam
  cores sólidas de tom médio, sem transparência nem branco.
- **Semanas**: de segunda a domingo, cortadas nas pontas do mês; ponta sem dia
  útil junta com a vizinha. Meta da semana = meta do mês × dias úteis dela ÷
  dias úteis do mês. Projeção = média por dia útil até ontem × dias úteis que
  faltam, só a partir de 20% do mês. Sem tabela nova: a venda por dia vem de
  `ObjetivosService.vendasPorDia`, que fecha com o Dashboard Gerencial.
- **Quando envia** (decisão do usuário, 15/12/2026): também toda semana, no
  primeiro dia útil dela, da segunda semana do mês em diante; além do meio do mês
  e dos últimos dias úteis. Datas que coincidem geram um envio só.

16/12/2026: a escolha de quem recebe (vendedor; supervisor, gerente e diretoria) saiu das chaves do topo e virou caixas de seleção dentro de cada cartão, a pedido do usuário. Mesmos parâmetros.

16/12/2026, histórico (pedidos do usuário): busca, filtros, ordenação e exclusão
(`POST /resumo-email/envios/excluir`; o envio de hoje não se exclui, porque a linha
é o que impede reenviar). `RESUMO_HISTORICO_MESES` (padrão 6) apaga o antigo uma vez
por dia, junto com o registro dos e-mails da equipe em `emails_enviados`. Coluna
Leitura pela imagem de abertura (`EMAIL_ABERTURA_EQUIPE`, que segue desligada até
alguém ligar). Migration `20261217150000_resumo_email_historico_leitura`.

16/12/2026, depois (pedidos do usuário): o envio de hoje também se exclui. A linha
ganha `ocultoEm`, some da tela, segue como trava contra reenvio e é apagada na limpeza
do dia seguinte. Controle de leitura e meses de histórico saíram da aba e ficam só em
Administração > Parâmetros e no botão Parâmetros da tela; o primeiro nem existia como
parâmetro nas empresas. Migration `20261217210000_resumo_historico_oculto`.

17/12/2026 (pedido do usuário): vendedor não recebe faturamento total. Quem recebe como
vendedor leva só os números do próprio cadastro, sem a hierarquia (que incluía inativos
ainda apontando para ele), e perfil do tipo Vendedor não entra na diretoria, mesmo com
carteira completa.
