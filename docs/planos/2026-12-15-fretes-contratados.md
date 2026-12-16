# Fretes contratados

Pedido do usuário (15/12/2026): controle dos fretes com base nos CT-e ligados às
notas de saída, com estatística de peso e volume, e um dashboard com
indicadores, consultas, gráficos, filtro de período e comparativos.

## Como ficou

Administrativo > Fretes (`GET /fretes`, permissão `fretes.visualizar`). Sem
tabela nova: sai dos CT-e da Central de Notas e das notas de saída.

- **CT-e que conta:** modelo 57, não cancelado, com a empresa como tomadora (ou
  sem tomador no XML). O que o cliente contratou não é custo nosso; o de compra
  e o ignorado ficam de fora.
- **Dashboard:** frete, % das notas transportadas, R$/kg, médio por CT-e, peso, volumes,
  repetidos e notas sem CT-e; gráficos por mês, transportadora, cliente e
  destino, medidos em R$, %, R$/kg ou kg. O clique leva à consulta.
- **Período:** atalhos (este mês, mês passado, 3, 6 e 12 meses) ou datas, até um
  ano. **Comparação:** período anterior (em meses, 1 a 15/12 com 1 a 15/11) ou
  o mesmo período do ano anterior.
- **Consultas, todas com Excel:** CT-e, por transportadora, por cliente, por mês
  e notas sem CT-e.
- **Repetido:** a mesma transportadora (raiz do CNPJ) com mais de um CT-e normal
  para a mesma nota. Redespacho, complemento e substituto não contam.
- **Nota sem CT-e:** frete por conta do emitente e transportadora informada.
- **Rateio:** CT-e com várias notas reparte frete e carga pelo valor de cada uma.

## Peso, volumes e cubagem

Do `infCarga/infQ` do CT-e, em `documentos_recebidos` (`pesoKg`, `volumes`,
`cubagemM3`). O tipo do peso é texto livre: vale o bruto/real, depois o
declarado, a base de cálculo e, só na falta deles, o cubado. Os CT-e que já
estavam na base são lidos do XML na primeira consulta.

**Km não vem no CT-e**, só os municípios de origem e destino. Dá para estimar
pela distância entre eles, se o usuário quiser.

## Andamento

- Conferido em dev com dois CT-e de teste sobre notas reais (apagados depois);
  a base de dev não tem CT-e. Falta conferência visual, com CT-e reais, e publicar.

## Mudança em 16/12/2026

- O dashboard saiu desta tela para **Administrativo > Dashboard de Fretes** (ver
  `2026-12-15-dashboards-administrativo.md`).
- Aba nova **CT-e × NF-e** (pedido do usuário): uma linha por NF-e transportada, com o
  frete do CT-e repartido pelo valor das notas. Só os CT-e das vendas, pagos pela
  empresa; o CT-e de compra mostra as notas dele no detalhe da Central de Notas.
- **O faturamento saiu do cálculo** (usuário): todo percentual de frete é sobre as
  notas transportadas, cada nota contada uma vez. Nota fora da plataforma não tem
  valor: ela e a parte dela no frete ficam fora do percentual, mas o frete total não muda.
- Clicar no total das notas abre a cortina `NotasTransportadasSheet`, em Fretes
  (resumo e coluna Vl. Notas) e no Dashboard de Fretes. Nos gráficos de
  destinos e clientes, o clique abre a mesma cortina, com a aba Clientes atendidos.
