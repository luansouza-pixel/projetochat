-- CreateEnum
CREATE TYPE "StatusOrcamento" AS ENUM ('RASCUNHO', 'ENVIANDO', 'ENVIADO', 'ERRO', 'CONVERTIDO', 'EXPIRADO', 'CANCELADO');

-- AlterTable
ALTER TABLE "NumeroAutorizado" ADD COLUMN     "testador" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Usuario" ADD COLUMN     "codVendSankhya" INTEGER;

-- CreateTable
CREATE TABLE "Orcamento" (
    "id" SERIAL NOT NULL,
    "empresaId" INTEGER NOT NULL,
    "numeroAutorizadoId" INTEGER,
    "conversaId" INTEGER,
    "codParc" INTEGER,
    "codEmp" INTEGER,
    "nunota" INTEGER,
    "teste" BOOLEAN NOT NULL DEFAULT false,
    "clienteNome" TEXT,
    "clienteTelefone" TEXT,
    "status" "StatusOrcamento" NOT NULL DEFAULT 'RASCUNHO',
    "totalProdutos" DECIMAL(14,2),
    "totalNota" DECIMAL(14,2),
    "validoAte" TIMESTAMP(3),
    "erro" TEXT,
    "arquivoId" INTEGER,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "enviadoEm" TIMESTAMP(3),
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Orcamento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrcamentoItem" (
    "id" SERIAL NOT NULL,
    "orcamentoId" INTEGER NOT NULL,
    "codProd" INTEGER NOT NULL,
    "descricao" TEXT NOT NULL,
    "unidade" TEXT,
    "quantidade" DECIMAL(14,3) NOT NULL,
    "precoUnitario" DECIMAL(14,4),
    "total" DECIMAL(14,2),
    "ordem" INTEGER NOT NULL,

    CONSTRAINT "OrcamentoItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Orcamento_empresaId_status_criadoEm_idx" ON "Orcamento"("empresaId", "status", "criadoEm");

-- CreateIndex
CREATE INDEX "Orcamento_numeroAutorizadoId_status_idx" ON "Orcamento"("numeroAutorizadoId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Orcamento_empresaId_nunota_key" ON "Orcamento"("empresaId", "nunota");

-- CreateIndex
CREATE INDEX "OrcamentoItem_orcamentoId_ordem_idx" ON "OrcamentoItem"("orcamentoId", "ordem");

-- AddForeignKey
ALTER TABLE "Orcamento" ADD CONSTRAINT "Orcamento_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Orcamento" ADD CONSTRAINT "Orcamento_numeroAutorizadoId_fkey" FOREIGN KEY ("numeroAutorizadoId") REFERENCES "NumeroAutorizado"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Orcamento" ADD CONSTRAINT "Orcamento_conversaId_fkey" FOREIGN KEY ("conversaId") REFERENCES "Conversa"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Orcamento" ADD CONSTRAINT "Orcamento_arquivoId_fkey" FOREIGN KEY ("arquivoId") REFERENCES "Arquivo"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrcamentoItem" ADD CONSTRAINT "OrcamentoItem_orcamentoId_fkey" FOREIGN KEY ("orcamentoId") REFERENCES "Orcamento"("id") ON DELETE CASCADE ON UPDATE CASCADE;
