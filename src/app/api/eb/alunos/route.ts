import { rota, lerJson } from "@/server/http";
import { exigirUsuario } from "@/server/auth/session";
import { listarAlunos, salvarAluno } from "@/server/services/escola-biblica.service";

// Lista alunos da Escola Bíblica (filtro opcional por série) + contas de pais para vincular.
export const GET = rota(async (req: Request) => {
  const ctx = await exigirUsuario();
  const q = new URL(req.url).searchParams;
  return Response.json(await listarAlunos(ctx, q.get("serie")?.trim() || undefined));
});

export const POST = rota(async (req: Request) => {
  const ctx = await exigirUsuario();
  return Response.json(await salvarAluno(ctx, await lerJson(req)), { status: 201 });
});
