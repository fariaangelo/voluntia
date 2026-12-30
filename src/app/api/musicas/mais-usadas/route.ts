import { z } from "zod";
import { rota } from "@/server/http";
import { exigirUsuario } from "@/server/auth/session";
import { exigir, podeAcesso } from "@/server/auth/permissoes";
import { maisUsadas } from "@/server/services/musica.service";

export const GET = rota(async (req: Request) => {
  const ctx = await exigirUsuario();
  exigir(podeAcesso(ctx, "mais-usadas"), "Você não tem permissão para ver os louvores mais utilizados.");
  const limite = z.coerce.number().int().min(1).max(100).default(20)
    .parse(new URL(req.url).searchParams.get("limite") ?? undefined);
  return Response.json({ musicas: await maisUsadas(ctx, limite) });
});
