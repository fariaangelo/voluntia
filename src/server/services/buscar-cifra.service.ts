import { HttpError } from "@/server/http";
import { exigir, podeCadastrarMusica, type Contexto } from "@/server/auth/permissoes";
import { ehLinhaDeAcordes, separarLetraECifra, type ResultadoCifra } from "@/lib/buscar-cifra";
import { normalizarNome } from "@/lib/normalizar-nome";

const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";

function exigirPodeBuscar(ctx: Contexto) {
  exigir(podeCadastrarMusica(ctx), "Só quem pode editar louvores pode buscar/importar cifras.");
}

// Letra: Vagalume primeiro (cobertura excelente de música gospel brasileira),
// depois lyrics.ovh e, por último, a letra que vem junto da cifra no Cifras.com.br.
export async function letraNoVagalume(titulo: string, artista: string): Promise<{ letra: string; titulo: string; artista: string } | null> {
  const url = `https://api.vagalume.com.br/search.php?art=${encodeURIComponent(artista)}&mus=${encodeURIComponent(titulo)}`;
  let res: Response;
  try {
    res = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(10_000), cache: "no-store" });
  } catch {
    return null;
  }
  if (!res.ok) return null;
  const j = (await res.json().catch(() => ({}))) as {
    type?: string; art?: { name?: string }; mus?: { name?: string; text?: string }[];
  };
  const primeiraMusica = j.mus?.[0];
  const letra = primeiraMusica?.text?.trim();
  if (!primeiraMusica || !letra) return null;
  return { letra, titulo: primeiraMusica.name || titulo, artista: j.art?.name || artista };
}

// Busca automática de letra: Vagalume (ótima cobertura de gospel BR) → lyrics.ovh →
// letra que vem junto da cifra no Cifras.com.br. A API oficial do Spotify não
// fornece letra, por isso buscamos nessas fontes públicas.
export async function buscarLetraOnline(ctx: Contexto, dados: { titulo: string; artista: string }): Promise<ResultadoCifra> {
  exigirPodeBuscar(ctx);
  const titulo = dados.titulo.trim();
  const artista = dados.artista.trim();
  if (!titulo) throw new HttpError(400, "Informe o título do louvor para buscar.");
  if (!artista) throw new HttpError(400, "Informe o artista para buscar a letra (a API precisa dos dois).");

  const doVagalume = await letraNoVagalume(titulo, artista);
  if (doVagalume)
    return {
      titulo: normalizarNome(doVagalume.titulo),
      artista: normalizarNome(doVagalume.artista),
      letra: doVagalume.letra,
      fonte: "Busca automática (Vagalume)",
    };

  const url = `https://api.lyrics.ovh/v1/${encodeURIComponent(artista)}/${encodeURIComponent(titulo)}`;
  let letra: string | undefined;
  try {
    const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(10000) });
    if (res.ok) {
      const j = (await res.json().catch(() => ({}))) as { lyrics?: string };
      letra = j.lyrics?.trim() || undefined;
    }
  } catch {
    // Rede fora: segue para a reserva (Cifras.com.br) antes de desistir.
  }

  if (!letra) {
    try {
      const { cifra, hit } = await buscarCifraBruta(titulo, artista);
      const daCifra = separarLetraECifra(cifra).letra;
      if (daCifra?.trim()) {
        return {
          titulo: normalizarNome(hit.TITULO || titulo),
          artista: normalizarNome(hit.ARTISTA || artista),
          letra: daCifra,
          fonte: "Busca automática (cifras.com.br)",
        };
      }
    } catch {
      // Sem cifra também: cai no aviso de "não encontrei" abaixo.
    }
  }

  if (!letra) throw new HttpError(404, `Não encontrei letra para “${titulo}” de ${artista}. Confira título/artista ou cole a letra manualmente.`);
  return { titulo: normalizarNome(titulo), artista: normalizarNome(artista), letra, fonte: "Busca automática (lyrics.ovh)" };
}

// Busca automática de cifra no Cifras.com.br (busca aberta + página da cifra).
const CIFRAS_BASE = "https://www.cifras.com.br";

