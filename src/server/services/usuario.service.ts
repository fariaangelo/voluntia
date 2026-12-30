import { randomUUID } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { HttpError } from "@/server/http";
import { registrarAuditoria } from "@/server/audit";
import { exigir, podeGerirMembros, ehAdmin, type Contexto } from "@/server/auth/permissoes";
import { chaveLegada, obterTipoPadrao, resolverTipoMembro } from "@/server/services/tipos-membro.service";
import { gerarSenhaTemporaria, hashSenha, rejeitarSeVazada, validarSenha, verificarSenha } from "@/server/auth/password";
import { exigirEmailReal } from "@/server/auth/email";
import { emailDeTeste, MENSAGEM_EMAIL_REAL } from "@/lib/email";
import { enviarConfirmacao } from "@/server/services/confirmacao-email.service";

const nome = z.string().trim().min(2, "Informe o nome").max(120);
const email = z.string().trim().toLowerCase().email("Informe um e-mail válido").max(200);
// Contas novas exigem e-mail real (é por ele que a pessoa recupera a senha).
const emailConta = email.refine((e) => !emailDeTeste(e), { message: MENSAGEM_EMAIL_REAL });
const telefone = z.string().trim().max(30).optional();
// Data de nascimento (aniversariantes) e endereço do membro — nullable nas instalações existentes.
const dataNasc = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data de nascimento inválida (AAAA-MM-DD)");
const paraData = (iso: string) => new Date(`${iso}T12:00:00Z`); // meio-dia UTC: a data não desloca em nenhum fuso
const endereco = z.string().trim().max(300);
const numero = z.string().trim().max(20);
const bairro = z.string().trim().max(120);
const cidade = z.string().trim().max(120);
const apelidoInput = z.string().trim().max(40).nullable().optional();
// Compatibilidade: aceita tipoMembroId (novo) ou papelGlobal (chave legada).
const papelLegado = z.enum(["ADMIN", "PASTOR", "LIDER_LOUVOR", "MEMBRO"]).optional();

export const criarUsuarioSchema = z.object({
  nome, email: emailConta, telefone, apelido: apelidoInput,
  tipoMembroId: z.string().trim().min(1).optional(), papelGlobal: papelLegado,
  senha: z.string().min(1).max(128),
  dataNascimento: dataNasc.optional(),
  endereco: endereco.optional(),
  numero: numero.optional(),
  bairro: bairro.optional(),
  cidade: cidade.optional(),
});
// Pré-cadastro: só nome, tipo, funções e grupos — sem e-mail real nem senha ainda.
// A pessoa pode ser escalada desde já; ao se cadastrar, assume este mesmo registro.
export const preCadastroSchema = z.object({
  nome, tipoMembroId: z.string().trim().min(1).optional(), papelGlobal: papelLegado,
  funcaoIds: z.array(z.string()).max(200).optional(),
  grupoIds: z.array(z.string()).max(100).optional(),
});
export const atualizarUsuarioSchema = z.object({
  nome: nome.optional(),
  email: email.optional(),
  apelido: apelidoInput,
  telefone: z.string().trim().max(30).nullable().optional(),
  tipoMembroId: z.string().trim().min(1).optional(), papelGlobal: papelLegado,
  ativo: z.boolean().optional(),
  dataNascimento: dataNasc.nullable().optional(),
  endereco: endereco.nullable().optional(),
  numero: numero.nullable().optional(),
  bairro: bairro.nullable().optional(),
  cidade: cidade.nullable().optional(),
  // Multifunções/grupos: quando presentes, substituem os vínculos atuais do membro.
  funcaoIds: z.array(z.string()).max(200).optional(),
  grupoIds: z.array(z.string()).max(100).optional(),
});
// O próprio membro edita os próprios dados (sem papel/ativo/funções aqui).
export const meuPerfilSchema = z.object({
  nome: nome.optional(),
  email: email.optional(),
  apelido: apelidoInput,
  telefone: z.string().trim().max(30).nullable().optional(),
  dataNascimento: dataNasc.nullable().optional(),
  endereco: endereco.nullable().optional(),
  numero: numero.nullable().optional(),
  bairro: bairro.nullable().optional(),
  cidade: cidade.nullable().optional(),
  foto: z.string().max(700_000, "Foto muito grande (máx. 500 KB).").nullable().optional(),
});

