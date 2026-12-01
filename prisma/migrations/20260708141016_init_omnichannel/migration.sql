-- CreateTable
CREATE TABLE "operadores" (
    "id" UUID NOT NULL,
    "nome" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "senha_hash" TEXT NOT NULL,
    "foto_url" TEXT,
    "status" TEXT NOT NULL DEFAULT 'offline',
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "operadores_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contatos" (
    "id" UUID NOT NULL,
    "nome" TEXT,
    "telefone_whatsapp" TEXT,
    "id_messenger" TEXT,
    "email" TEXT,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contatos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "atendimentos" (
    "id" UUID NOT NULL,
    "contato_id" UUID,
    "operador_id" UUID,
    "canal" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'aberto',
    "dados_fluxo" JSONB NOT NULL DEFAULT '{}',
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "iniciado_em" TIMESTAMP(3),
    "fechado_em" TIMESTAMP(3),

    CONSTRAINT "atendimentos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mensagens" (
    "id" UUID NOT NULL,
    "atendimento_id" UUID NOT NULL,
    "remetente_tipo" TEXT NOT NULL,
    "conteudo" TEXT,
    "tipo_midia" TEXT NOT NULL DEFAULT 'texto',
    "url_midia" TEXT,
    "lida" BOOLEAN NOT NULL DEFAULT false,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mensagens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "estatisticas_diarias" (
    "id" UUID NOT NULL,
    "data" DATE NOT NULL,
    "total_atendimentos" INTEGER NOT NULL DEFAULT 0,
    "atendimentos_fechados" INTEGER NOT NULL DEFAULT 0,
    "tma_segundos" INTEGER NOT NULL DEFAULT 0,
    "atualizado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "estatisticas_diarias_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "operadores_email_key" ON "operadores"("email");

-- CreateIndex
CREATE UNIQUE INDEX "contatos_telefone_whatsapp_key" ON "contatos"("telefone_whatsapp");

-- CreateIndex
CREATE UNIQUE INDEX "contatos_id_messenger_key" ON "contatos"("id_messenger");

-- CreateIndex
CREATE INDEX "atendimentos_status_idx" ON "atendimentos"("status");

-- CreateIndex
CREATE INDEX "atendimentos_dados_fluxo_idx" ON "atendimentos" USING GIN ("dados_fluxo");

-- CreateIndex
CREATE INDEX "mensagens_atendimento_id_idx" ON "mensagens"("atendimento_id");

-- CreateIndex
CREATE UNIQUE INDEX "estatisticas_diarias_data_key" ON "estatisticas_diarias"("data");

-- AddForeignKey
ALTER TABLE "atendimentos" ADD CONSTRAINT "atendimentos_contato_id_fkey" FOREIGN KEY ("contato_id") REFERENCES "contatos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "atendimentos" ADD CONSTRAINT "atendimentos_operador_id_fkey" FOREIGN KEY ("operador_id") REFERENCES "operadores"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mensagens" ADD CONSTRAINT "mensagens_atendimento_id_fkey" FOREIGN KEY ("atendimento_id") REFERENCES "atendimentos"("id") ON DELETE CASCADE ON UPDATE CASCADE;
