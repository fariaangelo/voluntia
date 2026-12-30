-- AlterTable: endereço do membro separado em rua, número, bairro e cidade (nullable p/ instalações existentes)
ALTER TABLE "usuarios" ADD COLUMN     "numero" TEXT,
ADD COLUMN     "bairro" TEXT,
ADD COLUMN     "cidade" TEXT;
