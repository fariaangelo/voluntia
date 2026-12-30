import QRCode from "qrcode";
import { SignJWT } from "jose";
import { rota } from "@/server/http";
import { prisma } from "@/lib/prisma";
import { exigirUsuario } from "@/server/auth/session";
import { HttpError } from "@/server/http";
import { podeAcesso } from "@/server/auth/permissoes";

type P = { params: Promise<{ id: string }> };

const segredo = () => new TextEncoder().encode(process.env.JWT_ACCESS_SECRET ?? "voluntia");

// Carteirinha digital: dados do membro + QR com token assinado (1 ano).
// Próprio membro ou ADMIN podem emitir.
export const GET = rota(async (_req: Request, { params }: P) => {
  const ctx = await exigirUsuario();
  const id = (await params).id;
  if (id !== ctx.id && !podeAcesso(ctx, "carteirinha")) throw new HttpError(403, "Você não tem permissão para emitir a carteirinha de outro membro.");
  const usuario = await prisma.usuario.findFirst({
    where: { id, igrejaId: ctx.igrejaId },
    select: {
      id: true, nome: true, papelGlobal: true, ativo: true, foto: true,
      tipoMembro: { select: { chave: true, nome: true } },
      igreja: { select: { nome: true, logo: true, endereco: true } },
      funcoes: { select: { funcao: { select: { nome: true } } } },
    },
  });
  if (!usuario) throw new HttpError(404, "Membro não encontrado.");
  const token = await new SignJWT({ igrejaId: ctx.igrejaId })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(usuario.id)
    .setIssuedAt()
    .setExpirationTime("365d")
    .sign(segredo());
  const proto = _req.headers.get("x-forwarded-proto") ?? "https";
  const host = _req.headers.get("x-forwarded-host") ?? _req.headers.get("host") ?? "localhost:3000";
  const base = (process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/$/, "");
  let origem = (process.env.APP_URL || `${proto}://${host}${base}`).replace(/\/$/, "");
  // Em deploy em subcaminho (ex.: /escala), APP_URL pode vir sem o prefixo:
  // garante o base path para o QR não apontar para uma rota 404 na raiz.
  if (base && !origem.endsWith(base)) origem = `${origem}${base}`;
  const urlValidacao = `${origem}/carteirinha/validar?token=${encodeURIComponent(token)}`;
  const qr = await QRCode.toDataURL(urlValidacao, {
    width: 512, margin: 4, errorCorrectionLevel: "L",
  });
  return Response.json({
    carteirinha: {
      nome: usuario.nome,
      papel: usuario.tipoMembro?.chave ?? usuario.papelGlobal,
      tipoNome: usuario.tipoMembro?.nome ?? null,
      ativo: usuario.ativo,
      foto: usuario.foto ?? null,
      funcoes: usuario.funcoes.map((f) => f.funcao.nome),
      igreja: usuario.igreja.nome,
      igrejaEndereco: usuario.igreja.endereco ?? null,
      temLogo: !!usuario.igreja.logo,
      qr,
      token,
      validade: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(),
    },
  });
});
