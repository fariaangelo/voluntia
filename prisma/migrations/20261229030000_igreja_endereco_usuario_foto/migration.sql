-- Endereço da igreja (carteirinha) e foto do membro (nullable p/ instalações existentes)
ALTER TABLE "igrejas" ADD COLUMN "endereco" TEXT;
ALTER TABLE "usuarios" ADD COLUMN "foto" TEXT;
