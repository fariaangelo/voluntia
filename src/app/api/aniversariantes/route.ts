import { rota } from "@/server/http";
import { prisma } from "@/lib/prisma";
import { exigirUsuario } from "@/server/auth/session";
import { exigir, podeAcesso } from "@/server/auth/permissoes";

// Aniversariantes do mês atual: membros ativos com data de nascimento cadastrada.
// Só a relação (nome + dia) — sem WhatsApp, sem automação.
export const GET = rota(async () => {
  const ctx = await exigirUsuario();
  exigir(podeAcesso(ctx, "aniversariantes"), "Você não tem permissão para ver os aniversariantes.");
  const usuarios = await prisma.usuario.findMany({
    where: { igrejaId: ctx.igrejaId, ativo: true, preCadastro: false, dataNascimento: { not: null } },
    select: { nome: true, dataNascimento: true },
  });
  const hoje = new Date();
  const mes = hoje.getUTCMonth();
  const ano = hoje.getUTCFullYear();
  const aniversariantes = usuarios
    .filter((u) => u.dataNascimento?.getUTCMonth() === mes)
    .map((u) => {
      const n = u.dataNascimento!;
      let idade = ano - n.getUTCFullYear();
      if (mes < n.getUTCMonth() || (mes === n.getUTCMonth() && hoje.getUTCDate() < n.getUTCDate())) idade--;
      return { nome: u.nome, dia: n.getUTCDate(), idade };
    })
    .sort((a, b) => a.dia - b.dia || a.nome.localeCompare(b.nome, "pt-BR"));
  return Response.json({ aniversariantes });
});
