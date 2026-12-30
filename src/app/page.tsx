"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { fetchApi } from "@/lib/api-client";
import { cartao, selo, rotuloPapel, ehGestorPapel, comBase } from "@/lib/ui";
import AvisoConfirmacao from "./AvisoConfirmacao";

type Usuario = {
  nome: string; email: string; papelGlobal: string; tipoNome?: string | null; acessoTotal?: boolean; deveTrocarSenha?: boolean;
  grupos?: Record<string, string>; areas?: Record<string, string>;
  acessos?: string[];    // recursos que a matriz libera para este usuário
  bloqueados?: string[]; // recursos que o admin desligou para o papel dele
};
type Aniversariante = { nome: string; dia: number; idade: number };

export default function Home() {
  const [usuario, setUsuario] = useState<Usuario | null | undefined>(undefined);
  const [aniversariantes, setAniversariantes] = useState<Aniversariante[]>([]);

  useEffect(() => {
    // Instalação nova (nenhuma igreja cadastrada): direto para o cadastro da igreja.
    fetchApi("/api/setup").then(async (r) => {
      if (r.ok && (await r.json()).precisaSetup) window.location.href = comBase("/setup");
    }).catch(() => {});
    fetchApi("/api/auth/me").then(async (r) => setUsuario(r.ok ? (await r.json()).usuario : null));
    // Aniversariantes do mês (seção some se ninguém faz aniversário este mês).
    fetchApi("/api/aniversariantes")
      .then(async (r) => { if (r.ok) setAniversariantes((await r.json()).aniversariantes ?? []); })
      .catch(() => {});
  }, []);

  // Matriz de permissões: cada atalho aparece só se o recurso está liberado ao usuário.
  const acessos = usuario?.acessos ?? [];
  const bloqueados = usuario?.bloqueados ?? [];
  const tem = (recurso: string) => acessos.includes(recurso);
  // Líder de grupo e coordenador abrem /config para ver as funções e grupos do seu escopo.
  const ehLider = !!usuario && (
    usuario.papelGlobal === "PASTOR" || usuario.papelGlobal === "LIDER_LOUVOR"
    || Object.values(usuario.grupos ?? {}).includes("LIDER")
    || Object.values(usuario.areas ?? {}).includes("COORDENADOR")
  );
  const podeConfig = tem("config") || (ehLider && !bloqueados.includes("config"));

  const temLouvores = tem("louvores");
  const itens = [
    { href: "/escalas", titulo: "Escalas", desc: "Cultos do mês, quem está escalado e suas confirmações.", icone: "voluntia-escalas.png" },
    { href: "/minhas-escalas", titulo: "Minhas escalas", desc: "Seus próximos cultos e os louvores de cada um, para ensaiar.", icone: "voluntia-minhas-escalas.png" },
    ...(temLouvores ? [{ href: "/musicas", titulo: "Louvores", desc: "Repertório, cifras, letras, tom e links dos louvores.", icone: "voluntia-louvores.png" }] : []),
    ...(tem("mais-usadas")
      ? [{ href: "/mais-usadas", titulo: "Louvores mais utilizados", desc: "Ranking dos louvores mais usados nos cultos.", icone: "voluntia-mais-usadas.png" }]
      : []),
    { href: "/indisponibilidades", titulo: "Minhas indisponibilidades", desc: "Férias e ausências: nesses dias você não é escalado.", icone: "voluntia-indisponibilidades.png" },
    { href: "/chat", titulo: "Chat da equipe", desc: "Converse com os membros e líderes da igreja.", icone: "voluntia-ministerios.png" },
    { href: "/carteirinha", titulo: "Carteirinha", desc: "Carteirinha digital com QR para conferência.", icone: "voluntia-carteirinha.png" },
    ...(tem("membros")
      ? [{ href: "/membros", titulo: "Membros", desc: "Cadastrar pessoas, convites e acessos ao aplicativo.", icone: "voluntia-ministerios.png" }]
      : []),
    ...(tem("escola-biblica")
      ? [{ href: "/escola-biblica", titulo: "Escola Bíblica", desc: "Alunos, presença e notas das aulas.", icone: "voluntia-escola-biblica.png" }]
      : []),
    ...(podeConfig
      ? [{ href: "/config", titulo: "Configurações", desc: ehGestorPapel(usuario?.papelGlobal ?? "", usuario?.acessoTotal) ? "Cultos, ministérios, funções, grupos e pessoas." : "Suas funções, grupos que você lidera e escalas de louvor.", icone: "voluntia-configuracoes.png" }]
      : []),
  ];

  const nomeMes = new Intl.DateTimeFormat("pt-BR", { month: "long" }).format(new Date());
  const nomeMesCap = nomeMes.charAt(0).toUpperCase() + nomeMes.slice(1);

  return (
    <main className="mx-auto w-full max-w-6xl space-y-5 p-4 sm:p-6">
      {usuario === undefined && (
        <div className="space-y-4" aria-busy="true" aria-label="Carregando painel">
          <div className="h-6 w-48 animate-pulse rounded-md bg-gray-200" />
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div key={idx} className={`${cartao} flex flex-col gap-2 p-3 sm:flex-row sm:items-start sm:gap-3 sm:p-4`}>
                <div className="h-10 w-10 shrink-0 animate-pulse rounded-xl bg-gray-200 sm:h-12 sm:w-12" />
                <div className="w-full space-y-2">
                  <div className="h-4 w-24 animate-pulse rounded bg-gray-200" />
                  <div className="hidden h-3 w-full animate-pulse rounded bg-gray-100 sm:block" />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {usuario === null && (
        <>
          <section className="overflow-hidden rounded-3xl border-l-8 border-amber-400 bg-indigo-900 px-5 py-8 text-white shadow-md sm:px-8 sm:py-10">
            <span className="inline-block rounded-full bg-white/15 px-3 py-1 text-xs font-semibold uppercase tracking-wide">
              Organização da igreja
            </span>
            <h1 className="hero-titulo mt-3 max-w-2xl text-2xl font-bold leading-tight sm:text-3xl">
              Escalas, louvores e Escola Bíblica da igreja em um só lugar.
            </h1>
            <p className="mt-3 max-w-2xl text-blue-100">
              Confirme presença nos cultos, ensaie os louvores com letra e cifra, acompanhe os alunos da
              Escola Bíblica e use sua carteirinha digital — direto do celular.
            </p>
            <Link href={comBase("/login")}
              className="mt-5 inline-block rounded-lg bg-white px-5 py-2.5 font-semibold text-indigo-700 shadow-sm transition hover:bg-indigo-50">
              Entrar no app
            </Link>
            <p className="mt-3 text-xs text-blue-200">Acesso restrito aos membros e à equipe da igreja.</p>
          </section>
        </>
      )}

      {usuario && (
        <>
          <p className="flex flex-wrap items-center gap-2">
            Olá, <strong>{usuario.nome}</strong>
            <span className={`${selo} bg-indigo-50 font-semibold text-indigo-700`}>
              {rotuloPapel(usuario.papelGlobal, usuario.tipoNome)}
            </span>
          </p>
          {usuario.deveTrocarSenha && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 font-semibold text-amber-800">
              Você ainda está com a senha temporária.{" "}
              <Link className="underline" href={comBase("/trocar-senha")}>Trocar minha senha</Link>
            </p>
          )}
          <AvisoConfirmacao />
          {/* Celular: atalhos compactos em 2 colunas (ícone acima do título, sem descrição;
              a seta some para o título usar a largura toda e não quebrar palavra).
              Desktop (sm+): cartões na horizontal com a descrição, como antes. */}
          <nav className="grid grid-cols-2 gap-2.5 sm:gap-3" aria-label="Atalhos do aplicativo">
            {itens.map((i) => (
              <Link key={i.href} href={comBase(i.href)}
                className={`${cartao} group flex flex-col items-start gap-2 p-3 transition hover:-translate-y-0.5 hover:border-indigo-300 hover:shadow-md active:translate-y-px sm:flex-row sm:items-start sm:gap-3 sm:p-4`}>
                <img src={comBase(`/icons/${i.icone}`)} alt="" className="h-10 w-10 shrink-0 rounded-xl sm:h-12 sm:w-12" />
                <span className="w-full min-w-0 flex-1">
                  <span className="flex items-start justify-between gap-1 text-sm font-bold leading-snug text-indigo-900 sm:text-base">
                    <span className="min-w-0 break-words">{i.titulo}</span>
                    <span aria-hidden className="hidden shrink-0 text-base text-indigo-400 transition group-hover:translate-x-1 sm:inline sm:text-lg">→</span>
                  </span>
                  <span className="mt-1 hidden text-sm font-normal text-gray-600 sm:block">{i.desc}</span>
                </span>
              </Link>
            ))}
          </nav>

          {/* Aniversariantes do mês (some se vazio): relação simples, sem mensagem automática. */}
          {tem("aniversariantes") && aniversariantes.length > 0 && (
            <section className={`${cartao} space-y-2`} aria-label="Aniversariantes do mês">
              <h2 className="text-lg font-bold text-indigo-900">🎂 Aniversariantes de {nomeMesCap}</h2>
              <ul className="grid gap-2 sm:grid-cols-2">
                {aniversariantes.map((a) => (
                  <li key={`${a.nome}-${a.dia}`}
                    className="flex items-center justify-between gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm">
                    <span className="min-w-0 truncate font-semibold text-indigo-900">{a.nome}</span>
                    <span className="shrink-0 text-gray-600">
                      {String(a.dia).padStart(2, "0")} de {nomeMes}{a.idade >= 0 ? ` · ${a.idade} anos` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </main>
  );
}
