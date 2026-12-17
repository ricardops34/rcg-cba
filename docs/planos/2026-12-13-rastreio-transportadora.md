# Acompanhar a entrega pela transportadora

> Desde 17/12/2026: avisos, comprovante, cotação, coleta e envio de notas em
> [2026-12-17-transportadora-integracao.md](2026-12-17-transportadora-integracao.md);
> os endereços saíram do código:
> [2026-12-17-enderecos-dos-servicos.md](2026-12-17-enderecos-dos-servicos.md).

Pedido do usuário em 2026-12-13: usar os fontes `RastrTransp.tlpp` e
`WSTranspFL.prw` (em `docs/integracao/modelo`) para acompanhar a entrega dos
orçamentos que saem por transportadora, trazendo a transportadora do SC5 para os
itens faturados. **Situação: implementado em 13/12/2026, com a
consulta ao SSW desligada; ver "O que foi feito".**

## O que os fontes fazem

Da chave da NF-e, consultam dois serviços, nesta ordem:

| | SSW | FL / Tragetta (Expresso Jundiaí) |
|---|---|---|
| Chamada | `POST https://ssw.inf.br/api/trackingdanfe`, JSON `{ chave_nfe }` | SOAP `trackingByNFe` (`Tracking.asmx`) |
| Acesso | sem senha | CNPJ do cliente + senha |
| Atende | várias transportadoras (sigla em `dominio`): KM, APT, Carvalima, Cruzeiro do Sul, Pantanal | só ela |
| Evento | data/hora, cidade, `tipo`, descrição | data, cidade, descrição |
| Entregue | pelo `tipo` | pelo texto "ENTREGA EFETUADA COM SUCESSO" |
| Comprovante | não lido | link em `ComprovanteEntrega` |

Rodam sob demanda, numa tela do ERP, e não guardam nada. No FL, quando há um
evento só, a entrega não é reconhecida (fica "Informativo").

## O que os dados mostram (backup da produção de 13/12/2026)

3.929 notas de saída com XML, de julho a 11/12:

- O XML da nota, que a plataforma já tem em quase todas (98% ou mais ao mês),
  traz a transportadora com nome e CNPJ em 3.816 (97%).
- 2.056 são "NOSSO CARRO" e 804 "CUIABA DISTR. PROD LIMPEZA", que parece entrega
  própria (confirmado pelo usuário). 68 são "CLIENTE RETIRA".
- Transportadora de fato: cerca de 870 notas (22%). KM 272, MS Fama 243, Gercadi
  192, Expresso Queiroz 97, Carvalima 34, APT 13, demais abaixo de 10.
- O FL/Tragetta não aparece em nenhuma nota de saída do período.

Das maiores, KM, Carvalima e APT estão na lista do SSW do fonte; MS Fama, Gercadi
e Queiroz (532 notas) não estão, mas respondem (teste abaixo).

## Teste do SSW (2026-12-13, autorizado pelo usuário)

Chaves reais, só de leitura. Detalhe por transportadora na tabela:

| Transportadora | `dominio` | Consultas | Resultado |
|---|---|---|---|
| KM | KMT | 3 | linha do tempo completa até a entrega |
| MS Fama | EM5 | 3 | idem |
| Expresso Queiroz | EXQ | 2 | idem |
| Gercadi | GTR | 2 | idem |

- Nota de setembro ainda responde em dezembro: dá para preencher o passado.
- Sequência: emitido, saída de unidade, chegada em unidade, saída para entrega
  (nem todas usam) e entregue. O fim é `tipo = Entrega`. **O número entre
  parênteses na ocorrência muda de transportadora para transportadora** (85 é
  "saída para entrega" na KM e "emitido" na Gercadi): não usar como código.
- Nenhuma das 10 teve atraso ou recusa: o formato desses casos ainda não foi
  visto.
- Evento traz `data_hora`, `data_hora_efetiva`, `cidade`, `filial`,
  `ocorrencia`, `descricao`, `codigo_ssw`, e ainda **nome e documento de quem
  recebeu**. O documento é dado pessoal: não guardar; o nome, só na tela e
  nunca em e-mail.

## Proposta

1. **Transportadora.** `C5_TRANSP` (com nome e CNPJ da SA4) no mapeador de pedidos,
   para mostrar antes de faturar. Faturado, vale a do XML da nota, que é a que
   saiu. O histórico pode ser preenchido sem reenviar nada do ERP.
2. **Rastreio pela plataforma**, não pelo ERP: consulta ao SSW pela chave, só de
   nota com transportadora externa, ainda não entregue e recente. A cada poucas
   horas, até entregar ou vencer o prazo.
3. **Onde guardar:** colunas em `notas_saida` (transportadora, situação da
   entrega, data, eventos em JSON, última consulta). Sem tabela nova.
4. **Telas:** situação da entrega no acompanhamento do orçamento e nos itens
   faturados, com a linha do tempo; filtro de entregas em aberto e atrasadas.
   Aviso ao vendedor na entrega ou na ocorrência: opcional.
