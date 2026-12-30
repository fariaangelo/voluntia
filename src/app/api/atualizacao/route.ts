import { rota } from "@/server/http";
import { exigirUsuario } from "@/server/auth/session";
import { checarAtualizacao } from "@/server/services/atualizacao.service";

// GET /api/atualizacao — SOMENTE administrador: versão instalada vs. mais nova no
// GitHub (cache de 6h no servidor; falha de rede devolve "sem aviso", nunca erro).
export const GET = rota(async () => {
  const ctx = await exigirUsuario();
  return Response.json(await checarAtualizacao(ctx));
});