// Telefone só com dígitos (login por telefone compara assim).
const normalizarTelefone = (t?: string | null) => (t ? t.replace(/\D/g, "") || null : null);

const tipoSelect = { id: true, nome: true, chave: true, protegido: true, acessoTotal: true, padrao: true } as const;
type TipoResumo = { id: string; nome: string; chave: string; protegido: boolean; acessoTotal: boolean; padrao: boolean };

function exporUsuario<T extends { papelGlobal: string; tipoMembro?: TipoResumo | null }>(u: T) {
  return {
    ...u,
    papelGlobal: u.tipoMembro?.chave ?? u.papelGlobal,
    tipoNome: u.tipoMembro?.nome ?? null,
  };
}
const ehTipoAdmin = (tipo: { acessoTotal?: boolean } | null | undefined, papelLegado?: string) =>
  !!tipo?.acessoTotal || papelLegado === "ADMIN";

async function contarAdminsAtivos(igrejaId: string, ignorarId?: string) {
  return prisma.usuario.count({
    where: {
      igrejaId,
      ativo: true,
      ...(ignorarId ? { NOT: { id: ignorarId } } : {}),
      OR: [
        { tipoMembro: { acessoTotal: true } },
        { tipoMembroId: null, papelGlobal: "ADMIN" },
      ],
    },
  });
}

/** Apelido de login: minúsculo, sem "@", 3–30 letras/números e . _ - */
export function normalizarApelido(v?: string | null): string | null {
  if (v === undefined || v === null) return null;
  const a = v.trim().replace(/^@/, "").toLowerCase();
  if (!a) return null;
  if (!/^[a-z0-9._-]{3,30}$/.test(a))
    throw new HttpError(400, "Apelido inválido: use de 3 a 30 letras, números, ponto, hífen ou underline — sem espaços nem acentos.");
  return a;
}

async function assertEmailLivre(emailNovo: string, excluirId?: string) {
  const existente = await prisma.usuario.findUnique({ where: { email: emailNovo }, select: { id: true } });
  if (existente && existente.id !== excluirId) throw new HttpError(409, "Já existe um usuário com este e-mail.");
}
async function assertApelidoLivre(igrejaId: string, apelido: string | null, excluirId?: string) {
  if (!apelido) return;
  const existente = await prisma.usuario.findFirst({
    where: { igrejaId, apelido, ...(excluirId ? { NOT: { id: excluirId } } : {}) }, select: { id: true },
  });
  if (existente) throw new HttpError(409, "Este apelido já está em uso.");
}
async function assertTelefoneLivre(igrejaId: string, tel: string | null, excluirId?: string) {
  if (!tel) return;
  const existente = await prisma.usuario.findFirst({
    where: { igrejaId, telefone: tel, ...(excluirId ? { NOT: { id: excluirId } } : {}) }, select: { id: true },
  });
  if (existente) throw new HttpError(409, "Este telefone já está cadastrado para outro membro.");
}

export async function listarUsuarios(ctx: Contexto) {
  exigir(podeGerirMembros(ctx));
  const usuarios = await prisma.usuario.findMany({
    where: { igrejaId: ctx.igrejaId },
    orderBy: [{ ativo: "desc" }, { nome: "asc" }],
    select: {
      id: true, nome: true, email: true, apelido: true, telefone: true, papelGlobal: true,
      tipoMembroId: true, tipoMembro: { select: tipoSelect },
      ativo: true, emailVerificado: true, preCadastro: true, deveTrocarSenha: true, ultimoLogin: true, criadoEm: true,
      dataNascimento: true, endereco: true, numero: true, bairro: true, cidade: true,
      funcoes: { select: { funcaoId: true } },
      gruposMembro: { select: { grupoId: true, papel: true } },
    },
  });
  return usuarios.map((u) => exporUsuario(u));
}