5. **FL/Tragetta:** só se voltar a ser usada; a senha vai para parâmetro cifrado.

## O que foi feito (13/12/2026)

- **Quem entrega** (decisão do usuário: há pedidos entregues pelas empresas do
  grupo e pedidos por transportadora). Própria = CNPJ de empresa do mesmo grupo
  econômico ou nome em `ENTREGA_PROPRIA_NOMES`; retirada = nome com "RETIRA"; o
  resto é transportadora. `RastreioService` refaz a conta a cada 10 min, então
  mudar o parâmetro corrige o que já está gravado. Entrega própria não tem data
  de entrega: nada informa isso hoje.
- **Transportadora:** do XML, na chegada (o passado foi preenchido pela
  migration). Antes de faturar, `C5_TRANSP` + SA4 no `BJMAPPED` (BJPLA003).
- **Rastreio:** `RASTREIO_ENTREGA_ATIVO` (desligado) e `RASTREIO_ENTREGA_DIAS`
  (30). Até 30 notas por varredura, 2 s entre elas, cada nota de 4 em 4 horas;
  para depois de 3 falhas seguidas.
- **Guardado:** colunas em `notas_saida`. O documento de quem recebeu é
  descartado na leitura; o nome fica nos eventos.
- **Pedidos de venda:** coluna e filtro **Entrega** na lista de Orçamentos, que
  traz também o pedido digitado no ERP. Com várias notas, vale a que mais pede
  atenção: só fica Entregue quando todas foram (`entrega-orcamento.ts`).
- **FL / Tragetta** (`fl.ts`): decisão do usuário de consultar pela plataforma, não
  pelo Protheus. Só nota cuja transportadora é ela; `RASTREIO_FL_CNPJ` e
  `RASTREIO_FL_SENHA` (cifrada). **Nunca chamado de verdade**: a grafia da
  resposta foi deduzida dos fontes. O CNPJ escrito no fonte não é da RCG nem da
  CBA: confirmar de quem é o acesso.
- **Trilha do pedido** (imagem enviada pelo usuário): etapas no topo do orçamento,
  `orcamento-trilha-entrega.tsx`. Retirada para em Faturado, porque
  ninguém confirma a entrega. **Não aparece** com `RASTREIO_ENTREGA_ATIVO`
  desligado, sem transportadora informada nem na entrega própria (NOSSO CARRO, empresas do grupo), antes ou
  depois de faturar (decisão do usuário, 13/12/2026).
- **Nota antiga** (pedido do usuário, 15/12/2026): em aberto, mais velha que
  `RASTREIO_ENTREGA_DIAS` e sem andamento, mostra um aviso no lugar da trilha; com
  andamento, a trilha fica e o aviso vai embaixo.
- **Telas:** aba Aprovação e integração do orçamento, detalhe da nota, e coluna e filtro
  **Entrega** em Notas de Saída.
- **CT-e:** o recebido na Central de Notas é ligado à nota pela chave
  (`documentosReferenciados`), sem coluna nova (`ctes-da-nota.ts`); aparece no
  detalhe da entrega do orçamento e da nota, sem o valor do frete. Só há CT-e de
  frete pago pela empresa.
- **Quem recebeu:** o SSW manda o nome (mostrado). Foto do canhoto não veio em
  nenhum dos 10 testes; na FL o link do comprovante é mostrado quando existe.
- Não feito: aviso ao vendedor, "atrasada" (o SSW não dá previsão).

## Notas de compra (pedido do usuário, 16/12/2026)

A mesma régua do orçamento, com Ver detalhes (`trilha-entrega.tsx`), no detalhe da
NF-e na Central de Notas e em Notas de Entrada.

- **Guardado** em `documentos_recebidos` (migration `20261217090000_entrega_compra`):
  a nota chega à Central antes da mercadoria e antes da nota de entrada.
- **Quando aparece** (`entrega-compra.ts`): rastreio ligado e transportadora na nota;
  sem ela, vale a do CT-e que cita a nota. Não aparece sem frete, com carro do
  fornecedor ou da empresa (modFrete 3 e 4), nem em devolução de venda.
- **Etapas:** nota emitida, em trânsito, saiu para entrega (ou ocorrência), entregue
  e entrada no ERP (nota classificada; pré-nota não conta).
- **Consulta:** mesmos parâmetros da venda e cota própria de 30 notas por varredura.
- Nota que não está na Central (sem XML) não tem régua.

## Pendências

- Compilar o BJPLA003 e publicar. Pedido antigo só ganha a transportadora quando
  mudar ou for reenviado por período.
- Histórico: com 30 dias, só as notas recentes são consultadas. Para preencher
  desde julho, aumentar `RASTREIO_ENTREGA_DIAS` por um tempo.

- O SSW não tem documentação pública encontrada: limite de uso e tipos de
  ocorrência serão descobertos no teste.
- A senha do FL saiu do `RastrTransp.tlpp` e do histórico do git (13/12/2026).
  Continua no fonte do Protheus: trocar com a transportadora.
