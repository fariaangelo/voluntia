import { rota, lerJson } from "@/server/http";
import { exigirUsuario } from "@/server/auth/session";
import { registrarAula } from "@/server/services/escola-biblica.service";

// Lança presença e nota (0–10) do aluno na data da aula (mesma data atualiza).
export const POST = rota(async (req: Request) => {
  const ctx = await exigirUsuario();
  return Response.json(await registrarAula(ctx, await lerJson(req)), { status: 201 });
});
