-- Central de Notas, fase 4: classificação da nota de entrada vinda do ERP.
ALTER TABLE "notas_entrada" ADD COLUMN "statusErp" TEXT;
ALTER TABLE "notas_entrada" ADD COLUMN "classificacao" TEXT;
ALTER TABLE "notas_entrada" ADD COLUMN "natureza" TEXT;
ALTER TABLE "notas_entrada_itens" ADD COLUMN "tes" TEXT;
ALTER TABLE "notas_entrada_itens" ADD COLUMN "centroCusto" TEXT;
ALTER TABLE "notas_entrada_itens" ADD COLUMN "pedidoCompra" TEXT;
ALTER TABLE "notas_entrada_itens" ADD COLUMN "itemPedidoCompra" TEXT;
