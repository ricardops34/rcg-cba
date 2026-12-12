-- Central de Notas, fase 3a: certificado digital A1 da empresa.
-- Arquivo e senha cifrados pela API (PARAMETROS_CRYPTO_KEY); ver schema.prisma.

-- CreateTable
CREATE TABLE "empresa_certificados" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "arquivoCifrado" TEXT NOT NULL,
    "senhaCifrada" TEXT NOT NULL,
    "titular" TEXT NOT NULL,
    "cnpj" TEXT NOT NULL,
    "emissor" TEXT NOT NULL,
    "numeroSerie" TEXT NOT NULL,
    "validoDe" TIMESTAMP(3) NOT NULL,
    "validoAte" TIMESTAMP(3) NOT NULL,
    "enviadoPor" TEXT,
    "enviadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "empresa_certificados_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "empresa_certificados_empresaId_key" ON "empresa_certificados"("empresaId");

-- AddForeignKey
ALTER TABLE "empresa_certificados" ADD CONSTRAINT "empresa_certificados_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- RLS (ver prisma/migrations/README.md).
ALTER TABLE "empresa_certificados" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_empresa_certificados ON "empresa_certificados"
  USING ("empresaId" = current_setting('app.current_empresa_id', true));
