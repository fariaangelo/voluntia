"use client";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { fetchApi } from "@/lib/api-client";
import { botao, campo, cartao, selo, rotuloPapel, comBase } from "@/lib/ui";

type Pessoa = { id: string; nome: string; papelGlobal: string; tipoNome?: string | null; foto?: string | null };
type Msg = {
  id: string;
  conteudo: string;
  criadoEm: string;
  autorId: string;
  destinatarioId?: string | null;
  mencoes?: string[];
  autor: Pessoa;
};

function iniciais(nome: string) {
  return nome.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase();
}

function ChatConteudo() {
  const searchParams = useSearchParams();
  const comParam = searchParams.get("com") ?? "";
  const [canal, setCanal] = useState<string>(comParam || "GERAL");
  const [usuarios, setUsuarios] = useState<Pessoa[]>([]);
  const [contato, setContato] = useState<Pessoa | null>(null);
  const [mensagens, setMensagens] = useState<Msg[]>([]);
  const [euId, setEuId] = useState("");
  const [texto, setTexto] = useState("");
  const [mencoes, setMencoes] = useState<string[]>([]);
  const [busca, setBusca] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const fimRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (comParam) setCanal(comParam);
  }, [comParam]);

  async function carregar(canalAlvo: string = canal) {
    const url = canalAlvo === "GERAL" ? "/api/chat" : `/api/chat?com=${encodeURIComponent(canalAlvo)}`;
    const r = await fetchApi(url);
    if (r.status === 401) { window.location.href = comBase("/login"); return; }
    if (r.ok) {
      const j = await r.json();
      setMensagens(j.mensagens ?? []);
      setEuId(j.euId ?? "");
      setUsuarios(j.usuarios ?? []);
      setContato(j.contato ?? null);
      setErro((atual) => (atual.startsWith("Contato") ? "" : atual));
    } else if (r.status === 404) {
      setMensagens([]);
      setErro("Contato não encontrado. Volte ao canal geral para escolher outra pessoa.");
    }
    setCarregando(false);
  }

  useEffect(() => {
    setCarregando(true);
    setMensagens([]);
    setContato(null);
    void carregar(canal);
    const id = setInterval(() => {
      if (document.visibilityState === "visible") void carregar(canal);
    }, 8000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canal]);

  useEffect(() => {
    fimRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [mensagens.length, canal]);

  const contatosFiltrados = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    if (!termo) return usuarios;
    return usuarios.filter((u) => u.nome.toLowerCase().includes(termo));
  }, [usuarios, busca]);

  const nomePessoa = (id: string) =>
    usuarios.find((u) => u.id === id)?.nome ?? (contato?.id === id ? contato.nome : "Membro");

  function selecionarCanal(destino: string) {
    setCanal(destino);
    setTexto("");
    setMencoes([]);
    setErro("");
    if (typeof window !== "undefined") {
      window.history.replaceState(null, "", comBase(destino === "GERAL" ? "/chat" : `/chat?com=${encodeURIComponent(destino)}`));
    }
  }

  function adicionarMencao(id: string) {
    if (!id || mencoes.includes(id)) return;
    const u = usuarios.find((x) => x.id === id);
    if (!u) return;
    setMencoes((atual) => [...atual, id]);
    setTexto((atual) => {
      const trecho = `@${u.nome}`;
      if (atual.includes(trecho)) return atual;
      return atual.trim() ? `${atual.trimEnd()} ${trecho} ` : `${trecho} `;
    });
  }

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    const conteudo = texto.trim();
    if (!conteudo || enviando) return;
    setEnviando(true);
    setErro("");
    const corpo = canal === "GERAL"
      ? { conteudo, mencoes }
      : { conteudo, destinatarioId: canal };
    const r = await fetchApi("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(corpo),
    });
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      setErro(j.erro ?? "Não foi possível enviar a mensagem.");
    } else {
      setTexto("");
      setMencoes([]);
      await carregar(canal);
    }
    setEnviando(false);
  }

  const tituloCanal = canal === "GERAL" ? "Canal geral" : contato?.nome ?? nomePessoa(canal);
  const pessoaCanal = canal === "GERAL" ? null : contato ?? usuarios.find((u) => u.id === canal) ?? null;
  const papelCanal = pessoaCanal ? rotuloPapel(pessoaCanal.papelGlobal, pessoaCanal.tipoNome) : null;

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-4 p-4 sm:p-6">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-bold text-indigo-900">Chat da equipe</h1>
        <Link href={comBase("/")} className="text-sm text-indigo-700 underline">Início</Link>
      </div>

      <section className="grid gap-4 md:grid-cols-[18rem_1fr]">
        <aside className={`${cartao} flex min-w-0 flex-col gap-3 p-3`}>
          <div>
            <h2 className="text-sm font-bold text-indigo-900">Conversas</h2>
            <p className="mt-0.5 text-xs text-gray-500">O canal geral é visto por toda a igreja. Escolha um membro para conversar em particular.</p>
          </div>
          <button
            type="button"
            onClick={() => selecionarCanal("GERAL")}
            aria-current={canal === "GERAL" ? "true" : undefined}
            className={`flex items-center justify-between rounded-xl border px-3 py-2 text-left text-sm font-semibold transition ${
              canal === "GERAL" ? "border-indigo-300 bg-indigo-50 text-indigo-900" : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
            }`}
          >
            <span>Canal geral</span>
            <span className="text-[10px] font-normal text-gray-500">todos</span>
          </button>
          <input
            className={`${campo} min-h-9 py-2 text-sm`}
            placeholder="Buscar membro…"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            aria-label="Buscar membro para conversar"
          />
          <div className="max-h-56 space-y-1 overflow-y-auto pr-1 md:max-h-[52vh]">
            {contatosFiltrados.length === 0 ? (
              <p className="px-1 py-2 text-sm text-gray-500">Nenhum membro encontrado.</p>
            ) : contatosFiltrados.map((u) => {
              const ativo = canal === u.id;
              return (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => selecionarCanal(u.id)}
                  aria-current={ativo ? "true" : undefined}
                  className={`flex w-full items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition ${
                    ativo ? "border-indigo-300 bg-indigo-50" : "border-transparent hover:bg-gray-50"
                  }`}
                >
                  <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                    ativo ? "bg-indigo-700 text-white" : "bg-indigo-100 text-indigo-800"
                  }`} aria-hidden>
                    {iniciais(u.nome) || "?"}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-gray-900">{u.nome}</span>
                    <span className="block text-[11px] text-gray-500">{rotuloPapel(u.papelGlobal, u.tipoNome)}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </aside>

        <section className={`${cartao} flex h-[68vh] min-h-[26rem] min-w-0 flex-col overflow-hidden p-0`}>
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 px-4 py-3">
            <div className="min-w-0">
              <h2 className="flex flex-wrap items-center gap-2 font-bold text-indigo-900">
                <span className="min-w-0 break-words">{tituloCanal}</span>
                {canal !== "GERAL" && (
                  <span className={`${selo} bg-indigo-50 text-[10px] text-indigo-700`}>privado</span>
                )}
                {papelCanal && (
                  <span className={`${selo} bg-gray-100 text-[10px] text-gray-600`}>{papelCanal}</span>
                )}
              </h2>
              <p className="text-xs text-gray-500">
                {canal === "GERAL" ? "Mensagens visíveis para todos os membros da igreja." : "Somente você e esta pessoa veem estas mensagens."}
              </p>
            </div>
            {canal !== "GERAL" && (
              <button type="button" className="text-xs font-semibold text-indigo-700 underline" onClick={() => selecionarCanal("GERAL")}>
                Voltar ao geral
              </button>
            )}
          </header>

          <div className="flex-1 space-y-3 overflow-y-auto p-4">
            {erro && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">{erro}</p>}
            {carregando ? (
              <p className="text-sm text-gray-500">Carregando mensagens…</p>
            ) : mensagens.length === 0 ? (
              <p className="text-sm text-gray-500">
                {canal === "GERAL" ? "Nenhuma mensagem ainda. Comece a conversa!" : "Nenhuma mensagem nesta conversa. Diga um oi!"}
              </p>
            ) : (
              mensagens.map((m) => {
                const minha = m.autorId === euId;
                const hora = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" }).format(new Date(m.criadoEm));
                return (
                  <div key={m.id} className={`flex flex-col ${minha ? "items-end" : "items-start"}`}>
                    <div className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm ${minha ? "bg-[#0B2545] text-white" : "bg-gray-100 text-gray-900"}`}>
                      {!minha && (
                        <p className="mb-0.5 flex items-center gap-1.5 text-xs font-semibold text-indigo-700">
                          <span>{m.autor.nome}</span>
                          <span className={`${selo} bg-indigo-50 text-[10px]`}>{rotuloPapel(m.autor.papelGlobal, m.autor.tipoNome)}</span>
                        </p>
                      )}
                      <p className="whitespace-pre-wrap break-words">{m.conteudo}</p>
                      {!!m.mencoes?.length && (
                        <p className={`mt-1 text-[10px] ${minha ? "text-blue-200" : "text-gray-500"}`}>
                          Marcou: {m.mencoes.map(nomePessoa).join(", ")}
                        </p>
                      )}
                      <p className={`mt-1 text-right text-[10px] ${minha ? "text-blue-200" : "text-gray-400"}`}>{hora}</p>
                    </div>
                  </div>
                );
              })
            )}
            <div ref={fimRef} />
          </div>

          <form onSubmit={(e) => void enviar(e)} className="border-t border-gray-200">
            {canal === "GERAL" && (
              <div className="space-y-1.5 px-3 pt-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor="chat-mencao" className="text-xs font-semibold text-gray-600">Marcar membro:</label>
                  <select
                    id="chat-mencao"
                    className="min-h-9 max-w-full rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm shadow-sm"
                    value=""
                    onChange={(e) => adicionarMencao(e.target.value)}
                  >
                    <option value="">Escolher membro…</option>
                    {usuarios.filter((u) => !mencoes.includes(u.id)).map((u) => (
                      <option key={u.id} value={u.id}>{u.nome}</option>
                    ))}
                  </select>
                  <span className="text-[11px] text-gray-500">Quem for marcado recebe aviso no app e e-mail.</span>
                </div>
                {mencoes.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {mencoes.map((id) => (
                      <span key={id} className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-800">
                        @{nomePessoa(id)}
                        <button
                          type="button"
                          onClick={() => setMencoes((atual) => atual.filter((x) => x !== id))}
                          aria-label={`Remover marcação de ${nomePessoa(id)}`}
                          className="ml-0.5 text-indigo-500 hover:text-indigo-900"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
            <div className="flex flex-col gap-2 p-3 sm:flex-row">
              <input
                className={campo}
                placeholder={canal === "GERAL" ? "Digite sua mensagem para a equipe…" : `Mensagem para ${tituloCanal}…`}
                value={texto}
                onChange={(e) => setTexto(e.target.value)}
                maxLength={1000}
              />
              <button type="submit" className={botao} disabled={enviando || !texto.trim()}>
                {enviando ? "…" : "Enviar"}
              </button>
            </div>
          </form>
        </section>
      </section>
    </main>
  );
}

export default function ChatInternoPage() {
  return (
    <Suspense fallback={<main className="mx-auto w-full max-w-6xl p-6 text-sm text-gray-500">Carregando chat…</main>}>
      <ChatConteudo />
    </Suspense>
  );
}
