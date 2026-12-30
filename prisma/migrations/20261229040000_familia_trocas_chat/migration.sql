-- CreateTable
CREATE TABLE "regras_familia" (
    "id" TEXT NOT NULL,
    "igreja_id" TEXT NOT NULL,
    "usuario_a_id" TEXT NOT NULL,
    "usuario_b_id" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "regras_familia_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trocas_escala" (
    "id" TEXT NOT NULL,
    "igreja_id" TEXT NOT NULL,
    "escala_id" TEXT NOT NULL,
    "solicitante_id" TEXT NOT NULL,
    "substituto_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDENTE',
    "motivo" TEXT,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "respondido_em" TIMESTAMP(3),

    CONSTRAINT "trocas_escala_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mensagens_chat" (
    "id" TEXT NOT NULL,
    "igreja_id" TEXT NOT NULL,
    "autor_id" TEXT NOT NULL,
    "conteudo" TEXT NOT NULL,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mensagens_chat_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "regras_familia_igreja_id_idx" ON "regras_familia"("igreja_id");

-- CreateIndex
CREATE UNIQUE INDEX "regras_familia_igreja_id_usuario_a_id_usuario_b_id_key" ON "regras_familia"("igreja_id", "usuario_a_id", "usuario_b_id");

-- CreateIndex
CREATE INDEX "trocas_escala_igreja_id_status_idx" ON "trocas_escala"("igreja_id", "status");

-- CreateIndex
CREATE INDEX "trocas_escala_escala_id_idx" ON "trocas_escala"("escala_id");

-- CreateIndex
CREATE INDEX "mensagens_chat_igreja_id_criado_em_idx" ON "mensagens_chat"("igreja_id", "criado_em");