// Cadastro direto pelo administrador (a pessoa recebe a senha dele e troca quando quiser).
export async function criarUsuario(ctx: Contexto, dados: unknown) {
  exigir(podeGerirMembros(ctx));
  const d = criarUsuarioSchema.parse(dados);
  const tipo = await resolverTipoMembro(ctx.igrejaId, d);
  // Só o ADMIN cria conta de administrador (quem gerencia membros não distribui ADMIN).
  if (!ehAdmin(ctx) && ehTipoAdmin(tipo))
    throw new HttpError(403, "Só o administrador pode criar contas de administrador.");
  const erroSenha = validarSenha(d.senha, { email: d.email, nome: d.nome });
  if (erroSenha) throw new HttpError(400, erroSenha);
  await rejeitarSeVazada(d.senha);
  await assertEmailLivre(d.email);
  const apelido = normalizarApelido(d.apelido);
  await assertApelidoLivre(ctx.igrejaId, apelido);
  const tel = normalizarTelefone(d.telefone);
  await assertTelefoneLivre(ctx.igrejaId, tel);
  const usuario = await prisma.usuario.create({
    data: {
      igrejaId: ctx.igrejaId, nome: d.nome, email: d.email, apelido,
      telefone: tel, tipoMembroId: tipo.id, papelGlobal: chaveLegada(tipo.chave),
      dataNascimento: d.dataNascimento ? paraData(d.dataNascimento) : null,
      endereco: d.endereco ?? null,
      numero: d.numero ?? null,
      bairro: d.bairro ?? null,
      cidade: d.cidade ?? null,
      senhaHash: await hashSenha(d.senha),
      emailVerificado: false, // confirmação por e-mail prova que o endereço existe
    },
    select: {
      id: true, nome: true, email: true, apelido: true, telefone: true, papelGlobal: true,
      tipoMembroId: true, tipoMembro: { select: tipoSelect }, ativo: true, emailVerificado: true,
    },
  });
  await registrarAuditoria({
    usuarioId: ctx.id, entidade: "usuario", entidadeId: usuario.id, acao: "criar_direto",
    detalhes: { email: d.email, tipoMembroId: tipo.id, tipoChave: tipo.chave, tipoNome: tipo.nome },
  });
  const confirmacaoEnviada = await enviarConfirmacao({
    id: usuario.id, nome: usuario.nome, email: usuario.email, igrejaId: ctx.igrejaId,
  });
  return { ...exporUsuario(usuario), confirmacaoEnviada };
}

// Pré-cadastro pelo administrador: nome + papel + funções/grupos, sem e-mail real nem senha.
// Gera um e-mail placeholder único (ninguém consegue logar nele); quando a pessoa se
// cadastrar pelo convite/link com o mesmo nome, assume este registro sem duplicar.
export async function criarPreCadastro(ctx: Contexto, dados: unknown) {
  exigir(podeGerirMembros(ctx));
  const d = preCadastroSchema.parse(dados);
  const tipo = await resolverTipoMembro(ctx.igrejaId, d);
  if (!ehAdmin(ctx) && ehTipoAdmin(tipo))
    throw new HttpError(403, "Só o administrador pode criar pré-cadastros de administrador.");
  const funcaoIds = [...new Set(d.funcaoIds ?? [])];
  const grupoIds = [...new Set(d.grupoIds ?? [])];
  if (funcaoIds.length
    && (await prisma.funcao.count({ where: { id: { in: funcaoIds }, area: { igrejaId: ctx.igrejaId } } })) !== funcaoIds.length)
    throw new HttpError(400, "Função inválida.");
  if (grupoIds.length
    && (await prisma.grupo.count({ where: { id: { in: grupoIds }, area: { igrejaId: ctx.igrejaId } } })) !== grupoIds.length)
    throw new HttpError(400, "Grupo inválido.");

  const slug = d.nome.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, ".").replace(/^\.+|\.+$/g, "") || "membro";
  const emailPlaceholder = `${slug}.${randomUUID().slice(0, 8)}@pre-cadastro.local`;
  const usuario = await prisma.usuario.create({
    data: {
      igrejaId: ctx.igrejaId, nome: d.nome, email: emailPlaceholder,
      tipoMembroId: tipo.id, papelGlobal: chaveLegada(tipo.chave),
      senhaHash: null, emailVerificado: false, preCadastro: true,
      funcoes: funcaoIds.length ? { create: funcaoIds.map((funcaoId) => ({ funcaoId })) } : undefined,
      gruposMembro: grupoIds.length
        ? { create: grupoIds.map((grupoId) => ({ grupoId, papel: "MEMBRO" as const })) }
        : undefined,
    },
    select: {
      id: true, nome: true, email: true, papelGlobal: true, tipoMembroId: true,
      tipoMembro: { select: tipoSelect }, ativo: true, emailVerificado: true, preCadastro: true,
    },
  });
  await registrarAuditoria({
    usuarioId: ctx.id, entidade: "usuario", entidadeId: usuario.id, acao: "criar_pre_cadastro",
    detalhes: { nome: d.nome, tipoMembroId: tipo.id, tipoChave: tipo.chave, tipoNome: tipo.nome, funcaoIds, grupoIds },
  });
  return exporUsuario(usuario);
}

