import { prisma } from "@/lib/prisma";
import {
  exigir, ehAdmin, RECURSOS, PAPEIS_MATRIZ, valorPadrao,
  type Contexto, type Recurso, type PapelGlobal,
} from "@/server/auth/permissoes";
import { registrarAuditoria } from "@/server/audit";

export type CelulaMatriz = { recurso: Recurso; papel: PapelGlobal; liberado: boolean };

const chave = (r: string, p: string) => `${r}|${p}`;

// Matriz completa para a tela: recurso × papel, com o valor EFETIVO —
// a linha da igreja quando existe, senão o padrão do código.
export async function carregarMatriz(ctx: Contexto): Promise<CelulaMatriz[]> {
  exigir(ehAdmin(ctx), "Só o administrador altera permissões.");
  const linhas = await prisma.permissao.findMany({
    where: { igrejaId: ctx.igrejaId },
    select: { recurso: true, papel: true, liberado: true },
  });
  const gravadas = new Map(linhas.map((l) => [chave(l.recurso, l.papel), l.liberado]));
  const matriz: CelulaMatriz[] = [];
  for (const recurso of RECURSOS)
    for (const papel of PAPEIS_MATRIZ)
      matriz.push({ recurso, papel, liberado: gravadas.get(chave(recurso, papel)) ?? valorPadrao(recurso, papel) });
  return matriz;
}

// Grava a matriz inteira. Só são persistidas as células que DIFFEREM do padrão:
// o que o admin não mexeu continua acompanhando a regra padrão do código.
// O ADMIN é fixo: a coluna dele é sempre marcada e nunca é gravada como bloqueada.
export async function salvarMatriz(ctx: Contexto, celulas: CelulaMatriz[]): Promise<number> {
  exigir(ehAdmin(ctx), "Só o administrador altera permissões.");
  const vistas = new Set<string>();
  const diferencas: { igrejaId: string; recurso: Recurso; papel: PapelGlobal; liberado: boolean }[] = [];
  for (const c of celulas) {
    if (!RECURSOS.includes(c.recurso) || !PAPEIS_MATRIZ.includes(c.papel)) continue;
    if (c.papel === "ADMIN") continue; // trava: o admin nunca se bloqueia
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
