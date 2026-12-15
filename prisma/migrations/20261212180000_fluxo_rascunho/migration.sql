-- Editor de fluxo: rascunho em edição e data da publicação
ALTER TABLE "Fluxo" ADD COLUMN "rascunho" JSONB;
ALTER TABLE "Fluxo" ADD COLUMN "publicadoEm" TIMESTAMP(3);
