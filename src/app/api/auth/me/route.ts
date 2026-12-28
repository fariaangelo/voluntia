import { rota } from "@/server/http";
import { exigirUsuario } from "@/server/auth/session";
import { RECURSOS, podeAcesso, bloqueadoPelaMatriz } from "@/server/auth/permissoes";

export const GET = rota(async () => {
  const ctx = await exigirUsuario({ permitirTrocaSenha: true });
  // acessos: o que ESTE usuário pode abrir, já com a matriz aplicada.
  // A matriz em si (Map) fica de fora do JSON — só o ADMIN vê a tela dela.
  const acessos = RECURSOS.filter((r) => podeAcesso(ctx, r));
  // bloqueados: o admin desligou este recurso para o meu papel (não é a regra padrão).
  const bloqueados = RECURSOS.filter((r) => bloqueadoPelaMatriz(ctx, r));
  const { permissoes: _matriz, ...usuario } = ctx;
  return Response.json({ usuario: { ...usuario, acessos, bloqueados } });
});
