import { rota, lerJson } from "@/server/http";
import { exigirUsuario } from "@/server/auth/session";
import { salvarAluno, excluirAluno } from "@/server/services/escola-biblica.service";

type P = { params: Promise<{ id: string }> };

export const PUT = rota(async (req: Request, { params }: P) => {
  const ctx = await exigirUsuario();
  return Response.json(await salvarAluno(ctx, await lerJson(req), (await params).id));
});

export const DELETE = rota(async (_req: Request, { params }: P) => {
  const ctx = await exigirUsuario();
  return Response.json(await excluirAluno(ctx, (await params).id));
});
