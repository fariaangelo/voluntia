-- Notificações de escala: novos canais (aviso no app e e-mail), leitura e deduplicação
ALTER TYPE "CanalNotificacao" ADD VALUE 'APP';
ALTER TYPE "CanalNotificacao" ADD VALUE 'EMAIL';
ALTER TABLE "notificacoes" ADD COLUMN "lida_em" TIMESTAMP(3);
ALTER TABLE "notificacoes" ADD COLUMN "chave" TEXT;
CREATE UNIQUE INDEX "notificacoes_chave_key" ON "notificacoes"("chave");
CREATE INDEX "notificacoes_usuario_id_canal_lida_em_idx" ON "notificacoes"("usuario_id", "canal", "lida_em");