export async function atualizarUsuario(ctx: Contexto, id: string, dados: unknown) {
  exigir(podeGerirMembros(ctx));
  const d = atualizarUsuarioSchema.parse(dados);
  const alvo = await prisma.usuario.findFirst({
    where: { id, igrejaId: ctx.igrejaId },
    include: { tipoMembro: { select: tipoSelect } },
  });
  if (!alvo) throw new HttpError(404, "Membro não encontrado.");
  const novoTipo = d.tipoMembroId !== undefined || d.papelGlobal !== undefined
    ? await resolverTipoMembro(ctx.igrejaId, d)
    : undefined;
  const alvoAdmin = ehTipoAdmin(alvo.tipoMembro, alvo.papelGlobal);
  // Trava de quem gerencia membros sem ser ADMIN: não mexe em conta ADMIN nem promove a ADMIN.
  if (!ehAdmin(ctx) && (alvoAdmin || ehTipoAdmin(novoTipo)))
    throw new HttpError(403, "Só o administrador pode alterar contas de administrador.");

  const vaiPerderGestor = alvoAdmin && alvo.ativo
    && (d.ativo === false || (!!novoTipo && !novoTipo.acessoTotal));
  if (vaiPerderGestor) {
    if (alvo.id === ctx.id && d.ativo === false)
      throw new HttpError(400, "Você não pode desativar a si mesmo.");
    const outrosAdmins = await contarAdminsAtivos(ctx.igrejaId, alvo.id);
    if (outrosAdmins < 1)
      throw new HttpError(400, "É preciso manter pelo menos um administrador ativo. Promova outro membro a administrador primeiro.");
  }

  // Identificadores de login (e-mail/apelido/telefone únicos quando presentes).
  const emailMudou = d.email !== undefined && d.email !== alvo.email;
  if (emailMudou) {
    exigirEmailReal(d.email!);
    await assertEmailLivre(d.email!, alvo.id);
  }
  const apelidoNovo = d.apelido !== undefined ? normalizarApelido(d.apelido) : undefined;
  if (apelidoNovo !== undefined) await assertApelidoLivre(ctx.igrejaId, apelidoNovo, alvo.id);
  const telefoneNovo = d.telefone !== undefined ? normalizarTelefone(d.telefone) : undefined;
  if (telefoneNovo !== undefined) await assertTelefoneLivre(ctx.igrejaId, telefoneNovo, alvo.id);

  // Multifunções/grupos (se vierem no corpo, substituem os vínculos atuais).
  const funcaoIds = d.funcaoIds !== undefined ? [...new Set(d.funcaoIds)] : undefined;
  const grupoIds = d.grupoIds !== undefined ? [...new Set(d.grupoIds)] : undefined;
  if (funcaoIds?.length
    && (await prisma.funcao.count({ where: { id: { in: funcaoIds }, area: { igrejaId: ctx.igrejaId } } })) !== funcaoIds.length)
    throw new HttpError(400, "Função inválida.");
  if (grupoIds?.length
    && (await prisma.grupo.count({ where: { id: { in: grupoIds }, area: { igrejaId: ctx.igrejaId } } })) !== grupoIds.length)
    throw new HttpError(400, "Grupo inválido.");

  const usuario = await prisma.$transaction(async (tx) => {
    const atualizado = await tx.usuario.update({
      where: { id: alvo.id },
      data: {
        ...(d.nome !== undefined ? { nome: d.nome } : {}),
        ...(d.email !== undefined ? { email: d.email, ...(emailMudou ? { emailVerificado: false } : {}) } : {}),
        ...(apelidoNovo !== undefined ? { apelido: apelidoNovo } : {}),
        ...(telefoneNovo !== undefined ? { telefone: telefoneNovo } : {}),
        ...(novoTipo !== undefined
          ? { tipoMembroId: novoTipo.id, papelGlobal: chaveLegada(novoTipo.chave) }
          : {}),
        ...(d.ativo !== undefined ? { ativo: d.ativo } : {}),
        ...(d.dataNascimento !== undefined
          ? { dataNascimento: d.dataNascimento ? paraData(d.dataNascimento) : null }
          : {}),
        ...(d.endereco !== undefined ? { endereco: d.endereco } : {}),
        ...(d.numero !== undefined ? { numero: d.numero } : {}),
        ...(d.bairro !== undefined ? { bairro: d.bairro } : {}),
        ...(d.cidade !== undefined ? { cidade: d.cidade } : {}),
      },
      select: {
        id: true, nome: true, email: true, apelido: true, telefone: true, papelGlobal: true,
        tipoMembroId: true, tipoMembro: { select: tipoSelect }, ativo: true, emailVerificado: true, deveTrocarSenha: true,
      },
    });
    if (funcaoIds !== undefined) {
      await tx.usuarioFuncao.deleteMany({ where: { usuarioId: alvo.id } });
      if (funcaoIds.length)
        await tx.usuarioFuncao.createMany({ data: funcaoIds.map((funcaoId) => ({ usuarioId: alvo.id, funcaoId })) });
    }
    if (grupoIds !== undefined) {
      const atuais = await tx.grupoMembro.findMany({ where: { usuarioId: alvo.id }, select: { grupoId: true, papel: true } });
      const papelPorGrupo = new Map(atuais.map((g) => [g.grupoId, g.papel]));
      await tx.grupoMembro.deleteMany({ where: { usuarioId: alvo.id, grupoId: { notIn: grupoIds } } });
      for (const grupoId of grupoIds)
        await tx.grupoMembro.upsert({
          where: { grupoId_usuarioId: { grupoId, usuarioId: alvo.id } },
          update: {}, // mantém LIDER/MEMBRO de quem já era do grupo
          create: { grupoId, usuarioId: alvo.id, papel: papelPorGrupo.get(grupoId) ?? "MEMBRO" },
        });
    }
    return atualizado;
  });
  await registrarAuditoria({
    usuarioId: ctx.id, entidade: "usuario", entidadeId: usuario.id, acao: "atualizar",
    detalhes: { tipoChave: usuario.tipoMembro?.chave ?? usuario.papelGlobal, tipoNome: usuario.tipoMembro?.nome ?? null, ativo: usuario.ativo },
  });
  if (emailMudou && usuario.emailVerificado === false) {
    const enviado = await enviarConfirmacao({
      id: usuario.id, nome: usuario.nome, email: usuario.email, igrejaId: alvo.igrejaId,
    });
    return { ...exporUsuario(usuario), confirmacaoEnviada: enviado };
  }
  return exporUsuario(usuario);
}

