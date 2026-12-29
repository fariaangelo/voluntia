import { prisma } from "@/lib/prisma";
import { env } from "@/lib/env";
import { enviarEmail } from "@/server/mail/mailer";
import type { Prisma } from "@prisma/client";

const TZ = "America/Sao_Paulo";

export type PayloadNotificacao = {
  titulo: string;
  mensagem: string;
  link?: string | null;
};

export type UsuarioNotificavel = {
  id: string;
  email?: string | null;
  ativo?: boolean;
  preCadastro?: boolean;
};

export function formatarDataHora(data: Date): string {
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit", timeZone: TZ,
  }).format(data);
}

function linkCompleto(caminho?: string | null): string {
  const base = env().APP_URL.replace(/\/+$/, "");
  if (!caminho) return base;
  if (/^https?:\/\//.test(caminho)) return caminho;
  return `${base}${caminho.startsWith("/") ? "" : "/"}${caminho}`;
}

// Cria o aviso no app e dispara o e-mail (best-effort) para o usuário.
// `chave` evita duplicar (ex.: lembrete de uma mesma escala); quando já existe,
// retorna false sem criar nem enviar nada. Erros de e-mail nunca quebram a ação.
export async function notificarUsuario(
  igrejaId: string,
  usuario: UsuarioNotificavel,
  tipo: string,
  dados: PayloadNotificacao,
  chave?: string,
  opcoes?: { email?: boolean },
): Promise<boolean> {
  if (usuario.preCadastro || usuario.ativo === false) return false;
  let criada = false;
  try {
    if (chave) {
      const ja = await prisma.notificacao.findUnique({ where: { chave }, select: { id: true } });
      if (ja) return false;
    }
    await prisma.notificacao.create({
      data: {
        usuarioId: usuario.id,
        canal: "APP",
        tipo,
        payload: dados as Prisma.InputJsonValue,
        status: "ENVIADA",
        enviadaEm: new Date(),
        chave: chave ?? null,
      },
    });
    criada = true;
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") return false; // corrida: já criada
    console.error("[notificacao] falha ao gravar aviso no app:", e);
    return false;
  }

  // E-mail em segundo plano: uma falha de SMTP não atrasa nem impede a ação no app.
  // Tipos com opcoes.email === false (ex.: chat) só geram aviso no app.
  if (usuario.email && opcoes?.email !== false) {
    const chaveEmail = chave ? `${chave}:email` : undefined;
    void enviarEmail({
      to: usuario.email,
      subject: `Voluntia — ${dados.titulo}`,
      text: `${dados.mensagem}\n\n${linkCompleto(dados.link)}\n\nEste é um aviso automático do Voluntia.`,
    }, igrejaId)
      .then(async () => {
        await prisma.notificacao.create({
          data: {
            usuarioId: usuario.id, canal: "EMAIL", tipo,
            payload: dados as Prisma.InputJsonValue,
            status: "ENVIADA", tentativas: 1, enviadaEm: new Date(),
            chave: chaveEmail ?? null,
          },
        }).catch(() => {});
      })
      .catch(async (e) => {
        console.error("[notificacao] falha ao enviar e-mail:", e);
        await prisma.notificacao.create({
          data: {
            usuarioId: usuario.id, canal: "EMAIL", tipo,
            payload: dados as Prisma.InputJsonValue,
            status: "FALHOU", tentativas: 1,
            chave: chaveEmail ?? null,
          },
        }).catch(() => {});
      });
  }
  return criada;
}

export type ItemEscalaNotificacao = {
  usuario: UsuarioNotificavel;
  evento: { titulo: string; dataHora: Date };
  funcaoNome: string;
  grupoNome?: string | null;
};

function descricaoEscala(item: ItemEscalaNotificacao): string {
  const data = formatarDataHora(item.evento.dataHora);
  const grupo = item.grupoNome ? ` (${item.grupoNome})` : "";
  return `${item.evento.titulo} em ${data} como ${item.funcaoNome}${grupo}`;
}

export async function notificarEscalaAtribuida(igrejaId: string, item: ItemEscalaNotificacao) {
  return notificarUsuario(igrejaId, item.usuario, "ESCALA_ATRIBUIDA", {
    titulo: `Você foi escalado(a): ${item.evento.titulo}`,
    mensagem: `Você foi escalado(a) para ${descricaoEscala(item)}. Confirme sua presença em Minhas escalas.`,
    link: "/minhas-escalas",
  });
}

export async function notificarEscalaRemovida(igrejaId: string, item: ItemEscalaNotificacao) {
  return notificarUsuario(igrejaId, item.usuario, "ESCALA_REMOVIDA", {
    titulo: `Você saiu da escala: ${item.evento.titulo}`,
    mensagem: `Você foi removido(a) da escala de ${descricaoEscala(item)}.`,
    link: "/minhas-escalas",
  });
}

export async function notificarEscalaAlterada(
  igrejaId: string,
  usuarios: UsuarioNotificavel[],
  evento: { titulo: string; dataHora: Date },
  dataAnterior?: Date,
) {
  const mudouData = dataAnterior ? dataAnterior.getTime() !== evento.dataHora.getTime() : false;
  const mensagem = mudouData
    ? `A escala de ${evento.titulo} mudou de ${formatarDataHora(dataAnterior!)} para ${formatarDataHora(evento.dataHora)}. Confira os detalhes em Minhas escalas.`
    : `A escala de ${evento.titulo} (${formatarDataHora(evento.dataHora)}) foi atualizada. Confira os detalhes em Minhas escalas.`;
  await Promise.all(usuarios.map((u) => notificarUsuario(igrejaId, u, "ESCALA_ALTERADA", {
    titulo: `Sua escala mudou: ${evento.titulo}`,
    mensagem,
    link: "/minhas-escalas",
  })));
}

export async function notificarEscalaCancelada(
  igrejaId: string,
  usuarios: UsuarioNotificavel[],
  evento: { titulo: string; dataHora: Date },
) {
  await Promise.all(usuarios.map((u) => notificarUsuario(igrejaId, u, "ESCALA_CANCELADA", {
    titulo: `Culto cancelado: ${evento.titulo}`,
    mensagem: `O culto ${evento.titulo} de ${formatarDataHora(evento.dataHora)} foi cancelado. Você não precisa mais comparecer.`,
    link: "/minhas-escalas",
  })));
}

export type ItemEscalaGerada = {
  usuarioId: string;
  titulo: string;
  dataHora: Date;
  funcaoNome: string;
};

// Vários cultos gerados de uma vez: agrupa por pessoa e manda um único aviso/e-mail.
export async function notificarEscalasGeradas(igrejaId: string, itens: ItemEscalaGerada[]) {
  if (!itens.length) return;
  const ids = [...new Set(itens.map((i) => i.usuarioId))];
  const usuarios = await prisma.usuario.findMany({
    where: { id: { in: ids }, igrejaId, ativo: true, preCadastro: false },
    select: { id: true, email: true, ativo: true, preCadastro: true },
  });
  const porUsuario = new Map<string, ItemEscalaGerada[]>();
  for (const item of itens) {
    const lista = porUsuario.get(item.usuarioId) ?? [];
    lista.push(item);
    porUsuario.set(item.usuarioId, lista);
  }
  await Promise.all(usuarios.map(async (u) => {
    const lista = (porUsuario.get(u.id) ?? []).sort((a, b) => a.dataHora.getTime() - b.dataHora.getTime());
    if (!lista.length) return;
    const linhas = lista.map((i) => `• ${formatarDataHora(i.dataHora)} — ${i.titulo} (${i.funcaoNome})`);
    await notificarUsuario(igrejaId, u, "ESCALA_GERADA", {
      titulo: "Você foi escalado(a) em novos cultos",
      mensagem: `Você foi escalado(a) nos seguintes cultos:\n${linhas.join("\n")}`,
      link: "/minhas-escalas",
    });
  }));
}

// Lembrete 1 dia antes: escalas ativas (pendentes ou confirmadas) de cultos que
// acontecem nas próximas 24h, criadas há mais de 12h (quem foi escalado agora já
// recebeu o aviso de atribuição).
// A chave única "lembrete-escala:<id>" garante envio uma única vez por escala.
export async function enviarLembretesEscala(agora: Date = new Date()): Promise<{ verificadas: number; criadas: number }> {
  const limite = new Date(agora.getTime() + 24 * 60 * 60 * 1000);
  const limiteCriacao = new Date(agora.getTime() - 12 * 60 * 60 * 1000);
  const escalas = await prisma.escala.findMany({
    where: {
      status: { in: ["PENDENTE", "CONFIRMADO"] },
      criadaEm: { lte: limiteCriacao },
      evento: { cancelado: false, dataHora: { gte: agora, lte: limite } },
      usuario: { ativo: true, preCadastro: false },
    },
    select: {
      id: true,
      usuario: { select: { id: true, email: true, ativo: true, preCadastro: true } },
      funcao: { select: { nome: true } },
      grupo: { select: { nome: true } },
      evento: { select: { igrejaId: true, titulo: true, dataHora: true } },
    },
  });
  if (!escalas.length) return { verificadas: 0, criadas: 0 };
  const chaves = escalas.map((e) => `lembrete-escala:${e.id}`);
  const existentes = await prisma.notificacao.findMany({
    where: { chave: { in: chaves } },
    select: { chave: true },
  });
  const jaEnviadas = new Set(existentes.map((n) => n.chave));
  let criadas = 0;
  for (const e of escalas) {
    const chave = `lembrete-escala:${e.id}`;
    if (jaEnviadas.has(chave)) continue;
    const grupo = e.grupo?.nome ? ` (${e.grupo.nome})` : "";
    const ok = await notificarUsuario(
      e.evento.igrejaId,
      e.usuario,
      "ESCALA_LEMBRETE",
      {
        titulo: `Lembrete de escala: ${e.evento.titulo}`,
        mensagem: `Você tem escala em ${e.evento.titulo} (${formatarDataHora(e.evento.dataHora)}) como ${e.funcao.nome}${grupo}. Confira os detalhes em Minhas escalas.`,
        link: "/minhas-escalas",
      },
      chave,
    );
    if (ok) criadas++;
  }
  return { verificadas: escalas.length, criadas };
}
