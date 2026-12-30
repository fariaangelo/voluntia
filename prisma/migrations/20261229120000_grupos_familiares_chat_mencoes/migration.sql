-- Grupos familiares (vários membros por família) para a escala automática
CREATE TABLE "grupos_familiares" (
    "id" TEXT NOT NULL,
    "igreja_id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "grupos_familiares_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "grupos_familiares_membros" (
    "grupo_id" TEXT NOT NULL,
    "usuario_id" TEXT NOT NULL,

    CONSTRAINT "grupos_familiares_membros_pkey" PRIMARY KEY ("grupo_id","usuario_id")
);

CREATE INDEX "grupos_familiares_igreja_id_idx" ON "grupos_familiares"("igreja_id");

ALTER TABLE "grupos_familiares" ADD CONSTRAINT "grupos_familiares_igreja_id_fkey"
    FOREIGN KEY ("igreja_id") REFERENCES "igrejas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "grupos_familiares_membros" ADD CONSTRAINT "grupos_familiares_membros_grupo_id_fkey"
    FOREIGN KEY ("grupo_id") REFERENCES "grupos_familiares"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "grupos_familiares_membros" ADD CONSTRAINT "grupos_familiares_membros_usuario_id_fkey"
    FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Chat: conversa privada (destinatário) e menções
ALTER TABLE "mensagens_chat" ADD COLUMN "destinatario_id" TEXT;
ALTER TABLE "mensagens_chat" ADD COLUMN "mencoes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

CREATE INDEX "mensagens_chat_igreja_id_destinatario_id_criado_em_idx"
    ON "mensagens_chat"("igreja_id", "destinatario_id", "criado_em");
