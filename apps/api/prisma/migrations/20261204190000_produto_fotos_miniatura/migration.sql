-- Miniatura da foto do produto (quadrado de 160 px), gerada pela API ao
-- receber a foto e recriável para as existentes. Nula = ainda não gerada: a
-- tela usa a foto inteira. Só coluna nova; a RLS da tabela segue a mesma.
ALTER TABLE "produto_fotos" ADD COLUMN "miniaturaUrl" TEXT;
