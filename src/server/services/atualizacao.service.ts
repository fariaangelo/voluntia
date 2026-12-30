import { readFileSync } from "node:fs";
import path from "node:path";
import { exigir, podeAdministrar, type Contexto } from "@/server/auth/permissoes";

// Aviso de versão nova, SOMENTE para o administrador (rota GET /api/atualizacao).
// Compara a versão instalada (package.json do container) com a mais nova publicada
// no GitHub. O repositório é público, então não precisa de token/segredo.
// Cache de 6h: o limite da API do GitHub sem token é 60 requisições/hora por IP.
// Qualquer falha de rede/devolve "sem aviso" — o app nunca depende disso para funcionar.

const REPO = "fariaangelo/voluntia";
const CACHE_SUCESSO_MS = 6 * 60 * 60 * 1000;
const CACHE_FALHA_MS = 10 * 60 * 1000;

export type ResultadoAtualizacao = {
  /** Versão instalada neste servidor. */
  atual: string;
  /** Versão mais nova no GitHub (null = já está em dia ou não foi possível consultar). */
  nova: string | null;
  /** Link da release (ou das tags) para o administrador ver o que mudou. */
  url: string | null;
};

function versaoInstalada(): string {
  try {
    const pkg = JSON.parse(readFileSync(path.join(process.cwd(), "package.json"), "utf8")) as { version?: string };
    return pkg.version ?? "0.0.0";
  } catch {
    return "0.0.0";
  }
}
// Exportada: o rodapé (layout.tsx) mostra a mesma versão instalada.
export { versaoInstalada };

function numeros(v: string): number[] {
  return v.replace(/^v/i, "").split(/[.\-+]/).map((p) => Number.parseInt(p, 10) || 0);
}

/** true quando `a` é uma versão mais nova que `b` (comparação semver simples). */
export function maiorQue(a: string, b: string): boolean {
  const x = numeros(a);
  const y = numeros(b);
  for (let i = 0; i < 3; i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d > 0;
  }
  return false;
}

type Ultima = { tag: string; url: string };

async function gitHub(caminho: string): Promise<Response | null> {
  try {
    return await fetch(`https://api.github.com/repos/${REPO}/${caminho}`, {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "Voluntia (aviso de versão)" },
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
  } catch {
    return null;
  }
}

async function ultimaPublicada(): Promise<Ultima | null> {
  // 1) Release mais recente — quando existir, o link traz as notas da versão.
  const release = await gitHub("releases/latest");
  if (release?.ok) {
    const j = (await release.json().catch(() => null)) as { tag_name?: string; html_url?: string } | null;
    if (j?.tag_name) return { tag: String(j.tag_name), url: j.html_url ?? `https://github.com/${REPO}/releases` };
  }
  // 2) Reserva: tags (quando só há tag, sem release publicada).
  const tags = await gitHub("tags?per_page=30");
  if (tags?.ok) {
    const lista = (await tags.json().catch(() => null)) as { name?: string }[] | null;
    const validas = (lista ?? [])
      .map((t) => t?.name)
      .filter((n): n is string => typeof n === "string" && /^v?\d+(\.\d+){1,2}$/.test(n));
    if (validas.length) {
      const melhor = validas.reduce((a, b) => (maiorQue(b, a) ? b : a));
      return { tag: melhor, url: `https://github.com/${REPO}/tags` };
    }
  }
  return null;
}

let cache: { valor: ResultadoAtualizacao; expiraEm: number } | null = null;

export async function checarAtualizacao(ctx: Contexto): Promise<ResultadoAtualizacao> {
  exigir(podeAdministrar(ctx), "Só o administrador vê o aviso de versão.");
  if (cache && cache.expiraEm > Date.now()) return cache.valor;
  const atual = versaoInstalada();
  let valor: ResultadoAtualizacao = { atual, nova: null, url: null };
  const ultima = await ultimaPublicada();
  if (ultima && maiorQue(ultima.tag, atual)) valor = { atual, nova: ultima.tag, url: ultima.url };
  // Sem resposta do GitHub (rede fora/limite): cache curto para não insistir demais.
  cache = { valor, expiraEm: Date.now() + (ultima ? CACHE_SUCESSO_MS : CACHE_FALHA_MS) };
  return valor;
}
