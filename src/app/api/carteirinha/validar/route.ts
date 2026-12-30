import { jwtVerify } from "jose";
import { rota } from "@/server/http";
import { prisma } from "@/lib/prisma";

// Confere o token de uma carteirinha digital (QR) e devolve a quem ela pertence.
// Pode ser aberto por qualquer pessoa que escaneie o QR (o token é assinado).
export const GET = rota(async (req: Request) => {
  const token = new URL(req.url).searchParams.get("token")?.trim();
  if (!token) return Response.json({ valido: false, erro: "Token ausente." }, { status: 400 });
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(process.env.JWT_ACCESS_SECRET ?? "voluntia"));
    const usuario = await prisma.usuario.findFirst({
      where: { id: String(payload.sub), igrejaId: String(payload.igrejaId) },
      select: { nome: true, papelGlobal: true, ativo: true, tipoMembro: { select: { chave: true, nome: true } }, igreja: { select: { nome: true } } },
    });
    if (!usuario) return Response.json({ valido: false, erro: "Carteirinha não pertence a esta igreja." });
    return Response.json({
      valido: true,
      nome: usuario.nome,
      papel: usuario.tipoMembro?.chave ?? usuario.papelGlobal,
      tipoNome: usuario.tipoMembro?.nome ?? null,
      igreja: usuario.igreja.nome,
      ativo: usuario.ativo,
    });
  } catch {
    return Response.json({ valido: false, erro: "Token inválido ou expirado." }, { status: 400 });
  }
});
