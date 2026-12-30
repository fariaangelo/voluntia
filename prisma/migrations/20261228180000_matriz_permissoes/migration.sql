-- Matriz de permissões: recurso × papel, por igreja (linhas ausentes = comportamento padrão)
CREATE TABLE "permissoes" (
    "id" TEXT NOT NULL,
    "igreja_id" TEXT NOT NULL,
    "recurso" TEXT NOT NULL,
    "papel" TEXT NOT NULL,
    "liberado" BOOLEAN NOT NULL DEFAULT false,
    "atualizada_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "permissoes_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "permissoes_igreja_id_recurso_papel_key" ON "permissoes"("igreja_id", "recurso", "papel");
CREATE INDEX "permissoes_igreja_id_idx" ON "permissoes"("igreja_id");
ALTER TABLE "permissoes" ADD CONSTRAINT "permissoes_igreja_id_fkey" FOREIGN KEY ("igreja_id") REFERENCES "igrejas"("id") ON DELETE CASCADE ON UPDATE CASCADE;
