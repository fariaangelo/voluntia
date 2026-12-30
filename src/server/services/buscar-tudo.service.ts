import { HttpError } from "@/server/http";
import { exigir, podeCadastrarMusica, type Contexto } from "@/server/auth/permissoes";
import { separarLetraECifra, type ResultadoCifra } from "@/lib/buscar-cifra";
import { buscarCifraOnline, letraNoVagalume } from "@/server/services/buscar-cifra.service";
import { buscarYoutubeMusica } from "@/server/services/buscar-links.service";
import { buscarSpotifyMusica, type ResultadoSpotify } from "@/server/services/spotify.service";

// Busca de uma vez: cifra/letra + link do YouTube + link do Spotify.
// Cada parte é independente: se uma falhar, as outras continuam e o motivo
// vai em `avisos` (a tela mostra o que foi encontrado e o que não foi).
// A letra tem caminho próprio: se a cifra não existir, tenta o Vagalume.

export type ResultadoTudo = {
  cifra: (ResultadoCifra & { letra?: string }) | null;
  letra: { letra: string; fonte: string } | null;
  youtube: { url: string; titulo: string; canal: string } | null;
  spotify: ResultadoSpotify | null;
  avisos: string[];
};

function motivo(e: unknown, padrao: string): string {
  if (e instanceof HttpError) {
    if (e.codigo === "SPOTIFY_NAO_CONFIGURADO") return "Spotify não está configurado (Configurações → Spotify)";
    return e.message;
  }
  return padrao;
}

export async function buscarTudo(
  ctx: Contexto,
  dados: { titulo: string; artista?: string },
): Promise<ResultadoTudo> {
  exigir(podeCadastrarMusica(ctx), "Só quem pode editar louvores pode buscar letras, cifras e links.");
  const titulo = dados.titulo.trim();
  const artista = (dados.artista ?? "").trim();
  if (!titulo) throw new HttpError(400, "Informe o título do louvor para buscar.");

  const avisos: string[] = [];
  const [c, y, s] = await Promise.allSettled([
    buscarCifraOnline(ctx, { titulo, artista }),
    buscarYoutubeMusica({ titulo, artista }),
    buscarSpotifyMusica(ctx, { titulo, artista }),
  ]);

  let cifra: ResultadoTudo["cifra"] = null;
  if (c.status === "fulfilled") {
    const r = c.value;
    cifra = { ...r, letra: r.cifra ? separarLetraECifra(r.cifra).letra : undefined };
  } else {
    avisos.push(`Cifra: ${motivo(c.reason, "não foi possível buscar agora")}`);
  }

  // Letra independente da cifra: sem letra na cifra, tenta o Vagalume.
  let letra: ResultadoTudo["letra"] = null;
  if (cifra?.letra?.trim()) {
    letra = { letra: cifra.letra, fonte: cifra.fonte ?? "cifra" };
  } else if (artista) {
    const doVagalume = await letraNoVagalume(titulo, artista);
    if (doVagalume) letra = { letra: doVagalume.letra, fonte: "Busca automática (Vagalume)" };
  }
  if (!letra) avisos.push(`Letra: não encontrei em Vagalume/lyrics.ovh/cifras.com.br${artista ? ` para “${titulo}” de ${artista}` : ""}`);

  const youtube = y.status === "fulfilled" ? y.value : null;
  if (!youtube) avisos.push(`YouTube: ${y.status === "rejected" ? motivo(y.reason, "não foi possível buscar agora") : "nada compatível com o título"}`);

  const spotify = s.status === "fulfilled" ? s.value : null;
  if (!spotify) avisos.push(`Spotify: ${s.status === "rejected" ? motivo(s.reason, "não foi possível buscar agora") : "nada compatível com o título"}`);

  return { cifra, letra, youtube, spotify, avisos };
}