// O próprio membro atualiza seus dados cadastrais (nome, apelido, e-mail, telefone).
export async function atualizarMeuPerfil(ctx: Contexto, dados: unknown) {
  const d = meuPerfilSchema.parse(dados);
  const alvo = await prisma.usuario.findFirst({ where: { id: ctx.id, igrejaId: ctx.igrejaId } });
  if (!alvo) throw new HttpError(404, "Usuário não encontrado.");
  const emailMudou = d.email !== undefined && d.email !== alvo.email;
  if (emailMudou) {
    exigirEmailReal(d.email!);
    await assertEmailLivre(d.email!, alvo.id);
  }
  const apelidoNovo = d.apelido !== undefined ? normalizarApelido(d.apelido) : undefined;
  if (apelidoNovo !== undefined) await assertApelidoLivre(ctx.igrejaId, apelidoNovo, alvo.id);
  const telefoneNovo = d.telefone !== undefined ? normalizarTelefone(d.telefone) : undefined;
  if (telefoneNovo !== undefined) await assertTelefoneLivre(ctx.igrejaId, telefoneNovo, alvo.id);

  const usuario = await prisma.usuario.update({
    where: { id: alvo.id },
    data: {
      ...(d.nome !== undefined ? { nome: d.nome } : {}),
      ...(d.email !== undefined ? { email: d.email, ...(emailMudou ? { emailVerificado: false } : {}) } : {}),
      ...(apelidoNovo !== undefined ? { apelido: apelidoNovo } : {}),
      ...(telefoneNovo !== undefined ? { telefone: telefoneNovo } : {}),
      ...(d.dataNascimento !== undefined ? { dataNascimento: d.dataNascimento ? paraData(d.dataNascimento) : null } : {}),
      ...(d.endereco !== undefined ? { endereco: d.endereco?.trim() || null } : {}),
      ...(d.numero !== undefined ? { numero: d.numero?.trim() || null } : {}),
      ...(d.bairro !== undefined ? { bairro: d.bairro?.trim() || null } : {}),
      ...(d.cidade !== undefined ? { cidade: d.cidade?.trim() || null } : {}),
      ...(d.foto !== undefined ? { foto: d.foto || null } : {}),
    },
    select: {
      id: true, nome: true, email: true, apelido: true, telefone: true, papelGlobal: true,
      tipoMembroId: true, tipoMembro: { select: tipoSelect },
      dataNascimento: true, endereco: true, numero: true, bairro: true, cidade: true,
      ativo: true, deveTrocarSenha: true, emailVerificado: true, totpAtivo: true,
    },
  });
  await registrarAuditoria({
    usuarioId: ctx.id, entidade: "usuario", entidadeId: usuario.id, acao: "atualizar_perfil",
    detalhes: { campos: Object.keys(d) },
  });
  if (emailMudou) {
    const confirmacaoEnviada = await enviarConfirmacao({
      id: usuario.id, nome: usuario.nome, email: usuario.email, igrejaId: alvo.igrejaId,
    });
    return { ...exporUsuario(usuario), confirmacaoEnviada };
  }
  return exporUsuario(usuario);
}

