import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { HttpError } from "@/server/http";
import { registrarAuditoria } from "@/server/audit";
import { exigir, podeAcesso, type Contexto } from "@/server/auth/permissoes";
import { normalizarNome } from "@/lib/normalizar-nome";

// Escola Bíblica: cadastro de alunos (atrelado aos pais, quando têm conta no app),
// chamada de presença e nota (0–10) por data de aula. Só ADMIN/PASTOR gerenciam.
const textoOpcional = (max: number) =>
  z.string().trim().max(max).optional().transform((v) => (v ? v.trim() : null));

export const alunoSchema = z.object({
  nome: z.string().trim().min(2, "Informe o nome do aluno").max(120).transform(normalizarNome),
  serieEtario: textoOpcional(60),
  nomePai: z.string().trim().max(120).optional().transform((v) => normalizarNome(v ?? "") || null),
  nomeMae: z.string().trim().max(120).optional().transform((v) => normalizarNome(v ?? "") || null),
  // Conta do pai/mãe no app (opcional): se a família não tem conta, fica null.
  usuarioId: z.string().trim().max(40).optional().transform((v) => v || null),
});

export const aulaSchema = z.object({
  alunoId: z.string().min(1, "Informe o aluno"),
  dataAula: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a data da aula (AAAA-MM-DD)"),
  presente: z.boolean(),
  nota: z
    .union([z.literal(""), z.coerce.number().min(0, "Nota mínima 0").max(10, "Nota máxima 10")])
    .optional()
    .transform((v) => (v === "" || v === undefined ? null : v)),
});

const dataIso = (iso: string) => new Date(`${iso}T12:00:00Z`); // meio-dia UTC: a data não desloca em nenhum fuso

async function assertContaPai(ctx: Contexto, usuarioId: string | null) {
  if (!usuarioId) return;
  const conta = await prisma.usuario.findFirst({
    where: { id: usuarioId, igrejaId: ctx.igrejaId }, select: { id: true },
  });
  if (!conta) throw new HttpError(400, "Conta de pai/mãe inválida.");
}

export async function listarAlunos(ctx: Contexto, serie?: string) {
  exigir(podeAcesso(ctx, "escola-biblica"), "Você não tem permissão para a Escola Bíblica.");
  const [alunos, contas, series] = await Promise.all([
    prisma.alunoEB.findMany({
      where: { igrejaId: ctx.igrejaId, ...(serie ? { serieEtario: serie } : {}) },
      orderBy: { nome: "asc" },
      select: {
        id: true, nome: true, serieEtario: true, nomePai: true, nomeMae: true,
        usuario: { select: { id: true, nome: true } },
        aulas: { select: { dataAula: true, presente: true, nota: true } },
      },
    }),
    prisma.usuario.findMany({
      where: { igrejaId: ctx.igrejaId, ativo: true, preCadastro: false },
      orderBy: { nome: "asc" }, select: { id: true, nome: true },
    }),
    prisma.alunoEB.findMany({
      where: { igrejaId: ctx.igrejaId, serieEtario: { not: null } },
      distinct: ["serieEtario"], orderBy: { serieEtario: "asc" },
      select: { serieEtario: true },
    }),
  ]);
  return {
    alunos: alunos.map((a) => ({
      ...a,
      nome: normalizarNome(a.nome),
      totalAulas: a.aulas.length,
      presentes: a.aulas.filter((x) => x.presente).length,
      media: (() => {
        const comNota = a.aulas.filter((x) => x.nota !== null);
        return comNota.length
          ? Math.round((comNota.reduce((s, x) => s + (x.nota ?? 0), 0) / comNota.length) * 10) / 10
          : null;
      })(),
    })),
    contas,
    series: series.map((s) => s.serieEtario).filter((s): s is string => !!s),
  };
}

export async function salvarAluno(ctx: Contexto, dados: unknown, id?: string) {
  exigir(podeAcesso(ctx, "escola-biblica"), "Você não tem permissão para a Escola Bíblica.");
  const d = alunoSchema.parse(dados);
  await assertContaPai(ctx, d.usuarioId);
  const aluno = id
    ? await (async () => {
        const atual = await prisma.alunoEB.findFirst({ where: { id, igrejaId: ctx.igrejaId } });
        if (!atual) throw new HttpError(404, "Aluno não encontrado.");
        return prisma.alunoEB.update({ where: { id }, data: d });
      })()
    : await prisma.alunoEB.create({ data: { igrejaId: ctx.igrejaId, ...d } });
  await registrarAuditoria({
    usuarioId: ctx.id, entidade: "aluno_eb", entidadeId: aluno.id,
    acao: id ? "editar" : "criar", detalhes: { nome: d.nome },
  });
  return { ...aluno, nome: normalizarNome(aluno.nome) };
}

export async function excluirAluno(ctx: Contexto, id: string) {
  exigir(podeAcesso(ctx, "escola-biblica"), "Você não tem permissão para a Escola Bíblica.");
  const aluno = await prisma.alunoEB.findFirst({ where: { id, igrejaId: ctx.igrejaId } });
  if (!aluno) throw new HttpError(404, "Aluno não encontrado.");
  await prisma.alunoEB.delete({ where: { id } }); // aulas em cascade
  await registrarAuditoria({
    usuarioId: ctx.id, entidade: "aluno_eb", entidadeId: id, acao: "excluir",
    detalhes: { nome: aluno.nome },
  });
  return { ok: true };
}

// Presença + nota do aluno na data informada (mesma data = atualiza o lançamento).
export async function registrarAula(ctx: Contexto, dados: unknown) {
  exigir(podeAcesso(ctx, "escola-biblica"), "Você não tem permissão para a Escola Bíblica.");
  const d = aulaSchema.parse(dados);
  const aluno = await prisma.alunoEB.findFirst({
    where: { id: d.alunoId, igrejaId: ctx.igrejaId }, select: { id: true },
  });
  if (!aluno) throw new HttpError(404, "Aluno não encontrado.");
  const dataAula = dataIso(d.dataAula);
  const aula = await prisma.aulaEB.upsert({
    where: { alunoId_dataAula: { alunoId: d.alunoId, dataAula } },
    create: { alunoId: d.alunoId, dataAula, presente: d.presente, nota: d.nota },
    update: { presente: d.presente, nota: d.nota },
  });
  return aula;
}

// Histórico de um aluno: aulas em ordem decrescente + resumo (presenças e média).
export async function presencaAluno(ctx: Contexto, alunoId: string) {
  exigir(podeAcesso(ctx, "escola-biblica"), "Você não tem permissão para a Escola Bíblica.");
  const aluno = await prisma.alunoEB.findFirst({
    where: { id: alunoId, igrejaId: ctx.igrejaId },
    select: {
      id: true, nome: true, serieEtario: true, nomePai: true, nomeMae: true,
      usuario: { select: { id: true, nome: true } },
    },
  });
  if (!aluno) throw new HttpError(404, "Aluno não encontrado.");
  const aulas = await prisma.aulaEB.findMany({
    where: { alunoId }, orderBy: { dataAula: "desc" },
    select: { id: true, dataAula: true, presente: true, nota: true },
  });
  return {
    aluno: { ...aluno, nome: normalizarNome(aluno.nome) },
    aulas,
    resumo: {
      total: aulas.length,
      presentes: aulas.filter((a) => a.presente).length,
      media: (() => {
        const comNota = aulas.filter((a) => a.nota !== null);
        return comNota.length
          ? Math.round((comNota.reduce((s, a) => s + (a.nota ?? 0), 0) / comNota.length) * 10) / 10
          : null;
      })(),
    },
  };
}
