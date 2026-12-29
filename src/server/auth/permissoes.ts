import { HttpError } from "@/server/http";

// Chave do TipoMembro: os 4 tipos embutidos (ADMIN/PASTOR/LIDER_LOUVOR/MEMBRO)
// ou a chave própria de um tipo criado pela igreja (custom_...).
export type PapelGlobal = string;
export type PapelGrupo = "LIDER" | "MEMBRO";
export type PapelArea = "COORDENADOR" | "MEMBRO";

// Quem está fazendo a requisição e o que pode: carregado do banco a cada requisição.
export interface Contexto {
  id: string;
  igrejaId: string;
  nome: string;
  email: string;
  apelido?: string | null;
  telefone?: string | null;
  papelGlobal: PapelGlobal; // chave do tipo de membro (compatibilidade e matriz)
  tipoMembroId: string;
  tipoNome: string;
  acessoTotal: boolean; // true só no tipo Administrador protegido
  dataNascimento?: string | null; // ISO (DATE) — aniversariantes/perfil
  endereco?: string | null;
  numero?: string | null;
  bairro?: string | null;
  cidade?: string | null;
  deveTrocarSenha?: boolean; // true após senha temporária do admin: só troca a senha até trocar
  totpAtivo?: boolean;
  emailVerificado?: boolean; // false: login bloqueado até confirmar o link enviado por e-mail
  grupos: Record<string, PapelGrupo>; // grupoId -> papel
  areas: Record<string, PapelArea>; // areaId -> papel
  // Matriz de permissões da igreja (recurso -> papel -> liberado), carregada uma vez
  // por requisição em carregarContexto. Ausência de recurso = comportamento padrão.
  permissoes?: Permissoes;
}

// ---------- Matriz de permissões (recurso × papel) ----------
// Cada linha da tabela "permissoes" diz se o papel pode acessar o recurso.
// Recurso sem nenhuma linha na igreja cai no padrão do código (liberadoPorPadrao),
// então instalações antigas continuam exatamente como estão até o admin salvar a matriz.
export const RECURSOS = [
  "membros", // tela /membros: cadastrar, editar, excluir, senha temporária, convites
  "louvores", // ver TODOS os louvores e gerir o cadastro (criar/editar/excluir/importar)
  "escalas", // gerar cultos e mexer em qualquer escala
  "repertorio", // montar repertório dos cultos (escopo de grupo continua valendo)
  "indisponibilidades", // ver e marcar indisponibilidades de outros membros
  "config", // tela /config e o que ela altera (igreja, áreas, grupos, cultos-modelo)
  "email", // configuração de e-mail (recuperação de senha)
  "spotify", // integração com Spotify
  "logo", // logomarca da igreja
  "escola-biblica", // Escola Bíblica (alunos, séries, aulas)
  "carteirinha", // emitir carteirinha de OUTROS membros (a própria sempre)
  "aniversariantes", // quadro de aniversariantes na home
  "mais-usadas", // tela /mais-usadas
] as const;
export type Recurso = (typeof RECURSOS)[number];

// recurso -> papel -> liberado (só as linhas existentes da igreja)
export type Permissoes = Map<Recurso, Map<PapelGlobal, boolean>>;

// Padrão de cada recurso, igual ao comportamento que já existia antes da matriz:
// - "conceder": sem linha, quem já era continua podendo, e o admin pode LIBERAR para outros papéis.
// - true: sem linha, ninguém é afetado; o admin só pode BLOQUEAR (o escopo de grupo/área continua mandando).
function liberadoPorPadrao(c: Contexto, r: Recurso): boolean {
  switch (r) {
    case "membros":
      return ehGestorOuPastor(c);
    case "louvores":
      return ehGestorOuPastor(c) || ehLiderLouvor(c);
    case "indisponibilidades":
      return ehGestorOuPastor(c);
    case "escola-biblica":
      return ehGestorOuPastor(c);
    case "config":
    case "email":
    case "spotify":
    case "logo":
    case "carteirinha":
      return ehAdmin(c);
    case "escalas":
      return ehGestorOuPastor(c);
    case "repertorio":
    case "aniversariantes":
      return true;
    case "mais-usadas":
      return ehGestorOuPastor(c) || ehLiderLouvor(c);
  }
}

// O ADMIN nunca se bloqueia: a linha dele é ignorada e sempre dá acesso.
export function podeAcesso(c: Contexto, r: Recurso): boolean {
  if (ehAdmin(c)) return true;
  const linha = c.permissoes?.get(r);
  if (!linha) return liberadoPorPadrao(c, r);
  return linha.get(c.papelGlobal) ?? liberadoPorPadrao(c, r);
}

// true só quando a IGREJA GRAVOU uma linha bloqueando este papel neste recurso.
// Diferente de podeAcesso, o padrão do código não conta como bloqueio: serve para
// a interface saber se o acesso caiu por escolha do admin ou é só a regra padrão.
export function bloqueadoPelaMatriz(c: Contexto, r: Recurso): boolean {
  if (ehAdmin(c)) return false;
  return c.permissoes?.get(r)?.get(c.papelGlobal) === false;
}