// O Cifras.com.br vive intermitente (às vezes a conexão só trava): cada pedido
// tenta 2 vezes e a busca inteira tem um prazo total, para o botão não ficar
// girando para sempre.
const TIMEOUT_PEDIDO_MS = 9_000;
const PRAZO_TOTAL_MS = 30_000;

async function pegar(url: string, cabecalhos: Record<string, string>, prazo: AbortSignal): Promise<Response> {
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    try {
      const res = await fetch(url, {
        headers: cabecalhos,
        signal: AbortSignal.any([prazo, AbortSignal.timeout(TIMEOUT_PEDIDO_MS)]),
        cache: "no-store",
      });
      // Erro do servidor ou limite de pedidos: uma segunda tentativa costuma resolver.
      if (!res.ok && (res.status >= 500 || res.status === 429) && tentativa === 0) continue;
      return res;
    } catch (e) {
      if (tentativa === 1) throw e;
    }
  }
  throw new Error("inalcançável");
}

type HitCifras = {
  TITULO: string;
  ARTISTA: string;
  COD_ARTISTA: string;
  COD_TITULO: string;
  QT_HITS?: number;
};

function normalizarBusca(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function palavras(s: string): string[] {
  return normalizarBusca(s).split(" ").filter((p) => p.length > 2);
}

function artistaCombina(hitArtista: string, artista: string): boolean {
  const a = normalizarBusca(artista);
  const ha = normalizarBusca(hitArtista);
  if (!a) return true;
  if (ha === a || ha.includes(a) || a.includes(ha)) return true;
  const p = palavras(artista);
  const ph = new Set(palavras(hitArtista));
  return p.length > 0 && p.every((w) => ph.has(w));
}

function pontuarHit(hit: HitCifras, titulo: string, artista: string): number {
  const t = normalizarBusca(titulo);
  const ht = normalizarBusca(hit.TITULO);
  const a = normalizarBusca(artista);
  const ha = normalizarBusca(hit.ARTISTA);
  let pontos = 0;
  if (ht === t) pontos += 100;
  else if (ht.includes(t) || t.includes(ht)) pontos += 50;
  else {
    const pht = new Set(palavras(hit.TITULO));
    pontos += palavras(titulo).filter((p) => pht.has(p)).length * 8;
  }
  if (a) {
    if (ha === a) pontos += 40;
    else if (ha.includes(a) || a.includes(ha)) pontos += 25;
    else {
      const pha = new Set(palavras(hit.ARTISTA));
      pontos += palavras(artista).filter((p) => pha.has(p)).length * 6;
    }
  }
  return pontos;
}

function decodificarHtml(texto: string): string {
  const nomeadas: Record<string, string> = {
    amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  };
  return texto
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (todo, ent: string) => {
      if (ent[0] === "#") {
        const code = ent[1].toLowerCase() === "x" ? parseInt(ent.slice(2), 16) : parseInt(ent.slice(1), 10);
        return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : todo;
      }
      return nomeadas[ent.toLowerCase()] ?? todo;
    });
}

async function buscarCifras(termo: string, prazo: AbortSignal): Promise<HitCifras[]> {
  let res: Response;
  try {
    res = await pegar(`${CIFRAS_BASE}/api/search?q=${encodeURIComponent(termo)}`, {
      "User-Agent": UA, Accept: "application/json", "Accept-Language": "pt-BR,pt;q=0.9",
    }, prazo);
  } catch {
    throw new HttpError(502, "Não consegui acessar o serviço de cifras agora. Tente de novo em instantes.");
  }
  if (!res.ok) throw new HttpError(502, "O serviço de cifras respondeu com erro. Tente de novo em instantes.");
  const j = (await res.json().catch(() => ({}))) as { songs?: { hits?: HitCifras[] } };
  return j.songs?.hits ?? [];
}