// Exclusão permanente da conta (sem desativar): apaga o usuário e os vínculos em cascata
// (funções, grupos, indisponibilidades, sessões). Escalas/regras vinculadas bloqueiam —
// nesses casos o caminho é remover a pessoa das escalas/regras antes de excluir.
export async function excluirUsuario(ctx: Contexto, id: string) {
  exigir(podeGerirMembros(ctx));
  const alvo = await prisma.usuario.findFirst({
    where: { id, igrejaId: ctx.igrejaId },
    include: { tipoMembro: { select: tipoSelect } },
  });
  if (!alvo) throw new HttpError(404, "Membro não encontrado.");
  if (alvo.id === ctx.id) throw new HttpError(400, "Você não pode excluir a si mesmo.");
  const alvoAdmin = ehTipoAdmin(alvo.tipoMembro, alvo.papelGlobal);
  if (!ehAdmin(ctx) && alvoAdmin)
    throw new HttpError(403, "Só o administrador pode excluir contas de administrador.");
  if (alvoAdmin && alvo.ativo) {
    const outrosAdmins = await contarAdminsAtivos(ctx.igrejaId, alvo.id);
    if (outrosAdmins < 1)
      throw new HttpError(400, "É preciso manter pelo menos um administrador ativo.");
  }
  const [escalas, regras] = await Promise.all([
    prisma.escala.count({ where: { usuarioId: alvo.id } }),
    prisma.regraPessoa.count({ where: { usuarioId: alvo.id } }),
  ]);
  if (escalas || regras)
    throw new HttpError(400, `Não dá para excluir ${alvo.nome}: ele(a) está em ${escalas} escala(s) e ${regras} regra(s) de rodízio. Remova desses vínculos antes de excluir.`);
  await prisma.usuario.delete({ where: { id: alvo.id } });
  await registrarAuditoria({
    usuarioId: ctx.id, entidade: "usuario", entidadeId: alvo.id, acao: "excluir",
    detalhes: { email: alvo.email, tipoChave: alvo.tipoMembro?.chave ?? alvo.papelGlobal, tipoNome: alvo.tipoMembro?.nome ?? null },
  });
  return { id: alvo.id };
}

