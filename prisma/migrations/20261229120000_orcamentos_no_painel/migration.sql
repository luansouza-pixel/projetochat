-- CreateEnum
CREATE TYPE "SituacaoOrcamento" AS ENUM ('PENDENTE', 'ATENDIDO', 'CANCELADO');

-- AlterEnum
ALTER TYPE "StatusOrcamento" ADD VALUE 'SALVO';

-- AlterTable
ALTER TABLE "Orcamento" ADD COLUMN     "atendidoEm" TIMESTAMP(3),
ADD COLUMN     "criadoPorId" INTEGER,
ADD COLUMN     "situacao" "SituacaoOrcamento" NOT NULL DEFAULT 'PENDENTE',
ADD COLUMN     "tabelaNome" TEXT;

-- AlterTable
ALTER TABLE "NumeroAutorizado" ADD COLUMN     "endereco" TEXT,
ADD COLUMN     "logoArquivoId" INTEGER;

-- CreateIndex
CREATE INDEX "Orcamento_empresaId_situacao_criadoEm_idx" ON "Orcamento"("empresaId", "situacao", "criadoEm");

-- AddForeignKey
ALTER TABLE "Orcamento" ADD CONSTRAINT "Orcamento_criadoPorId_fkey" FOREIGN KEY ("criadoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NumeroAutorizado" ADD CONSTRAINT "NumeroAutorizado_logoArquivoId_fkey" FOREIGN KEY ("logoArquivoId") REFERENCES "Arquivo"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Quem atende conversas também cria orçamentos (perfil padrão das empresas que já existem)
UPDATE "Perfil" SET "permissoes" = array_append("permissoes", 'orcamentos.ver')
 WHERE "padrao" AND "nome" = 'Operador' AND NOT ('orcamentos.ver' = ANY ("permissoes"));