// Busca a cifra (acordes + letra) no Cifras.com.br e devolve o texto bruto.
// Usado pela busca de cifra e, como reserva, pela busca de letra.
async function buscarCifraBruta(titulo: string, artista?: string): Promise<{ cifra: string; hit: HitCifras; fonteUrl: string }> {
  const prazo = AbortSignal.timeout(PRAZO_TOTAL_MS);
  async function candidatosDe(termo: string): Promise<HitCifras[]> {
    return (await buscarCifras(termo, prazo))
      .map((hit) => ({ hit, pontos: pontuarHit(hit, titulo, artista ?? "") }))
      .filter((c) => c.pontos >= 8 && artistaCombina(c.hit.ARTISTA, artista ?? ""))
      .sort((x, y) => y.pontos - x.pontos || (y.hit.QT_HITS ?? 0) - (x.hit.QT_HITS ?? 0))
      .map((c) => c.hit);
  }

  let candidatos = await candidatosDe([titulo, artista].filter(Boolean).join(" "));
  if (!candidatos.length && artista) {
    // Sem artista no termo, tenta só pelo título.
    candidatos = await candidatosDe(titulo);
  }
  if (!candidatos.length) {
    throw new HttpError(
      404,
      artista
        ? `Não encontrei cifra de ${artista} para “${titulo}”. Confira título/artista ou cole a cifra manualmente.`
        : `Não encontrei cifra para “${titulo}”. Confira o título/artista ou cole a cifra manualmente.`,
    );
  }

  // Tenta os melhores resultados até achar uma página com cifra válida.
  let escolhido: HitCifras | null = null;
  let cifra = "";
  let fonteUrl = "";
  let falhouRede = false;
  for (const hit of candidatos.slice(0, 3)) {
    const url = `${CIFRAS_BASE}/cifra/${hit.COD_ARTISTA}/${hit.COD_TITULO}`;
    let pagina: Response;
    try {
      pagina = await pegar(url, {
        "User-Agent": UA, Accept: "text/html", "Accept-Language": "pt-BR,pt;q=0.9",
      }, prazo);
    } catch {
      falhouRede = true;
      continue;
    }
    if (!pagina.ok) continue;
    const html = await pagina.text();
    const pre = html.match(/<pre[^>]*>([\s\S]*?)<\/pre>/i)?.[1];
    const texto = pre ? decodificarHtml(pre).replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").trim() : "";
    if (texto && texto.split("\n").some((l) => ehLinhaDeAcordes(l))) {
      escolhido = hit;
      cifra = texto;
      fonteUrl = url;
      break;
    }
  }
  if (!escolhido) {
    if (falhouRede) throw new HttpError(502, "Não consegui abrir a página da cifra agora. Tente de novo em instantes.");
    throw new HttpError(404, "Encontrei resultados, mas nenhuma página trouxe uma cifra com acordes. Tente outro título/artista ou cole a cifra.");
  }
  return { cifra, hit: escolhido, fonteUrl };
}

export async function buscarCifraOnline(ctx: Contexto, dados: { titulo: string; artista?: string }): Promise<ResultadoCifra> {
  exigirPodeBuscar(ctx);
  const titulo = dados.titulo.trim();
  const artista = (dados.artista ?? "").trim();
  if (!titulo) throw new HttpError(400, "Informe o título do louvor para buscar a cifra.");

  const { cifra, hit, fonteUrl } = await buscarCifraBruta(titulo, artista);
  const separado = separarLetraECifra(cifra);
  return {
    titulo: normalizarNome(hit.TITULO || titulo),
    artista: normalizarNome(hit.ARTISTA || artista),
    cifra,
    // A mesma página traz a letra por baixo dos acordes: já devolvemos os dois.
    letra: separado.letra,
    tomOriginal: separado.tomOriginal,
    fonteUrl,
    fonte: "Busca automática (cifras.com.br)",
  };
}

// Texto copiado da cifra (app/site): separa letra e cifra no servidor.
export async function separarCifraColada(ctx: Contexto, dados: { texto: string }): Promise<ResultadoCifra> {
  exigirPodeBuscar(ctx);
  if (!dados.texto.trim()) throw new HttpError(400, "Cole o texto da cifra primeiro.");
  const separado = separarLetraECifra(dados.texto);
  if (!separado.cifra && !separado.letra) throw new HttpError(400, "Não identifiquei letra nem acordes nesse texto.");
  return { titulo: "", ...separado, fonte: "Texto colado manualmente" };
}
