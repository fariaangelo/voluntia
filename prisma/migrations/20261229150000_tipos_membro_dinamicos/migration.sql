-- Tipos de membro configuráveis por igreja.
-- Os 4 tipos atuais viram registros padrão e os vínculos existentes são preenchidos.
CREATE TABLE "tipos_membro" (
    "id" TEXT NOT NULL,
    "igreja_id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "chave" TEXT NOT NULL,
    "protegido" BOOLEAN NOT NULL DEFAULT false,
    "acesso_total" BOOLEAN NOT NULL DEFAULT false,
    "padrao" BOOLEAN NOT NULL DEFAULT false,
    "ordem" INTEGER NOT NULL DEFAULT 0,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tipos_membro_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "tipos_membro_igreja_id_chave_key" ON "tipos_membro"("igreja_id", "chave");
CREATE INDEX "tipos_membro_igreja_id_idx" ON "tipos_membro"("igreja_id");

ALTER TABLE "tipos_membro" ADD CONSTRAINT "tipos_membro_igreja_id_fkey"
    FOREIGN KEY ("igreja_id") REFERENCES "igrejas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "usuarios" ADD COLUMN "tipo_membro_id" TEXT;
ALTER TABLE "convites" ADD COLUMN "tipo_membro_id" TEXT;

INSERT INTO "tipos_membro" ("id", "igreja_id", "nome", "chave", "protegido", "acesso_total", "padrao", "ordem")
SELECT gen_random_uuid()::text, i."id", v.nome, v.chave, v.protegido, v.acesso_total, v.padrao, v.ordem
FROM "igrejas" i
CROSS JOIN (VALUES
    ('Administrador', 'ADMIN', true, true, false, 0),
    ('Pastor', 'PASTOR', false, false, false, 1),
    ('Líder de louvor', 'LIDER_LOUVOR', false, false, false, 2),
    ('Membro', 'MEMBRO', false, false, true, 3)
) AS v(nome, chave, protegido, acesso_total, padrao, ordem);

UPDATE "usuarios" u
SET "tipo_membro_id" = t."id"
FROM "tipos_membro" t
WHERE t."igreja_id" = u."igreja_id" AND t."chave" = u."papel_global"::text;

UPDATE "convites" c
SET "tipo_membro_id" = t."id"
FROM "tipos_membro" t
WHERE t."igreja_id" = c."igreja_id" AND t."chave" = c."papel_global"::text;

ALTER TABLE "usuarios" ADD CONSTRAINT "usuarios_tipo_membro_id_fkey"
    FOREIGN KEY ("tipo_membro_id") REFERENCES "tipos_membro"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "convites" ADD CONSTRAINT "convites_tipo_membro_id_fkey"
    FOREIGN KEY ("tipo_membro_id") REFERENCES "tipos_membro"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "usuarios_tipo_membro_id_idx" ON "usuarios"("tipo_membro_id");
CREATE INDEX "convites_tipo_membro_id_idx" ON "convites"("tipo_membro_id");
