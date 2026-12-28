import { z } from "zod";
import { rota, lerJson } from "@/server/http";
import { exigirUsuario } from "@/server/auth/session";
import { prisma } from "@/lib/prisma";

type Payload = { titulo?: string; mensagem?: string; link?: string | null };

export const GET = rota(async () => {
  const ctx = await exigirUsuario();
  const [notificacoes, naoLidas] = await Promise.all([
    prisma.notificacao.findMany({
      where: { usuarioId: ctx.id, canal: "APP", status: { not: "CANCELADA" } },
      orderBy: { agendadaPara: "desc" },
      take: 50,
      select: { id: true, tipo: true, payload: true, lidaEm: true, agendadaPara: true },
    }),
    prisma.notificacao.count({
      where: { usuarioId: ctx.id, canal: "APP", status: { not: "CANCELADA" }, lidaEm: null },
    }),
  ]);
  return Response.json({
    notificacoes: notificacoes.map((n) => {
      const p = (n.payload ?? {}) as Payload;
      return {
        id: n.id,
        tipo: n.tipo,
        titulo: p.titulo ?? "Notificação",
        mensagem: p.mensagem ?? "",
        link: p.link ?? null,
        lida: !!n.lidaEm,
        criadaEm: n.agendadaPara.toISOString(),
      };
    }),
    naoLidas,
  });
});

const marcarSchema = z.object({
  id: z.string().min(1).optional(),
  todas: z.boolean().optional(),
});

export const POST = rota(async (req: Request) => {
  const ctx = await exigirUsuario();
  const d = marcarSchema.parse(await lerJson(req));
  const agora = new Date();
  if (d.todas) {
    const r = await prisma.notificacao.updateMany({
      where: { usuarioId: ctx.id, canal: "APP", lidaEm: null },
      data: { lidaEm: agora },
    });
    return Response.json({ atualizadas: r.count });
  }
  if (!d.id) return Response.json({ erro: "Informe a notificação." }, { status: 400 });
  const r = await prisma.notificacao.updateMany({
    where: { id: d.id, usuarioId: ctx.id, canal: "APP" },
    data: { lidaEm: agora },
  });
  return Response.json({ atualizadas: r.count });
});
