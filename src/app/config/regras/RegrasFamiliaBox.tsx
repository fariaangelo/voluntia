"use client";
import { useEffect, useState } from "react";
import { fetchApi } from "@/lib/api-client";
import { botao, botaoSecundario, campo, cartao, selo, rotulo } from "@/lib/ui";

type Usuario = { id: string; nome: string; ativo?: boolean };
type Grupo = { id: string; nome: string; tipo: "SEMPRE_JUNTOS" | "NUNCA_JUNTOS"; usuarioIds: string[] };
type Form = { id?: string; nome: string; tipo: "SEMPRE_JUNTOS" | "NUNCA_JUNTOS"; usuarioIds: string[] };

const avisoErro = "rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-semibold text-red-800";

export default function RegrasFamiliaBox({ usuarios }: { usuarios: Usuario[] }) {
  const [grupos, setGrupos] = useState<Grupo[]>([]);
  const [form, setForm] = useState<Form>();
  const [erro, setErro] = useState("");
  const [busca, setBusca] = useState("");

  async function carregar() {
    const r = await fetchApi("/api/regras-familia");
    if (r.ok) setGrupos((await r.json()).grupos ?? []);
  }
  useEffect(() => { void carregar(); }, []);

  const nome = (id: string) => usuarios.find((u) => u.id === id)?.nome ?? "Membro";
  const candidatos = form
    ? usuarios.filter((u) => {
        if (u.ativo === false && !form.usuarioIds.includes(u.id)) return false;
        const termo = busca.trim().toLowerCase();
        return !termo || u.nome.toLowerCase().includes(termo) || form.usuarioIds.includes(u.id);
      })
    : [];

  function novo() {
    setErro("");
    setBusca("");
    setForm({ nome: "", tipo: "NUNCA_JUNTOS", usuarioIds: [] });
  }
  function editar(g: Grupo) {
    setErro("");
    setBusca("");
    setForm({ id: g.id, nome: g.nome, tipo: g.tipo, usuarioIds: [...g.usuarioIds] });
  }
  function alternarPessoa(usuarioId: string, marcado: boolean) {
    if (!form) return;
    setForm({
      ...form,
      usuarioIds: marcado
        ? [...form.usuarioIds, usuarioId]
        : form.usuarioIds.filter((id) => id !== usuarioId),
    });
  }

  async function salvar() {
    if (!form) return;
    setErro("");
    if (form.nome.trim().length < 2) { setErro("Informe o nome da família."); return; }
    if (form.usuarioIds.length < 2) { setErro("Selecione pelo menos duas pessoas."); return; }
    const r = await fetchApi("/api/regras-familia", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...form, nome: form.nome.trim() }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setErro(j.erro ?? "Erro ao salvar o grupo familiar."); return; }
    setForm(undefined);
    void carregar();
  }

  async function remover(g: Grupo) {
    if (!window.confirm(`Excluir o grupo familiar "${g.nome}"?`)) return;
    await fetchApi(`/api/regras-familia?id=${encodeURIComponent(g.id)}`, { method: "DELETE" });
    void carregar();
  }

  return (
    <div className="space-y-4">
      {erro && <p role="alert" className={avisoErro}>{erro}</p>}

      {!form && (
        <button type="button" className={botao} onClick={novo}>Novo grupo familiar</button>
      )}

      {form && (
        <section className={`${cartao} space-y-3`}>
          <h3 className="font-bold text-indigo-900">{form.id ? "Editar grupo familiar" : "Novo grupo familiar"}</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className={rotulo} htmlFor="familia-nome">Nome da família</label>
              <input id="familia-nome" className={campo} placeholder="Ex.: Família Silva"
                value={form.nome} maxLength={80}
                onChange={(e) => setForm({ ...form, nome: e.target.value })} />
            </div>
            <div>
              <label className={rotulo} htmlFor="familia-tipo">Regra na escala</label>
              <select id="familia-tipo" className={campo} value={form.tipo}
                onChange={(e) => setForm({ ...form, tipo: e.target.value as Form["tipo"] })}>
                <option value="NUNCA_JUNTOS">Nunca no mesmo culto (reveza)</option>
                <option value="SEMPRE_JUNTOS">Sempre juntos no mesmo culto</option>
              </select>
            </div>
          </div>

          <fieldset>
            <legend className="font-bold">Membros da família</legend>
            <p className="text-sm text-gray-600">Marque todas as pessoas que fazem parte da família.</p>
            <input className={`${campo} mt-2`} placeholder="Buscar pessoa…" value={busca}
              onChange={(e) => setBusca(e.target.value)} aria-label="Buscar pessoa" />
            <div className="mt-2 max-h-56 space-y-1.5 overflow-y-auto rounded-xl border border-gray-200 p-2">
              {candidatos.length === 0 ? (
                <p className="text-sm text-gray-500">Nenhuma pessoa encontrada.</p>
              ) : candidatos.map((u) => (
                <label key={u.id} className="flex items-center gap-2 rounded-lg px-1 py-1 text-sm hover:bg-gray-50">
                  <input type="checkbox" className="h-4 w-4"
                    checked={form.usuarioIds.includes(u.id)}
                    onChange={(e) => alternarPessoa(u.id, e.target.checked)} />
                  {u.nome}
                </label>
              ))}
            </div>
            {form.usuarioIds.length > 0 && (
              <p className="mt-2 break-words text-sm text-gray-600">
                Selecionados ({form.usuarioIds.length}): {form.usuarioIds.map(nome).join(", ")}
              </p>
            )}
          </fieldset>

          <div className="flex flex-wrap gap-2">
            <button type="button" className={botao} onClick={() => void salvar()}>Salvar grupo</button>
            <button type="button" className={botaoSecundario} onClick={() => { setForm(undefined); setErro(""); }}>Cancelar</button>
          </div>
        </section>
      )}

      {grupos.length === 0 ? (
        <p className="text-sm text-gray-500">Nenhum grupo familiar cadastrado.</p>
      ) : (
        <ul className="space-y-2">
          {grupos.map((g) => (
            <li key={g.id} className="rounded-xl border border-gray-200 px-3 py-2.5 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex flex-wrap items-center gap-2">
                  <strong>{g.nome}</strong>
                  <span className={`${selo} ${g.tipo === "SEMPRE_JUNTOS" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>
                    {g.tipo === "SEMPRE_JUNTOS" ? "Sempre juntos" : "Nunca no mesmo culto"}
                  </span>
                </span>
                <span className="flex gap-1.5">
                  <button type="button" className={`${botaoSecundario} min-h-9 px-3 py-1 text-xs`} onClick={() => editar(g)}>
                    Editar
                  </button>
                  <button type="button" className={`${botaoSecundario} min-h-9 px-3 py-1 text-xs text-red-600`} onClick={() => void remover(g)}>
                    Remover
                  </button>
                </span>
              </div>
              <p className="mt-1.5 break-words text-gray-700">{g.usuarioIds.map(nome).join(", ")}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
