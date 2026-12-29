"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ehGestorPapel, comBase, BASE_PATH } from "@/lib/ui";
import { fetchApi, postJson } from "@/lib/api-client";
import { limparCacheOffline } from "@/lib/offline";

type Perfil = {
  nome?: string; gestor: boolean; liderOuCoordenador: boolean;
  acessos?: string[]; bloqueados?: string[];
} | null;
type Igreja = { nome: string; temLogo: boolean } | null;
type Notificacao = {
  id: string; titulo: string; mensagem: string; link?: string | null; lida: boolean; criadaEm: string;
};

const icone = {
  className: "h-6 w-6",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  viewBox: "0 0 24 24",
  "aria-hidden": true,
} as const;

function IconeMenu() {
  return <svg {...icone}><path strokeLinecap="round" d="M4 7h16M4 12h16M4 17h16" /></svg>;
}
function IconeSol() {
  return (
    <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
      <circle cx="12" cy="12" r="4" />
      <path strokeLinecap="round" d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </svg>
  );
}
function IconeLua() {
  return (
    <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </svg>
  );
}
function IconeSino() {
  return (
    <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M15 17h5l-1.4-1.4A2 2 0 0 1 18 14.2V11a6 6 0 0 0-12 0v3.2c0 .5-.2 1-.6 1.4L4 17h5m6 0a3 3 0 1 1-6 0m6 0H9" />
    </svg>
  );
}

