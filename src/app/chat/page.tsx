"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { fetchApi } from "@/lib/api-client";
import { botao, campo, cartao, selo, rotuloPapel, comBase } from "@/lib/ui";

type Msg = {
  id: string;
  conteudo: string;
  criadoEm: string;
  autorId: string;
  autor: { id: string; nome: string; papelGlobal: string; foto?: string | null };
};

export default function ChatInternoPage() {
  const [mensagens, setMensagens] = useState<Msg[]>([]);
  const [euId, setEuId] = useState("");
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [carregando, setCarregando] = useState(true);
  const fimRef = useRef<HTMLDivElement>(null);

  async function carregar() {
    const r = await fetchApi("/api/chat");
    if (r.status === 401) { window.location.href = comBase("/login"); return; }
    if (r.ok) {
      const j = await r.json();
      setMensagens(j.mensagens ?? []);
      setEuId(j.euId ?? "");
    }
    setCarregando(false);
  }

  useEffect(() => {
    void carregar();
    const id = setInterval(() => { void carregar(); }, 8000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    fimRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [mensagens.length]);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    const conteudo = texto.trim();
    if (!conteudo || enviando) return;
    setEnviando(true);
    setTexto("");
    await fetchApi("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ conteudo }),
    });
    await carregar();
    setEnviando(false);
  }

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-4 sm:p-6">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-bold text-indigo-900">Chat da equipe</h1>
        <Link href={comBase("/")} className="text-sm text-indigo-700 underline">Início</Link>
      </div>

      <section className={`${cartao} flex h-[60vh] flex-col overflow-hidden p-0`}>
        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {carregando ? (
            <p className="text-sm text-gray-500">Carregando mensagens…</p>
          ) : mensagens.length === 0 ? (
            <p className="text-sm text-gray-500">Nenhuma mensagem ainda. Comece a conversa!</p>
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
                        <span className={`${selo} bg-indigo-50 text-[10px]`}>{rotuloPapel(m.autor.papelGlobal)}</span>
                      </p>
                    )}
                    <p className="whitespace-pre-wrap break-words">{m.conteudo}</p>
                    <p className={`mt-1 text-right text-[10px] ${minha ? "text-blue-200" : "text-gray-400"}`}>{hora}</p>
                  </div>
                </div>
              );
            })
          )}
          <div ref={fimRef} />
        </div>

        <form onSubmit={(e) => void enviar(e)} className="flex gap-2 border-t border-gray-200 p-3">
          <input className={campo} placeholder="Digite sua mensagem…" value={texto}
            onChange={(e) => setTexto(e.target.value)} maxLength={1000} />
          <button type="submit" className={botao} disabled={enviando || !texto.trim()}>
            {enviando ? "…" : "Enviar"}
          </button>
        </form>
      </section>
    </main>
  );
}
