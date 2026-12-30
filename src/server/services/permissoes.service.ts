import { prisma } from "@/lib/prisma";
import {
  exigir, ehAdmin, RECURSOS, valorPadrao,
  type Contexto, type Recurso, type PapelGlobal,
} from "@/server/auth/permissoes";
import { registrarAuditoria } from "@/server/audit";
import { garantirTiposPadrao } from "@/server/services/tipos-membro.service";

export type CelulaMatriz = { recurso: Recurso; papel: PapelGlobal; liberado: boolean };

const chave = (r: string, p: string) => `${r}|${p}`;

// Matriz completa para a tela: recurso × tipo de membro, com o valor EFETIVO —
// a linha da igreja quando existe, senão o padrão do código.
export async function carregarMatriz(ctx: Contexto): Promise<CelulaMatriz[]> {
  exigir(ehAdmin(ctx), "Só o administrador altera permissões.");
  await garantirTiposPadrao(ctx.igrejaId);
  const [linhas, tipos] = await Promise.all([
    prisma.permissao.findMany({
      where: { igrejaId: ctx.igrejaId },
      select: { recurso: true, papel: true, liberado: true },
    }),
    prisma.tipoMembro.findMany({
      where: { igrejaId: ctx.igrejaId },
      orderBy: [{ ordem: "asc" }, { nome: "asc" }],
      select: { chave: true, acessoTotal: true },
    }),
  ]);
  const gravadas = new Map(linhas.map((l) => [chave(l.recurso, l.papel), l.liberado]));
  const matriz: CelulaMatriz[] = [];
  for (const recurso of RECURSOS)
    for (const tipo of tipos)
      matriz.push({
        recurso,
        papel: tipo.chave,
        liberado: tipo.acessoTotal ? true : (gravadas.get(chave(recurso, tipo.chave)) ?? valorPadrao(recurso, tipo.chave)),
      });
  return matriz;
}

// Grava a matriz inteira. Só são persistidas as células que DIFFEREM do padrão:
// o que o admin não mexeu continua acompanhando a regra padrão do código.
// O tipo ADMIN é fixo: a coluna dele é sempre marcada e nunca é gravada como bloqueada.
export async function salvarMatriz(ctx: Contexto, celulas: CelulaMatriz[]): Promise<number> {
  exigir(ehAdmin(ctx), "Só o administrador altera permissões.");
  const tipos = await prisma.tipoMembro.findMany({
    where: { igrejaId: ctx.igrejaId },
    select: { chave: true, acessoTotal: true, protegido: true },
  });
  const porChave = new Map(tipos.map((t) => [t.chave, t]));
  const vistas = new Set<string>();
  const diferencas: { igrejaId: string; recurso: Recurso; papel: PapelGlobal; liberado: boolean }[] = [];
  for (const c of celulas) {
    if (!RECURSOS.includes(c.recurso)) continue;
    const tipo = porChave.get(c.papel);
    if (!tipo) continue; // tipo excluído entre a abertura da tela e o salvamento
    if (tipo.acessoTotal || tipo.protegido) continue; // trava: o admin nunca se bloqueia
    const k = chave(c.recurso, c.papel);
    if (vistas.has(k)) continue;
    vistas.add(k);
    if (c.liberado !== valorPadrao(c.recurso, c.papel))
      diferencas.push({ igrejaId: ctx.igrejaId, recurso: c.recurso, papel: c.papel, liberado: c.liberado });
  }
  await prisma.$transaction([
    prisma.permissao.deleteMany({ where: { igrejaId: ctx.igrejaId } }),
    ...(diferencas.length ? [prisma.permissao.createMany({ data: diferencas })] : []),
  ]);
  await registrarAuditoria({
    usuarioId: ctx.id, entidade: "permissao", entidadeId: ctx.igrejaId,
    acao: "salvar", detalhes: { celulas: diferencas.length, matriz: celulas.length },
  });
  return diferencas.length;
}
