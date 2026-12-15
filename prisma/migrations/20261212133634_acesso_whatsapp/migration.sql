-- CreateEnum
CREATE TYPE "TipoAutorizado" AS ENUM ('INSTALADOR', 'CLIENTE');

-- AlterEnum
ALTER TYPE "StatusMensagem" ADD VALUE 'ENVIANDO';

-- AlterTable
ALTER TABLE "Mensagem" ADD COLUMN     "conteudo" JSONB,
ADD COLUMN     "enviandoDesde" TIMESTAMP(3),
ADD COLUMN     "proximaTentativaEm" TIMESTAMP(3),
ADD COLUMN     "tentativas" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "NumeroAutorizado" (
    "id" SERIAL NOT NULL,
    "empresaId" INTEGER NOT NULL,
    "telefone" TEXT NOT NULL,
    "telefoneChave" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "tipo" "TipoAutorizado" NOT NULL DEFAULT 'INSTALADOR',
    "codParc" INTEGER,
    "vendedorId" INTEGER,
    "filialId" INTEGER,
    "observacao" TEXT,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "ativadoEm" TIMESTAMP(3),
    "codigoHash" TEXT,
    "codigoExpiraEm" TIMESTAMP(3),
    "tentativasCodigo" INTEGER NOT NULL DEFAULT 0,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NumeroAutorizado_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConfigBot" (
    "id" SERIAL NOT NULL,
    "empresaId" INTEGER NOT NULL,
    "exigirCodigoAtivacao" BOOLEAN NOT NULL DEFAULT true,
    "diasValidadeCodigo" INTEGER NOT NULL DEFAULT 7,
    "departamentoPadraoId" INTEGER,

    CONSTRAINT "ConfigBot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EventoBot" (
    "id" SERIAL NOT NULL,
    "empresaId" INTEGER NOT NULL,
    "telefoneChave" TEXT NOT NULL,
    "numeroAutorizadoId" INTEGER,
    "tipo" TEXT NOT NULL,
    "dados" JSONB,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EventoBot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "NumeroAutorizado_empresaId_telefoneChave_key" ON "NumeroAutorizado"("empresaId", "telefoneChave");

-- CreateIndex
CREATE UNIQUE INDEX "ConfigBot_empresaId_key" ON "ConfigBot"("empresaId");

-- CreateIndex
CREATE INDEX "EventoBot_empresaId_criadoEm_idx" ON "EventoBot"("empresaId", "criadoEm");

-- CreateIndex
CREATE INDEX "EventoBot_empresaId_telefoneChave_tipo_criadoEm_idx" ON "EventoBot"("empresaId", "telefoneChave", "tipo", "criadoEm");

-- CreateIndex
CREATE INDEX "Mensagem_status_proximaTentativaEm_idx" ON "Mensagem"("status", "proximaTentativaEm");

-- AddForeignKey
ALTER TABLE "NumeroAutorizado" ADD CONSTRAINT "NumeroAutorizado_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NumeroAutorizado" ADD CONSTRAINT "NumeroAutorizado_vendedorId_fkey" FOREIGN KEY ("vendedorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NumeroAutorizado" ADD CONSTRAINT "NumeroAutorizado_filialId_fkey" FOREIGN KEY ("filialId") REFERENCES "Filial"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConfigBot" ADD CONSTRAINT "ConfigBot_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConfigBot" ADD CONSTRAINT "ConfigBot_departamentoPadraoId_fkey" FOREIGN KEY ("departamentoPadraoId") REFERENCES "Departamento"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventoBot" ADD CONSTRAINT "EventoBot_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventoBot" ADD CONSTRAINT "EventoBot_numeroAutorizadoId_fkey" FOREIGN KEY ("numeroAutorizadoId") REFERENCES "NumeroAutorizado"("id") ON DELETE SET NULL ON UPDATE CASCADE;
