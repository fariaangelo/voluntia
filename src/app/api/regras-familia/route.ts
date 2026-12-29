import { z } from "zod";
import { rota, lerJson, HttpError } from "@/server/http";
import { prisma } from "@/lib/prisma";
import { exigirUsuario } from "@/server/auth/session";
import { ehPastor, ehLiderLouvorEfetivo, podeAdministrar, podeAcesso, type Contexto } from "@/server/auth/permissoes";

const grupoSchema = z.object({
  id: z.string().min(1).optional(),
  nome: z.string().trim().min(2, "Informe o nome da família.").max(80),
  tipo: z.enum(["SEMPRE_JUNTOS", "NUNCA_JUNTOS"]),
  usuarioIds: z.array(z.string().min(1)).min(2, "Escolha ao menos duas pessoas.").max(30),
});

function podeGerenciar(ctx: Contexto) {
  return podeAdministrar(ctx) || ehPastor(ctx) || ehLiderLouvorEfetivo(ctx) || podeAcesso(ctx, "escalas");
}

export const GET = rota(async () => {
  const ctx = await exigirUsuario();
  const [grupos, regras] = await Promise.all([
    prisma.grupoFamiliar.findMany({
      where: { igrejaId: ctx.igrejaId },
      orderBy: { nome: "asc" },
      include: { membros: { select: { usuarioId: true } } },
    }),
    prisma.regraFamilia.findMany({
      where: { igrejaId: ctx.igrejaId },
      orderBy: { criadoEm: "desc" },
    }),
  ]);
  return Response.json({
    grupos: grupos.map((g) => ({
      id: g.id,
      nome: g.nome,
      tipo: g.tipo,
      usuarioIds: g.membros.map((m) => m.usuarioId),
    })),
    regras,
  });
});

export const POST = rota(async (req: Request) => {
  const ctx = await exigirUsuario();
  if (!podeGerenciar(ctx)) {
    throw new HttpError(403, "Sem permissão para gerenciar regras de família.");
  }
  const d = grupoSchema.parse(await lerJson(req));
  const usuarioIds = [...new Set(d.usuarioIds)];
  if (usuarioIds.length < 2) throw new HttpError(400, "Escolha pelo menos duas pessoas diferentes.");
  const validos = await prisma.usuario.count({
    where: { id: { in: usuarioIds }, igrejaId: ctx.igrejaId },
  });
  if (validos !== usuarioIds.length) throw new HttpError(400, "Há pessoas que não pertencem a esta igreja.");

  const grupo = await prisma.$transaction(async (tx) => {
    if (d.id) {
      const existente = await tx.grupoFamiliar.findFirst({
        where: { id: d.id, igrejaId: ctx.igrejaId },
        select: { id: true },
      });
      if (!existente) throw new HttpError(404, "Grupo familiar não encontrado.");
      return tx.grupoFamiliar.update({
        where: { id: existente.id },
        data: {
          nome: d.nome,
          tipo: d.tipo,
          membros: {
            deleteMany: {},
            create: usuarioIds.map((usuarioId) => ({ usuarioId })),
          },
        },
        include: { membros: { select: { usuarioId: true } } },
      });
    }
    return tx.grupoFamiliar.create({
      data: {
        igrejaId: ctx.igrejaId,
        nome: d.nome,
        tipo: d.tipo,
        membros: { create: usuarioIds.map((usuarioId) => ({ usuarioId })) },
      },
      include: { membros: { select: { usuarioId: true } } },
    });
  });

  return Response.json({
    grupo: {
      id: grupo.id,
      nome: grupo.nome,
      tipo: grupo.tipo,
      usuarioIds: grupo.membros.map((m) => m.usuarioId),
    },
  }, { status: d.id ? 200 : 201 });
});

export const DELETE = rota(async (req: Request) => {
  const ctx = await exigirUsuario();
  if (!podeGerenciar(ctx)) {
    throw new HttpError(403, "Sem permissão para gerenciar regras de família.");
  }
  const id = new URL(req.url).searchParams.get("id");
  if (!id) throw new HttpError(400, "ID obrigatório.");
  const apagados = await prisma.grupoFamiliar.deleteMany({ where: { id, igrejaId: ctx.igrejaId } });
  if (!apagados.count) throw new HttpError(404, "Grupo familiar não encontrado.");
  return Response.json({ ok: true });
});
