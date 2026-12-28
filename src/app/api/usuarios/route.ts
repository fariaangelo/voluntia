import { rota } from "@/server/http";
import { exigirUsuario } from "@/server/auth/session";
import { prisma } from "@/lib/prisma";

export const GET = rota(async () => {
  const ctx = await exigirUsuario();
  const funcoes = await prisma.funcao.findMany({
    where: { area: { igrejaId: ctx.igrejaId } },
    orderBy: [{ area: { nome: "asc" } }, { nome: "asc" }],
    select: { id: true, nome: true, areaId: true, area: { select: { nome: true } } },
  });
  const grupos = await prisma.grupo.findMany({
    where: { area: { igrejaId: ctx.igrejaId } },
    orderBy: { nome: "asc" },
    select: { id: true, nome: true },
  });
  return Response.json({
    euId: ctx.id,
    funcoes,
    grupos,
  });
});
