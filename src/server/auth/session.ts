import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { env } from "@/lib/env";
import { HttpError } from "@/server/http";
import { verificarAcesso } from "./tokens";
import { RECURSOS, type Contexto, type Permissoes, type Recurso, type PapelGlobal } from "./permissoes";
import { tipoEfetivoDoUsuario } from "@/server/services/tipos-membro.service";

const ACCESS = "la_access";
const REFRESH = "la_refresh";

// Secure só quando o acesso é HTTPS de verdade: com cookie Secure, o navegador
// simplesmente não guarda/envia a sessão em http://192.168.x.x (rede interna),
// e o login no celular "some" (o PC em localhost funcionava por exceção do navegador).
export async function gravarSessao(access: string, refresh: string, req?: Request): Promise<void> {
  const c = await cookies();
  const viaHttps = req?.headers.get("x-forwarded-proto") === "https" || req?.headers.get("x-forwarded-protocol") === "https";
  const secure = viaHttps || env().APP_URL.startsWith("https://");
  const base = { httpOnly: true, secure, sameSite: "lax" as const };
  c.set(ACCESS, access, { ...base, path: "/", maxAge: env().ACCESS_TOKEN_TTL_MIN * 60 });
  // O refresh só viaja para as rotas de autenticação (respeitando o subcaminho do deploy).
  const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
  c.set(REFRESH, refresh, { ...base, path: `${basePath}/api/auth`, maxAge: env().REFRESH_TOKEN_TTL_DAYS * 86400 });
}

export async function limparSessao(): Promise<void> {
  const c = await cookies();
  c.set(ACCESS, "", { path: "/", maxAge: 0 });
  c.set(REFRESH, "", { path: "/api/auth", maxAge: 0 });
}

export async function lerRefresh(): Promise<string | undefined> {
  return (await cookies()).get(REFRESH)?.value;
}

export async function carregarContexto(usuarioId: string): Promise<Contexto> {
  const u = await prisma.usuario.findUnique({
    where: { id: usuarioId },
    include: { gruposMembro: true, areasMembro: true, tipoMembro: true },
  });
  if (!u || !u.ativo) throw new HttpError(401, "Não autenticado.");
  const tipo = u.tipoMembro ?? await tipoEfetivoDoUsuario(u.igrejaId, u.tipoMembroId, u.papelGlobal);
  // Matriz de permissões da igreja: uma query por requisição, guardada no contexto.
  // O ADMIN ignora a matriz (podeAcesso sempre devolve true), então nem busca.
  const permissoes: Permissoes = new Map();
  if (!tipo.acessoTotal) {
    const linhas = await prisma.permissao.findMany({
      where: { igrejaId: u.igrejaId },
      select: { recurso: true, papel: true, liberado: true },
    });
    for (const l of linhas) {
      if (!RECURSOS.includes(l.recurso as Recurso)) continue;
      let porPapel = permissoes.get(l.recurso as Recurso);
      if (!porPapel) {
        porPapel = new Map();
        permissoes.set(l.recurso as Recurso, porPapel);
      }
      porPapel.set(l.papel as PapelGlobal, l.liberado);
    }
  }
  return {
    id: u.id,
    igrejaId: u.igrejaId,
    nome: u.nome,
    email: u.email,
    apelido: u.apelido,
    telefone: u.telefone,
    papelGlobal: tipo.chave,
    tipoMembroId: tipo.id,
    tipoNome: tipo.nome,
    acessoTotal: tipo.acessoTotal,
    dataNascimento: u.dataNascimento ? u.dataNascimento.toISOString() : null,
    endereco: u.endereco,
    numero: u.numero,
    bairro: u.bairro,
    cidade: u.cidade,
    deveTrocarSenha: u.deveTrocarSenha,
    totpAtivo: u.totpAtivo,
    emailVerificado: u.emailVerificado,
    grupos: Object.fromEntries(u.gruposMembro.map((g) => [g.grupoId, g.papel])),
    areas: Object.fromEntries(u.areasMembro.map((a) => [a.areaId, a.papel])),
    permissoes,
  };
}

// Toda rota protegida começa com isto: valida o token e carrega papéis atuais do banco.
// Com senha temporária (deveTrocarSenha), só /api/auth/me e /api/auth/trocar-senha passam
// (via { permitirTrocaSenha: true }); o resto responde 403 com codigo para o app redirecionar.
export async function exigirUsuario(opts?: { permitirTrocaSenha?: boolean }): Promise<Contexto> {
  const token = (await cookies()).get(ACCESS)?.value;
  if (!token) throw new HttpError(401, "Não autenticado.");
  const payload = await verificarAcesso(token);
  if (!payload) throw new HttpError(401, "Sessão expirada.");
  const ctx = await carregarContexto(payload.sub);
  if (ctx.deveTrocarSenha && !opts?.permitirTrocaSenha)
    throw new HttpError(403, "Você precisa trocar sua senha temporária antes de continuar.", "TROCA_SENHA_OBRIGATORIA");
  return ctx;
}
