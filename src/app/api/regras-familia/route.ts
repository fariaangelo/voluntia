import { z } from "zod";
import { rota, lerJson, HttpError } from "@/server/http";
import { prisma } from "@/lib/prisma";
import { exigirUsuario } from "@/server/auth/session";
import { ehPastor, ehLiderLouvor } from "@/server/auth/permissoes";

const criarSchema = z.object({
  usuarioAId: z.string().min(1),
  usuarioBId: z.string().min(1),
  tipo: z.enum(["SEMPRE_JUNTOS", "NUNCA_JUNTOS"]),
});

export const GET = rota(async () => {
  const ctx = await exigirUsuario();
  const regras = await prisma.regraFamilia.findMany({
    where: { igrejaId: ctx.igrejaId },
    orderBy: { criadoEm: "desc" },
  });
  return Response.json({ regras });
});

export const POST = rota(async (req: Request) => {
  const ctx = await exigirUsuario();
  if (!ehPastor(ctx) && !ehLiderLouvor(ctx)) {
    throw new HttpError(403, "Sem permissão para gerenciar regras de família.");
  }
  const d = criarSchema.parse(await lerJson(req));
  if (d.usuarioAId === d.usuarioBId) {
    throw new HttpError(400, "Selecione duas pessoas diferentes.");
  }
  const [a, b] = d.usuarioAId < d.usuarioBId ? [d.usuarioAId, d.usuarioBId] : [d.usuarioBId, d.usuarioAId];
  const regra = await prisma.regraFamilia.upsert({
    where: { igrejaId_usuarioAId_usuarioBId: { igrejaId: ctx.igrejaId, usuarioAId: a, usuarioBId: b } },
    update: { tipo: d.tipo },
    create: { igrejaId: ctx.igrejaId, usuarioAId: a, usuarioBId: b, tipo: d.tipo },
  });
  return Response.json({ regra }, { status: 201 });
});

export const DELETE = rota(async (req: Request) => {
  const ctx = await exigirUsuario();
  if (!ehPastor(ctx) && !ehLiderLouvor(ctx)) {
    throw new HttpError(403, "Sem permissão para gerenciar regras de família.");
  }
  const id = new URL(req.url).searchParams.get("id");
  if (!id) throw new HttpError(400, "ID obrigatório.");
  await prisma.regraFamilia.deleteMany({ where: { id, igrejaId: ctx.igrejaId } });
  return Response.json({ ok: true });
});
