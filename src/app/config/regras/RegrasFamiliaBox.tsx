"use client";
import { useEffect, useState } from "react";
import { fetchApi } from "@/lib/api-client";
import { botao, botaoSecundario, campo, selo } from "@/lib/ui";

type Usuario = { id: string; nome: string };
type Regra = { id: string; usuarioAId: string; usuarioBId: string; tipo: "SEMPRE_JUNTOS" | "NUNCA_JUNTOS" };

export default function RegrasFamiliaBox({ usuarios }: { usuarios: Usuario[] }) {
  const [regras, setRegras] = useState<Regra[]>([]);
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [tipo, setTipo] = useState<"SEMPRE_JUNTOS" | "NUNCA_JUNTOS">("NUNCA_JUNTOS");
  const [erro, setErro] = useState("");

  async function carregar() {
    const r = await fetchApi("/api/regras-familia");
    if (r.ok) setRegras((await r.json()).regras ?? []);
  }
  useEffect(() => { void carregar(); }, []);

  const nome = (id: string) => usuarios.find((u) => u.id === id)?.nome ?? "Membro";

  async function adicionar() {
    setErro("");
    if (!a || !b || a === b) { setErro("Selecione duas pessoas diferentes."); return; }
    const r = await fetchApi("/api/regras-familia", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ usuarioAId: a, usuarioBId: b, tipo }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setErro(j.erro ?? "Erro ao salvar."); return; }
    setA(""); setB("");
    void carregar();
  }

  async function remover(id: string) {
    await fetchApi(`/api/regras-familia?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    void carregar();
  }

  return (
    <div className="space-y-3">
      {erro && <p className="text-sm font-semibold text-red-600">{erro}</p>}
      <div className="grid gap-2 sm:grid-cols-4">
        <select className={campo} value={a} onChange={(e) => setA(e.target.value)} aria-label="Primeiro membro">
          <option value="">1º membro…</option>
          {usuarios.map((u) => <option key={u.id} value={u.id}>{u.nome}</option>)}
        </select>
        <select className={campo} value={b} onChange={(e) => setB(e.target.value)} aria-label="Segundo membro">
          <option value="">2º membro…</option>
          {usuarios.map((u) => <option key={u.id} value={u.id}>{u.nome}</option>)}
        </select>
        <select className={campo} value={tipo} onChange={(e) => setTipo(e.target.value as "SEMPRE_JUNTOS" | "NUNCA_JUNTOS")} aria-label="Tipo de regra">
          <option value="NUNCA_JUNTOS">Nunca no mesmo culto</option>
          <option value="SEMPRE_JUNTOS">Sempre juntos</option>
        </select>
        <button type="button" className={botao} onClick={() => void adicionar()}>Adicionar regra</button>
      </div>

      {regras.length === 0 ? (
        <p className="text-sm text-gray-500">Nenhuma regra de família cadastrada.</p>
      ) : (
        <ul className="space-y-2">
          {regras.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-200 px-3 py-2 text-sm">
              <span className="flex flex-wrap items-center gap-2">
                <strong>{nome(r.usuarioAId)}</strong> e <strong>{nome(r.usuarioBId)}</strong>
                <span className={`${selo} ${r.tipo === "SEMPRE_JUNTOS" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>
                  {r.tipo === "SEMPRE_JUNTOS" ? "Sempre juntos" : "Nunca no mesmo culto"}
                </span>
              </span>
              <button type="button" className={`${botaoSecundario} py-1 text-xs text-red-600`} onClick={() => void remover(r.id)}>
                Remover
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
