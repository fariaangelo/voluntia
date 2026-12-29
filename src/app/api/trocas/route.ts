import { z } from "zod";
import { rota, lerJson, HttpError } from "@/server/http";
import { prisma } from "@/lib/prisma";
import { exigirUsuario } from "@/server/auth/session";
import { ehPastor, ehLiderLouvorEfetivo, podeAcesso } from "@/server/auth/permissoes";

const criarSchema = z.object({
  escalaId: z.string().min(1),
  substitutoId: z.string().min(1),
  motivo: z.string().trim().max(300).optional(),
});

const responderSchema = z.object({
  id: z.string().min(1),
  acao: z.enum(["APROVAR", "RECUSAR", "CANCELAR"]),
});

export const GET = rota(async () => {
  const ctx = await exigirUsuario();
  const gestor = ehPastor(ctx) || ehLiderLouvorEfetivo(ctx) || podeAcesso(ctx, "escalas");
  const trocas = await prisma.trocaEscala.findMany({
    where: {
      igrejaId: ctx.igrejaId,
      ...(gestor ? {} : { OR: [{ solicitanteId: ctx.id }, { substitutoId: ctx.id }] }),
    },
    orderBy: { criadoEm: "desc" },
    take: 50,
  });
  return Response.json({ trocas });
});

export const POST = rota(async (req: Request) => {
  const ctx = await exigirUsuario();
  const d = criarSchema.parse(await lerJson(req));
  const escala = await prisma.escala.findFirst({
    where: { id: d.escalaId, evento: { igrejaId: ctx.igrejaId } },
  });
  if (!escala) throw new HttpError(404, "Escala não encontrada.");
  if (escala.usuarioId !== ctx.id && !ehPastor(ctx) && !ehLiderLouvorEfetivo(ctx) && !podeAcesso(ctx, "escalas")) {
    throw new HttpError(403, "Você só pode solicitar troca da sua própria escala.");
  }
  if (d.substitutoId === escala.usuarioId) {
    throw new HttpError(400, "Escolha outro membro para a troca.");
  }
  const troca = await prisma.trocaEscala.create({
    data: {
      igrejaId: ctx.igrejaId,
      escalaId: escala.id,
      solicitanteId: escala.usuarioId,
      substitutoId: d.substitutoId,
      motivo: d.motivo || null,
    },
  });
  return Response.json({ troca }, { status: 201 });
});

export const PATCH = rota(async (req: Request) => {
  const ctx = await exigirUsuario();
  const d = responderSchema.parse(await lerJson(req));
  const troca = await prisma.trocaEscala.findFirst({
    where: { id: d.id, igrejaId: ctx.igrejaId },
  });
  if (!troca) throw new HttpError(404, "Solicitação não encontrada.");
  if (troca.status !== "PENDENTE") {
    throw new HttpError(400, "Esta solicitação já foi respondida.");
  }

  const gestor = ehPastor(ctx) || ehLiderLouvorEfetivo(ctx) || podeAcesso(ctx, "escalas");
  if (d.acao === "CANCELAR") {
    if (troca.solicitanteId !== ctx.id && !gestor) {
      throw new HttpError(403, "Sem permissão para cancelar.");
    }
    const atualizada = await prisma.trocaEscala.update({
      where: { id: troca.id },
      data: { status: "CANCELADA", respondidoEm: new Date() },
    });
    return Response.json({ troca: atualizada });
  }

  if (!gestor && troca.substitutoId !== ctx.id) {
    throw new HttpError(403, "Apenas o substituto ou a liderança pode responder.");
  }

  if (d.acao === "RECUSAR") {
    const atualizada = await prisma.trocaEscala.update({
      where: { id: troca.id },
      data: { status: "RECUSADA", respondidoEm: new Date() },
    });
    return Response.json({ troca: atualizada });
  }

  const [atualizada] = await prisma.$transaction([
    prisma.trocaEscala.update({
      where: { id: troca.id },
      data: { status: "APROVADA", respondidoEm: new Date() },
    }),
    prisma.escala.update({
      where: { id: troca.escalaId },
      data: { usuarioId: troca.substitutoId },
    }),
  ]);
  return Response.json({ troca: atualizada });
});
