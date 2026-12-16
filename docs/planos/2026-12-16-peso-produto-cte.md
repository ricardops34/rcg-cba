# Peso do produto pelo CT-e e CT-e de compras × vendas (16/12/2026)

## Pedido do usuário

- Ter os pesos no cadastro de produtos e, **onde o CT-e permite identificar o peso
  de um produto**, preencher o cadastro quando o peso estiver vazio.
- Filtro rápido de CT-e de compras e de CT-e de vendas na Central de Notas, em
  Fretes e no Dashboard de Fretes.

## Peso

- `produtos.peso` já existia: é o **líquido**, do ERP (B1_PESO); zero = não informado.
- Colunas novas: `pesoBruto` (kg por unidade) e `pesoBrutoOrigem` ("CT-e 123"; nulo =
  digitado). O peso do CT-e é o da carga com embalagem, por isso vai para o bruto e
  nunca para o líquido. O import do ERP não toca no bruto; a tela edita, mesmo em
  produto do ERP.
- `PesoProdutoCteService` (Central de Notas) roda 3 min depois de a API subir e a cada
  6 horas, sobre todos os CT-e guardados. Usa o CT-e quando:
  - está autorizado e todas as notas dele estão na plataforma (saída ou entrada);
  - as notas, somadas, têm **um produto só**;
  - nenhuma delas aparece em outro CT-e (carga dividida);
  - o XML declara o peso da balança (cubado e base de cálculo não servem);
  - a carga tem 10 kg ou mais (a transportadora arredonda).
- Peso ÷ quantidade na unidade principal. Havendo vários CT-e, vale o de maior
  quantidade. Só preenche o vazio.
- **Nota de compra** conta depois de lançada no ERP: antes disso o item tem o código do
  fornecedor, não o nosso produto.

## Compras × vendas

- Vem de `documentos_recebidos.papelFrete`, que já era gravado na chegada do CT-e.
- **Central:** os dois botões filtram o modelo 57; a contagem acompanha os outros filtros.
- **Fretes e Dashboard:** `papel` = `venda` (padrão, como era), `compra` ou `todos`. O
  CT-e que não cita nota continua nas vendas. Na compra o valor e o fornecedor vêm da
  NF-e na Central ou da nota de entrada; "Notas sem CT-e" e as entregas são só de venda.
- O e-mail de fretes não mudou.

## Andamento

- Implementado; falta conferência visual, conferir com CT-e reais (a base de dev não
  tem) e publicar (migration `20261217180000_produto_peso_bruto`).
- Em aberto, se o usuário quiser: mandar o peso calculado ao ERP, ou trazer o bruto de lá.
