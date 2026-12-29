import { z } from "zod";
import { rota, lerJson, HttpError } from "@/server/http";
import { prisma } from "@/lib/prisma";
import { exigirUsuario } from "@/server/auth/session";
import { notificarUsuario } from "@/server/services/notificacao.service";

const msgSchema = z.object({
  conteudo: z.string().trim().min(1, "Digite uma mensagem.").max(1000),
  destinatarioId: z.string().min(1).nullable().optional(),
  mencoes: z.array(z.string().min(1)).max(30).optional(),
});

const autorSelect = { id: true, nome: true, papelGlobal: true, foto: true, tipoMembro: { select: { chave: true, nome: true } } } as const;
const exporAutor = <T extends { papelGlobal: string; tipoMembro?: { chave: string; nome: string } | null }>(u: T) => ({
  ...u, papelGlobal: u.tipoMembro?.chave ?? u.papelGlobal, tipoNome: u.tipoMembro?.nome ?? null,
});

async function autoresPorIds(ids: string[]) {
  if (!ids.length) return new Map<string, ReturnType<typeof exporAutor>>();
  const autores = await prisma.usuario.findMany({
    where: { id: { in: ids } },
    select: autorSelect,
  });
  return new Map(autores.map((a) => [a.id, exporAutor(a)]));
}

type MensagemBanco = {
  id: string; conteudo: string; criadoEm: Date; autorId: string;
  destinatarioId: string | null; mencoes: string[];
};

async function serializarMensagens(msgs: MensagemBanco[]) {
  const autores = await autoresPorIds([...new Set(msgs.map((m) => m.autorId))]);
  return msgs.map((m) => ({
    id: m.id,
    conteudo: m.conteudo,
    criadoEm: m.criadoEm,
    autorId: m.autorId,
    destinatarioId: m.destinatarioId,
    mencoes: m.mencoes,
    autor: autores.get(m.autorId) ?? { id: m.autorId, nome: "Membro", papelGlobal: "MEMBRO", foto: null, tipoMembro: null, tipoNome: null },
  }));
}

export const GET = rota(async (req: Request) => {
  const ctx = await exigirUsuario();
  const com = new URL(req.url).searchParams.get("com");

  const usuarios = (await prisma.usuario.findMany({
    where: { igrejaId: ctx.igrejaId, ativo: true, preCadastro: false, id: { not: ctx.id } },
    orderBy: { nome: "asc" },
    select: autorSelect,
  })).map(exporAutor);

  if (com) {
    if (com === ctx.id) throw new HttpError(400, "Escolha outra pessoa para conversar.");
    const contato = await prisma.usuario.findFirst({
      where: { id: com, igrejaId: ctx.igrejaId },
      select: { ...autorSelect, ativo: true },
    });
    if (!contato || !contato.ativo) throw new HttpError(404, "Contato não encontrado.");
    const msgs = await prisma.mensagemChat.findMany({
      where: {
        igrejaId: ctx.igrejaId,
        destinatarioId: { not: null },
        OR: [
          { autorId: ctx.id, destinatarioId: com },
          { autorId: com, destinatarioId: ctx.id },
        ],
      },
      orderBy: { criadoEm: "desc" },
      take: 100,
    });
    return Response.json({
      mensagens: await serializarMensagens(msgs.reverse()),
      euId: ctx.id,
      contato: (() => { const c = exporAutor(contato); return { id: c.id, nome: c.nome, papelGlobal: c.papelGlobal, tipoNome: c.tipoNome, foto: c.foto }; })(),
      usuarios,
      conversaPrivada: true,
    });
  }

  const msgs = await prisma.mensagemChat.findMany({
    where: { igrejaId: ctx.igrejaId, destinatarioId: null },
    orderBy: { criadoEm: "desc" },
    take: 60,
  });
  return Response.json({
    mensagens: await serializarMensagens(msgs.reverse()),
    euId: ctx.id,
    usuarios,
    conversaPrivada: false,
  });
});

export const POST = rota(async (req: Request) => {
  const ctx = await exigirUsuario();
  const d = msgSchema.parse(await lerJson(req));
  const destinatarioId = d.destinatarioId?.trim() || null;
  let mencoes: string[] = [];
  let destinatario: { id: string; nome: string; email: string | null; ativo: boolean; preCadastro: boolean } | null = null;
  let mencionados: { id: string; email: string | null; ativo: boolean; preCadastro: boolean }[] = [];

  if (destinatarioId) {
    if (destinatarioId === ctx.id) throw new HttpError(400, "Não é possível enviar mensagem para si mesmo.");
    destinatario = await prisma.usuario.findFirst({
      where: { id: destinatarioId, igrejaId: ctx.igrejaId },
      select: { id: true, nome: true, email: true, ativo: true, preCadastro: true },
    });
    if (!destinatario || !destinatario.ativo) throw new HttpError(404, "Pessoa não encontrada.");
  } else {
    const ids = [...new Set((d.mencoes ?? []).filter((id) => id !== ctx.id))];
    if (ids.length) {
      mencionados = await prisma.usuario.findMany({
        where: { id: { in: ids }, igrejaId: ctx.igrejaId, ativo: true, preCadastro: false },
        select: { id: true, email: true, ativo: true, preCadastro: true },
      });
      mencoes = mencionados.map((u) => u.id);
    }
  }

  const m = await prisma.mensagemChat.create({
    data: {
      igrejaId: ctx.igrejaId,
      autorId: ctx.id,
      destinatarioId,
      conteudo: d.conteudo,
      mencoes,
    },
  });

  const resumo = d.conteudo.length > 140 ? `${d.conteudo.slice(0, 140)}…` : d.conteudo;
  if (destinatario) {
    await notificarUsuario(ctx.igrejaId, destinatario, "CHAT_PRIVADO", {
      titulo: `Nova mensagem de ${ctx.nome}`,
      mensagem: `${ctx.nome}: ${resumo}`,
      link: `/chat?com=${ctx.id}`,
    }, undefined, { email: false });
  } else if (mencionados.length) {
    await Promise.all(mencionados.map((u) => notificarUsuario(ctx.igrejaId, u, "CHAT_MENCAO", {
      titulo: `${ctx.nome} mencionou você no chat`,
      mensagem: `${ctx.nome}: ${resumo}`,
      link: "/chat",
    }, undefined, { email: false })));
  }

  return Response.json({ mensagem: m }, { status: 201 });
});
