import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { HttpError } from "@/server/http";
import { registrarAuditoria } from "@/server/audit";
import {
  exigir, ehAdmin, RECURSOS, valorPadrao, type Contexto,
} from "@/server/auth/permissoes";

type PapelLegado = "ADMIN" | "PASTOR" | "LIDER_LOUVOR" | "MEMBRO";

export const TIPOS_PADRAO = [
  { chave: "ADMIN", nome: "Administrador", protegido: true, acessoTotal: true, padrao: false, ordem: 0 },
  { chave: "PASTOR", nome: "Pastor", protegido: false, acessoTotal: false, padrao: false, ordem: 1 },
  { chave: "LIDER_LOUVOR", nome: "Líder de louvor", protegido: false, acessoTotal: false, padrao: false, ordem: 2 },
  { chave: "MEMBRO", nome: "Membro", protegido: false, acessoTotal: false, padrao: true, ordem: 3 },
] as const;

const CHAVES_EMBUTIDAS = new Set(["ADMIN", "PASTOR", "LIDER_LOUVOR", "MEMBRO"]);
const chave = (v: string) => (CHAVES_EMBUTIDAS.has(v) ? v : "MEMBRO");

/** O tipo ADMIN/PASTOR/LIDER_LOUVOR/MEMBRO legado sempre mapeia para uma chave embutida. */
export function chaveLegada(chaveTipo: string): PapelLegado {
  return chave(chaveTipo) as PapelLegado;
}

/** Instalações antigas podem chegar sem tipos (ex.: banco restaurado): cria os 4 padrão. */
export async function garantirTiposPadrao(igrejaId: string): Promise<void> {
  const total = await prisma.tipoMembro.count({ where: { igrejaId } });
  if (total > 0) return;
  await prisma.tipoMembro.createMany({
    data: TIPOS_PADRAO.map((t) => ({
      igrejaId, nome: t.nome, chave: t.chave, protegido: t.protegido,
      acessoTotal: t.acessoTotal, padrao: t.padrao, ordem: t.ordem,
    })),
    skipDuplicates: true,
  });
}

export async function listarTiposMembro(igrejaId: string) {
  await garantirTiposPadrao(igrejaId);
  const tipos = await prisma.tipoMembro.findMany({
    where: { igrejaId },
    orderBy: [{ ordem: "asc" }, { nome: "asc" }],
    include: { _count: { select: { usuarios: true } } },
  });
  return tipos.map(({ _count, ...t }) => ({ ...t, usuarios: _count.usuarios }));
}

export async function obterTipoPadrao(igrejaId: string) {
  await garantirTiposPadrao(igrejaId);
  return (await prisma.tipoMembro.findFirst({
    where: { igrejaId, padrao: true, acessoTotal: false },
    orderBy: { ordem: "asc" },
  })) ?? (await prisma.tipoMembro.findFirst({
    where: { igrejaId, chave: "MEMBRO" },
  })) ?? (await prisma.tipoMembro.findFirst({
    where: { igrejaId, acessoTotal: false },
    orderBy: [{ ordem: "asc" }, { criadoEm: "asc" }],
  })) ?? (() => { throw new HttpError(400, "Nenhum tipo de membro padrão configurado."); })();
}

/** Resolve o tipo informado no formulário (id do tipo ou chave legada); sem info usa o padrão. */
export async function resolverTipoMembro(
  igrejaId: string,
  dados: { tipoMembroId?: string | null; papelGlobal?: string | null },
) {
  if (dados.tipoMembroId) {
    const tipo = await prisma.tipoMembro.findFirst({ where: { id: dados.tipoMembroId, igrejaId } });
    if (!tipo) throw new HttpError(400, "Tipo de membro inválido.");
    return tipo;
  }
  if (dados.papelGlobal) {
    const tipo = await prisma.tipoMembro.findFirst({ where: { igrejaId, chave: dados.papelGlobal } });
    if (tipo) return tipo;
    throw new HttpError(400, "Tipo de membro inválido.");
  }
  return obterTipoPadrao(igrejaId);
}

/** Tolerante para sessões antigas com tipoMembroId nulo: cai para chave legada ou padrão. */
export async function tipoEfetivoDoUsuario(
  igrejaId: string,
  tipoMembroId: string | null | undefined,
  papelGlobal: string,
) {
  if (tipoMembroId) {
    const tipo = await prisma.tipoMembro.findFirst({ where: { id: tipoMembroId, igrejaId } });
    if (tipo) return tipo;
  }
  const legado = await prisma.tipoMembro.findFirst({ where: { igrejaId, chave: chave(papelGlobal) } });
  if (legado) return legado;
  return obterTipoPadrao(igrejaId);
}

