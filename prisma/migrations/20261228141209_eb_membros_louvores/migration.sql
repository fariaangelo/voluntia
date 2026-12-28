-- AlterTable
ALTER TABLE "musicas" ADD COLUMN     "publicado" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "usuario_id" TEXT;

-- AlterTable
ALTER TABLE "spotify_configs" ALTER COLUMN "atualizado_em" DROP DEFAULT;

-- AlterTable
ALTER TABLE "usuarios" ADD COLUMN     "data_nascimento" DATE,
ADD COLUMN     "endereco" TEXT;

-- CreateTable
CREATE TABLE "alunos_eb" (
    "id" TEXT NOT NULL,
    "igreja_id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "serie_etario" TEXT,
    "nome_pai" TEXT,
    "nome_mae" TEXT,
    "usuario_id" TEXT,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "alunos_eb_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "aulas_eb" (
    "id" TEXT NOT NULL,
    "aluno_id" TEXT NOT NULL,
    "data_aula" DATE NOT NULL,
    "presente" BOOLEAN NOT NULL DEFAULT false,
    "nota" DOUBLE PRECISION,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "aulas_eb_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "alunos_eb_igreja_id_idx" ON "alunos_eb"("igreja_id");

-- CreateIndex
CREATE UNIQUE INDEX "aulas_eb_aluno_id_data_aula_key" ON "aulas_eb"("aluno_id", "data_aula");

-- AddForeignKey
ALTER TABLE "musicas" ADD CONSTRAINT "musicas_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alunos_eb" ADD CONSTRAINT "alunos_eb_igreja_id_fkey" FOREIGN KEY ("igreja_id") REFERENCES "igrejas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alunos_eb" ADD CONSTRAINT "alunos_eb_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "aulas_eb" ADD CONSTRAINT "aulas_eb_aluno_id_fkey" FOREIGN KEY ("aluno_id") REFERENCES "alunos_eb"("id") ON DELETE CASCADE ON UPDATE CASCADE;
