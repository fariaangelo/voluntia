import { z } from "zod";
import { rota, lerJson, HttpError } from "@/server/http";
import { prisma } from "@/lib/prisma";
import { exigirUsuario } from "@/server/auth/session";

const msgSchema = z.object({
  conteudo: z.string().trim().min(1, "Digite uma mensagem.").max(1000),
});

export const GET = rota(async () => {
  const ctx = await exigirUsuario();
  const msgs = await prisma.mensagemChat.findMany({
    where: { igrejaId: ctx.igrejaId },
    orderBy: { criadoEm: "desc" },
    take: 60,
  });
  const autorIds = [...new Set(msgs.map((m) => m.autorId))];
  const autores = await prisma.usuario.findMany({
    where: { id: { in: autorIds } },
    select: { id: true, nome: true, papelGlobal: true, foto: true },
  });
  const mapa = new Map(autores.map((a) => [a.id, a]));
  const mensagens = msgs.reverse().map((m) => ({
    id: m.id,
    conteudo: m.conteudo,
    criadoEm: m.criadoEm,
    autorId: m.autorId,
    autor: mapa.get(m.autorId) ?? { id: m.autorId, nome: "Membro", papelGlobal: "MEMBRO", foto: null },
  }));
  return Response.json({ mensagens, euId: ctx.id });
});

export const POST = rota(async (req: Request) => {
  const ctx = await exigirUsuario();
  const d = msgSchema.parse(await lerJson(req));
  if (!d.conteudo) throw new HttpError(400, "Mensagem vazia.");
  const m = await prisma.mensagemChat.create({
    data: { igrejaId: ctx.igrejaId, autorId: ctx.id, conteudo: d.conteudo },
  });
  return Response.json({ mensagem: m }, { status: 201 });
});