// Exclusão da própria conta: pede a senha atual, bloqueia se a pessoa estiver em
// escalas/regras e impede que o último administrador ativo saia sozinho.
export async function excluirMinhaConta(ctx: Contexto, senha: string) {
  const alvo = await prisma.usuario.findUnique({
    where: { id: ctx.id },
    include: { tipoMembro: { select: tipoSelect } },
  });
  if (!alvo) throw new HttpError(404, "Usuário não encontrado.");
  if (!alvo.senhaHash || !(await verificarSenha(alvo.senhaHash, senha)))
    throw new HttpError(401, "Senha incorreta.");
  if (ehTipoAdmin(alvo.tipoMembro, alvo.papelGlobal) && alvo.ativo) {
    const outrosAdmins = await contarAdminsAtivos(alvo.igrejaId, alvo.id);
    if (outrosAdmins < 1)
      throw new HttpError(400, "Você é o único administrador ativo. Promova outro administrador antes de excluir sua conta.");
  }
  const [escalas, regras] = await Promise.all([
    prisma.escala.count({ where: { usuarioId: alvo.id } }),
    prisma.regraPessoa.count({ where: { usuarioId: alvo.id } }),
  ]);
  if (escalas || regras)
    throw new HttpError(400, `Não dá para excluir sua conta agora: você está em ${escalas} escala(s) e ${regras} regra(s) de rodízio. Peça ao administrador para remover esses vínculos primeiro.`);
  await prisma.usuario.delete({ where: { id: alvo.id } });
  await registrarAuditoria({
    usuarioId: null, entidade: "usuario", entidadeId: alvo.id, acao: "excluir_propria_conta",
    detalhes: { email: alvo.email, tipoChave: alvo.tipoMembro?.chave ?? alvo.papelGlobal, tipoNome: alvo.tipoMembro?.nome ?? null },
  });
  return { id: alvo.id };
}

// Admin/pastor gera uma senha temporária para quem ainda não tem acesso
// (membros de teste/antigos): no primeiro login a troca é obrigatória.
// A senha em claro é devolvida uma única vez, para o admin entregar à pessoa.
export async function gerarSenhaTemporariaParaMembro(ctx: Contexto, id: string) {
  exigir(podeGerirMembros(ctx));
  const alvo = await prisma.usuario.findFirst({
    where: { id, igrejaId: ctx.igrejaId },
    include: { tipoMembro: { select: tipoSelect } },
  });
  if (!alvo) throw new HttpError(404, "Membro não encontrado.");
  if (!ehAdmin(ctx) && ehTipoAdmin(alvo.tipoMembro, alvo.papelGlobal))
    throw new HttpError(403, "Só o administrador pode gerar senha de conta de administrador.");
  if (!alvo.ativo) throw new HttpError(400, "Ative o membro antes de gerar a senha temporária (senão ele não consegue entrar).");
  const senha = gerarSenhaTemporaria();
  await prisma.$transaction(async (tx) => {
    await tx.usuario.update({ where: { id: alvo.id }, data: { senhaHash: await hashSenha(senha), deveTrocarSenha: true, preCadastro: false } });
    await tx.refreshToken.deleteMany({ where: { usuarioId: alvo.id } });
  });
  await registrarAuditoria({ usuarioId: ctx.id, entidade: "usuario", entidadeId: alvo.id, acao: "senha_temporaria" });
  return { id: alvo.id, nome: alvo.nome, email: alvo.email, senhaTemporaria: senha };
}
