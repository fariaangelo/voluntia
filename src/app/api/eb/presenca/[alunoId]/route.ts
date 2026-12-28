import { rota } from "@/server/http";
import { exigirUsuario } from "@/server/auth/session";
import { presencaAluno } from "@/server/services/escola-biblica.service";

type P = { params: Promise<{ alunoId: string }> };

// Histórico de presença/notas de um aluno (mais recente primeiro) + resumo.
export const GET = rota(async (_req: Request, { params }: P) => {
  const ctx = await exigirUsuario();
  return Response.json(await presencaAluno(ctx, (await params).alunoId));
});
