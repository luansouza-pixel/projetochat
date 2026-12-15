-- CreateEnum
CREATE TYPE "TipoIntegracaoErp" AS ENUM ('SANKHYA', 'REST');

-- CreateTable
CREATE TABLE "IntegracaoErp" (
    "id" SERIAL NOT NULL,
    "empresaId" INTEGER NOT NULL,
    "tipo" "TipoIntegracaoErp" NOT NULL DEFAULT 'REST',
    "ativo" BOOLEAN NOT NULL DEFAULT false,
    "config" JSONB NOT NULL DEFAULT '{}',
    "credenciais" JSONB NOT NULL DEFAULT '{}',
    "ultimoTesteEm" TIMESTAMP(3),
    "ultimoErro" TEXT,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IntegracaoErp_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "IntegracaoErp_empresaId_key" ON "IntegracaoErp"("empresaId");

-- AddForeignKey
ALTER TABLE "IntegracaoErp" ADD CONSTRAINT "IntegracaoErp_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE CASCADE ON UPDATE CASCADE;