// Valor de uma célula da matriz quando a igreja não tem linha gravada para ela.
// Usado pela tela de configuração para mostrar o estado atual e pelo serviço de
// permissões para gravar só o que difere do padrão. Tipos novos (chave custom)
// começam tudo bloqueado.
export function valorPadrao(r: Recurso, p: PapelGlobal): boolean {
  if (p === "ADMIN") return true;
  const ctxVazio = {
    id: "", igrejaId: "", nome: "", email: "", papelGlobal: p,
    tipoMembroId: "", tipoNome: p, acessoTotal: p === "ADMIN",
    grupos: {}, areas: {},
  } as Contexto;
  return liberadoPorPadrao(ctxVazio, r);
}

// Gestor global: SOMENTE o ADMIN faz todas as alterações (contas, configurações, igreja).
// PASTOR é um papel de acompanhamento: vê tudo, edita louvores e mexe nas escalas,
// mas NÃO mexe em configurações/contas. LIDER_LOUVOR cuida só do louvor.
export const ehAdmin = (c: Contexto) => c.acessoTotal === true || c.papelGlobal === "ADMIN";
export const ehGestor = ehAdmin;
export const ehPastor = (c: Contexto) => c.papelGlobal === "PASTOR";
export const ehGestorOuPastor = (c: Contexto) => ehAdmin(c) || ehPastor(c);
// Intermediário de louvor: edita louvores e mexe nas escalas de louvor (não é gestor).
export const ehLiderLouvor = (c: Contexto) => c.papelGlobal === "LIDER_LOUVOR";
// Tipos novos criados com o comportamento de líder de louvor (permissão "louvores"
// liberada na matriz) herdam os mesmos privilégios de escopo de louvor.
export const ehLiderLouvorEfetivo = (c: Contexto) =>
  ehLiderLouvor(c) || (!ehAdmin(c) && !ehPastor(c) && podeAcesso(c, "louvores"));
// MFA: administradores, pastores e tipos com permissão de membros/configurações.
export const podeUsarMfa = (c: Contexto) =>
  ehGestorOuPastor(c) || podeAcesso(c, "config") || podeAcesso(c, "membros");
export const ehLiderDe = (c: Contexto, grupoId: string) => c.grupos[grupoId] === "LIDER";
export const ehLiderDeAlgum = (c: Contexto) => Object.values(c.grupos).includes("LIDER");
export const gruposLiderados = (c: Contexto) =>
  Object.entries(c.grupos).filter(([, papel]) => papel === "LIDER").map(([grupoId]) => grupoId);
export const areasCoordenadas = (c: Contexto) =>
  Object.entries(c.areas).filter(([, papel]) => papel === "COORDENADOR").map(([areaId]) => areaId);
export const ehCoordenadorDe = (c: Contexto, areaId: string) => c.areas[areaId] === "COORDENADOR";

// Administração geral da igreja (tela /config, áreas, grupos, cultos-modelo, contas).
// O ADMIN é sempre liberado; os outros papéis dependem da matriz (recurso "config").
export const podeAdministrar = (c: Contexto) => podeAcesso(c, "config");
// Gerência de membros (tela /membros): cadastro, edição, exclusão, senha temporária,
// convites e pré-cadastro. O PASTOR NÃO mexe em configurações (e-mail, Spotify, logo,
// versão) e não pode promover/alterar contas ADMIN — isso continua só com o ADMIN
// (ver usuario.service).
export const podeGerirMembros = (c: Contexto) => podeAcesso(c, "membros");

// Louvor: ADMIN, PASTOR e LIDER_LOUVOR cadastram/editam louvores, atribuem grupos
// de louvor e importam em lote. Líder de grupo monta repertório, mas não edita o cadastro.
export const podeGerirMusica = (c: Contexto) => podeAcesso(c, "louvores");
// Qualquer membro autenticado pode CADASTRAR um louvor — o que é restrito é a
// VISIBILIDADE (musica.service: membro vê só os que ele criou, os publicados e
// os dos grupos que lidera). Atribuir grupos continua sendo de quem gerencia.
export const podeCadastrarMusica = (_c: Contexto) => true;
// Escopo de grupo continua mandando: a matriz (recurso "repertorio") só pode
// bloquear quem já montava — ninguém passa a montar repertório de grupo alheio.
export const podeMontarRepertorio = (c: Contexto, grupoIds: string[]) =>
  podeAcesso(c, "repertorio") &&
  (ehAdmin(c) || ehPastor(c) || grupoIds.some((g) => ehLiderDe(c, g)) || (ehLiderLouvorEfetivo(c) && grupoIds.length > 0));
export const podeEscalarLouvor = podeMontarRepertorio;

// Coordenador de área: escala as pessoas da sua área e ativa vagas opcionais (ex.: projeção na sexta).
export const podeEscalarArea = (c: Contexto, areaId: string) =>
  podeAcesso(c, "escalas") || ehCoordenadorDe(c, areaId);
export const podeAtivarVagaOpcional = podeEscalarArea;

// Confirmar/recusar escala: somente o próprio escalado (nem o admin).
export const podeResponderEscala = (c: Contexto, escala: { usuarioId: string }) => escala.usuarioId === c.id;

export function exigir(ok: boolean, mensagem = "Você não tem permissão para isso."): void {
  if (!ok) throw new HttpError(403, mensagem);
}