// Cabeçalho do app. No mobile: barra compacta (logo + tema + avatar) e navegação
// inferior fixa com os 4 destinos principais; o avatar abre o menu lateral com
// todos os itens. No desktop, os mesmos itens aparecem em pills abaixo do logo.
export default function MenuPrincipal({ igreja, nome }: { igreja: Igreja; nome: string }) {
  const pathnameRaw = usePathname();
  // usePathname pode vir com o subcaminho do deploy (/escala); normaliza para comparar com as rotas.
  const pathname = BASE_PATH && pathnameRaw.startsWith(`${BASE_PATH}/`)
    ? pathnameRaw.slice(BASE_PATH.length) || "/"
    : pathnameRaw;
  const [perfil, setPerfil] = useState<Perfil>(null);
  const [bloqueado, setBloqueado] = useState(false);
  const [escuro, setEscuro] = useState(false);
  const [saindo, setSaindo] = useState(false);
  const [menuAberto, setMenuAberto] = useState(false);
  const [carregado, setCarregado] = useState(false);
  const [notificacoes, setNotificacoes] = useState<Notificacao[]>([]);
  const [notifAbertas, setNotifAbertas] = useState(false);

  useEffect(() => {
    setEscuro(document.documentElement.classList.contains("dark"));
    fetchApi("/api/auth/me")
      .then(async (r) => {
        if (!r.ok) return;
        const j = await r.json();
        const u = j.usuario;
        if (!u) return;
        if (u.deveTrocarSenha) { setBloqueado(true); return; }
        setPerfil({
          nome: u.nome ?? "",
          gestor: ehGestorPapel(u.papelGlobal ?? "", u.acessoTotal),
          liderOuCoordenador:
            u.papelGlobal === "PASTOR" || u.papelGlobal === "LIDER_LOUVOR" ||
            Object.values(u.grupos ?? {}).includes("LIDER") ||
            Object.values(u.areas ?? {}).includes("COORDENADOR"),
          acessos: u.acessos ?? [],
          bloqueados: u.bloqueados ?? [],
        });
      })
      .catch(() => {})
      .finally(() => setCarregado(true));
  }, []);

  useEffect(() => {
    if (!menuAberto) return;
    const aoTeclar = (e: KeyboardEvent) => { if (e.key === "Escape") setMenuAberto(false); };
    document.addEventListener("keydown", aoTeclar);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", aoTeclar);
      document.body.style.overflow = "";
    };
  }, [menuAberto]);

  // Avisos no app (escalas etc.): carrega ao entrar e atualiza a cada minuto/ao voltar o foco.
  useEffect(() => {
    if (!perfil || bloqueado) return;
    let ativo = true;
    const carregar = async () => {
      try {
        const r = await fetchApi("/api/notificacoes");
        if (!r.ok) return;
        const j = await r.json();
        if (ativo) setNotificacoes(j.notificacoes ?? []);
      } catch { /* sem conexão: mantém a lista atual */ }
    };
    void carregar();
    const timer = setInterval(() => { if (document.visibilityState === "visible") void carregar(); }, 60_000);
    window.addEventListener("focus", carregar);
    return () => {
      ativo = false;
      clearInterval(timer);
      window.removeEventListener("focus", carregar);
    };
  }, [perfil, bloqueado]);

  async function marcarNotificacao(id: string) {
    await postJson("/api/notificacoes", { id }).catch(() => {});
    setNotificacoes((atual) => atual.map((n) => (n.id === id ? { ...n, lida: true } : n)));
  }
  async function marcarTodasNotificacoes() {
    await postJson("/api/notificacoes", { todas: true }).catch(() => {});
    setNotificacoes((atual) => atual.map((n) => ({ ...n, lida: true })));
  }

  function alternarTema() {
    const novo = !escuro;
    setEscuro(novo);
    document.documentElement.classList.toggle("dark", novo);
    try { localStorage.setItem("tema", novo ? "escuro" : "claro"); } catch { /* sem localStorage */ }
  }

  async function sair() {
    setSaindo(true);
    try { await postJson("/api/auth/logout", {}); } catch { /* segue para o login mesmo assim */ }
    await limparCacheOffline();
    window.location.href = comBase("/login");
  }

  // Telas sem menu (login, convite, troca de senha) e quem está com senha temporária.
  const semMenu = bloqueado
    || pathname.startsWith("/login") || pathname.startsWith("/setup")
    || pathname.startsWith("/trocar-senha") || pathname.startsWith("/convite/")
    || pathname.startsWith("/convite-aberto/") || pathname.startsWith("/redefinir-senha");

  const ativo = (href: string) =>
    href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);

  // Matriz de permissões: o item aparece só se o recurso está liberado ao usuário.
  const tem = (recurso: string) => (perfil?.acessos ?? []).includes(recurso);
  const recursoBloqueado = (recurso: string) => (perfil?.bloqueados ?? []).includes(recurso);
  const principais = [
    { href: "/", texto: "Início", icone: "voluntia-icone-192.png" },
    { href: "/escalas", texto: "Escalas", icone: "voluntia-escalas.png" },
    { href: "/minhas-escalas", texto: "Minhas escalas", icone: "voluntia-minhas-escalas.png" },
    ...(tem("louvores") ? [{ href: "/musicas", texto: "Louvores", icone: "voluntia-louvores.png" }] : []),
  ];
  // /config também é onde líder e coordenador veem os seus grupos e funções.
  const podeConfig = tem("config") || (!!perfil?.liderOuCoordenador && !recursoBloqueado("config"));
  const secundarios = [
    ...(tem("mais-usadas") ? [{ href: "/mais-usadas", texto: "Mais utilizadas" }] : []),
    { href: "/indisponibilidades", texto: "Indisponibilidades" },
    { href: "/perfil", texto: "Meu perfil" },
    ...(tem("membros") ? [{ href: "/membros", texto: "Membros" }] : []),
    ...(podeConfig ? [{ href: "/config", texto: "Configurações" }] : []),
  ];
  const iniciais = (perfil?.nome ?? "")
    .trim().split(/\s+/).filter(Boolean)
    .slice(0, 2).map((p) => p[0]).join("").toUpperCase();
  const naoLidas = notificacoes.filter((n) => !n.lida).length;

  const linkDrawer = (href: string, texto: string) => (
    <Link key={href} href={comBase(href)} onClick={() => setMenuAberto(false)}
      aria-current={ativo(href) ? "page" : undefined}
      className="menu-link flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold transition active:translate-y-px">
      {texto}
    </Link>
  );

  return (
    <>
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center gap-2 px-3 sm:gap-3 sm:px-4">
        <Link href={comBase("/")} className="flex min-w-0 flex-1 items-center gap-2 font-bold sm:gap-3">
          {igreja?.temLogo && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={comBase("/api/logo")} alt="" className="h-10 w-auto max-w-24 shrink-0 rounded-lg bg-white p-1 object-contain sm:max-w-36" />
          )}
          <span className="truncate text-sm sm:text-base" title={igreja?.nome ?? nome}>{igreja?.nome ?? nome}</span>
        </Link>
        {carregado && perfil && !semMenu && (
          <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button onClick={() => setNotifAbertas((v) => !v)} aria-expanded={notifAbertas}
              aria-label={naoLidas > 0 ? `Notificações (${naoLidas} não lidas)` : "Notificações"}
              className="relative flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full bg-white/15 p-2 text-white transition hover:bg-white/25 active:translate-y-px">
              <IconeSino />
              {naoLidas > 0 && (
                <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold leading-none text-white">
                  {naoLidas > 99 ? "99+" : naoLidas}
                </span>
              )}
            </button>
            <button onClick={alternarTema}
              className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full bg-white/15 p-2 text-white transition hover:bg-white/25 active:translate-y-px"
              title={escuro ? "Tema claro" : "Tema escuro"}
              aria-label={escuro ? "Usar tema claro" : "Usar tema escuro"}>
              {escuro ? <IconeSol /> : <IconeLua />}
            </button>
            <button onClick={() => setMenuAberto(true)} aria-expanded={menuAberto} aria-label="Abrir menu"
              className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full bg-white/15 p-2 text-sm font-bold text-white transition hover:bg-white/25 active:translate-y-px">
              {iniciais ? <span aria-hidden>{iniciais}</span> : <IconeMenu />}
            </button>
          </div>
        )}
      </div>

      {notifAbertas && carregado && perfil && !semMenu && (
        <div className="fixed inset-0 z-40" onClick={() => setNotifAbertas(false)}>
          <div className="menu-lateral absolute right-3 top-16 z-50 max-h-[70vh] w-[min(22rem,calc(100vw-1.5rem))] overflow-y-auto rounded-2xl border border-white/20 p-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-2">
              <strong className="menu-titulo text-sm">Notificações</strong>
              {naoLidas > 0 && (
                <button type="button" onClick={() => void marcarTodasNotificacoes()}
                  className="text-xs font-semibold text-indigo-600 underline">
                  Marcar todas como lidas
                </button>
              )}
            </div>
            {notificacoes.length === 0 ? (
              <p className="mt-3 text-sm opacity-70">Nenhuma notificação.</p>
            ) : (
              <ul className="mt-2 space-y-1">
                {notificacoes.slice(0, 30).map((n) => {
                  const data = new Intl.DateTimeFormat("pt-BR", {
                    day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo",
                  }).format(new Date(n.criadaEm));
                  return (
                    <li key={n.id}>
                      <Link href={comBase(n.link || "/minhas-escalas")}
                        onClick={() => {
                          if (!n.lida) void marcarNotificacao(n.id);
                          setNotifAbertas(false);
                        }}
                        className={`menu-link block rounded-xl px-2 py-2 text-sm ${n.lida ? "opacity-60" : "font-semibold"}`}>
                        <span className="block leading-snug">{n.titulo}</span>
                        <span className="mt-0.5 block whitespace-pre-line text-xs font-normal opacity-80">{n.mensagem}</span>
                        <span className="mt-1 block text-[10px] font-normal opacity-60">{data}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}

      {carregado && perfil && !semMenu && (
        <>
          {/* Desktop: mesmos destinos em pills, abaixo do logo. */}
          <nav aria-label="Menu principal" className="hidden border-t border-white/20 md:block">
            <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-2 px-4 py-2">
              {principais.map((i) => (
                <Link key={i.href} href={comBase(i.href)}
                  aria-current={ativo(i.href) ? "page" : undefined}
                  className={`inline-flex min-h-11 items-center whitespace-nowrap rounded-full px-4 text-sm font-semibold transition active:translate-y-px ${
                    ativo(i.href) ? "bg-white text-indigo-900 shadow-sm" : "bg-white/15 text-white hover:bg-white/25"
                  }`}>
                  {i.texto}
                </Link>
              ))}
              {secundarios.map((i) => (
                <Link key={i.href} href={comBase(i.href)}
                  aria-current={ativo(i.href) ? "page" : undefined}
                  className={`inline-flex min-h-11 items-center whitespace-nowrap rounded-full px-4 text-sm font-semibold transition active:translate-y-px ${
                    ativo(i.href) ? "bg-white text-indigo-900 shadow-sm" : "bg-white/15 text-white hover:bg-white/25"
                  }`}>
                  {i.texto}
                </Link>
              ))}
              <button onClick={() => void sair()} disabled={saindo}
                className="ml-auto inline-flex min-h-11 items-center whitespace-nowrap rounded-full bg-white/15 px-4 text-sm font-semibold text-white transition hover:bg-rose-600/80 active:translate-y-px disabled:opacity-50">
                {saindo ? "Saindo…" : "Sair"}
              </button>
            </div>
          </nav>

          {menuAberto && (
            <div className="fixed inset-0 z-50">
              <button type="button" aria-label="Fechar menu" className="absolute inset-0 bg-black/50" onClick={() => setMenuAberto(false)} />
              <aside className="menu-lateral absolute inset-y-0 right-0 flex w-72 max-w-[85vw] flex-col shadow-2xl"
                role="dialog" aria-modal="true" aria-label="Menu lateral">
                <div className="flex items-center justify-between px-4 py-3">
                  <strong className="menu-titulo">Menu</strong>
                  <button type="button" onClick={() => setMenuAberto(false)} aria-label="Fechar menu" autoFocus
                    className="menu-link flex min-h-11 min-w-11 items-center justify-center rounded-full text-xl leading-none transition active:translate-y-px">
                    ×
                  </button>
                </div>
                <nav className="flex flex-col gap-1 overflow-y-auto p-3" aria-label="Menu lateral">
                  {principais.map((i) => linkDrawer(i.href, i.texto))}
                  <div className="menu-divisor my-2 border-t" aria-hidden />
                  {secundarios.map((i) => linkDrawer(i.href, i.texto))}
                </nav>
                <div className="menu-divisor mt-auto border-t p-3">
                  <button onClick={() => void sair()} disabled={saindo}
                    className="menu-sair flex min-h-11 w-full items-center justify-center rounded-xl px-3 text-sm font-semibold transition active:translate-y-px disabled:opacity-50">
                    {saindo ? "Saindo…" : "Sair"}
                  </button>
                </div>
              </aside>
            </div>
          )}

          {/* Mobile: navegação inferior fixa, ao alcance do polegar. */}
          <nav aria-label="Navegação principal" className="nav-inferior fixed inset-x-0 bottom-0 z-30 md:hidden print:hidden"
            style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
            <div className="mx-auto grid max-w-lg" style={{ gridTemplateColumns: `repeat(${principais.length}, minmax(0, 1fr))` }}>
              {principais.map((i) => (
                <Link key={i.href} href={comBase(i.href)}
                  aria-current={ativo(i.href) ? "page" : undefined}
                  className="flex min-h-14 flex-col items-center justify-center gap-1 px-1 py-1.5 text-[10px] font-semibold transition active:translate-y-px sm:text-[11px]">
                  <img src={comBase(`/icons/${i.icone}`)} alt=""
                    className={`h-7 w-7 rounded-[7px] ${ativo(i.href) ? "ring-2 ring-[#13C9B5]" : "opacity-80"}`} />
                  <span className="max-w-full text-center leading-tight">{i.texto}</span>
                </Link>
              ))}
            </div>
          </nav>
        </>
      )}
    </>
  );
}