export async function salvarTipoMembro(
  ctx: Contexto,
  dados: { id?: string; nome: string; copiarDe?: string | null },
) {
  exigir(ehAdmin(ctx), "Só o administrador altera os tipos de membro.");
  const nome = dados.nome.trim();
  if (nome.length < 2) throw new HttpError(400, "Informe o nome do tipo de membro (mínimo 2 letras).");
  if (nome.length > 60) throw new HttpError(400, "Nome do tipo de membro muito longo (máx. 60 letras).");

  const repetido = await prisma.tipoMembro.findFirst({
    where: {
      igrejaId: ctx.igrejaId,
      nome: { equals: nome, mode: "insensitive" },
      ...(dados.id ? { NOT: { id: dados.id } } : {}),
    },
    select: { id: true },
  });
  if (repetido) throw new HttpError(400, `Já existe um tipo de membro chamado "${nome}".`);

  if (dados.id) {
    const tipo = await prisma.tipoMembro.findFirst({ where: { id: dados.id, igrejaId: ctx.igrejaId } });
    if (!tipo) throw new HttpError(404, "Tipo de membro não encontrado.");
    if (tipo.protegido) throw new HttpError(400, "O tipo Administrador é fixo e não pode ser renomeado.");
    const atualizado = await prisma.tipoMembro.update({ where: { id: tipo.id }, data: { nome } });
    await registrarAuditoria({
      usuarioId: ctx.id, entidade: "tipo_membro", entidadeId: tipo.id, acao: "renomear",
      detalhes: { de: tipo.nome, para: nome },
    });
    return { ...atualizado, usuarios: 0 };
  }

  const novaChave = `custom_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const origem = dados.copiarDe
    ? await prisma.tipoMembro.findFirst({ where: { igrejaId: ctx.igrejaId, chave: dados.copiarDe } })
    : null;
  const linhasOrigem = origem
    ? await prisma.permissao.findMany({ where: { igrejaId: ctx.igrejaId, papel: origem.chave } })
    : [];
  const gravadas = new Map(linhasOrigem.map((l) => [l.recurso as string, l.liberado]));
  const copiar: { igrejaId: string; recurso: string; papel: string; liberado: boolean }[] = [];
  if (origem) {
    for (const recurso of RECURSOS) {
      const efetivoOrigem = origem.acessoTotal ? true : (gravadas.get(recurso) ?? valorPadrao(recurso, origem.chave));
      // Grava só o que difere do padrão de um tipo novo (chave própria).
      const padraoNovo = valorPadrao(recurso, novaChave);
      if (efetivoOrigem !== padraoNovo)
        copiar.push({ igrejaId: ctx.igrejaId, recurso, papel: novaChave, liberado: efetivoOrigem });
    }
  }

  const criado = await prisma.$transaction(async (tx) => {
    const t = await tx.tipoMembro.create({
      data: {
        igrejaId: ctx.igrejaId, nome, chave: novaChave, protegido: false,
        acessoTotal: false, padrao: false, ordem: 10,
      },
    });
    if (copiar.length) await tx.permissao.createMany({ data: copiar });
    return t;
  });
  await registrarAuditoria({
    usuarioId: ctx.id, entidade: "tipo_membro", entidadeId: criado.id, acao: "criar",
    detalhes: { nome, chave: novaChave, copiarDe: origem?.chave ?? null },
  });
  return { ...criado, usuarios: 0 };
}

export async function definirTipoPadrao(ctx: Contexto, id: string) {
  exigir(ehAdmin(ctx), "Só o administrador altera os tipos de membro.");
  const tipo = await prisma.tipoMembro.findFirst({ where: { id, igrejaId: ctx.igrejaId } });
  if (!tipo) throw new HttpError(404, "Tipo de membro não encontrado.");
  if (tipo.protegido || tipo.acessoTotal)
    throw new HttpError(400, "O tipo Administrador não pode ser o tipo padrão de novos membros.");
  await prisma.$transaction([
    prisma.tipoMembro.updateMany({ where: { igrejaId: ctx.igrejaId }, data: { padrao: false } }),
    prisma.tipoMembro.update({ where: { id: tipo.id }, data: { padrao: true } }),
  ]);
  await registrarAuditoria({
    usuarioId: ctx.id, entidade: "tipo_membro", entidadeId: tipo.id, acao: "definir_padrao",
    detalhes: { nome: tipo.nome },
  });
  return { id: tipo.id };
}

export async function excluirTipoMembro(ctx: Contexto, id: string) {
  exigir(ehAdmin(ctx), "Só o administrador altera os tipos de membro.");
  const tipo = await prisma.tipoMembro.findFirst({ where: { id, igrejaId: ctx.igrejaId } });
  if (!tipo) throw new HttpError(404, "Tipo de membro não encontrado.");
  if (tipo.protegido) throw new HttpError(400, "O tipo Administrador é fixo e não pode ser excluído.");
  if (tipo.padrao)
    throw new HttpError(400, `Não é possível excluir "${tipo.nome}": ele é o tipo padrão de novos membros. Defina outro tipo como padrão antes.`);
  const emUso = await prisma.usuario.count({ where: { igrejaId: ctx.igrejaId, tipoMembroId: tipo.id } });
  if (emUso > 0)
    throw new HttpError(400, `Não é possível excluir "${tipo.nome}": ${emUso} membro(s) usam este tipo. Troque o tipo desses membros antes.`);
  await prisma.$transaction([
    prisma.permissao.deleteMany({ where: { igrejaId: ctx.igrejaId, papel: tipo.chave } }),
    prisma.tipoMembro.delete({ where: { id: tipo.id } }),
  ]);
  await registrarAuditoria({
    usuarioId: ctx.id, entidade: "tipo_membro", entidadeId: tipo.id, acao: "excluir",
    detalhes: { nome: tipo.nome, chave: tipo.chave },
  });
  return { id: tipo.id };
}
