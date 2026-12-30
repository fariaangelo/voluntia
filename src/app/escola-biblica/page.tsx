"use client";
import { useEffect, useState } from "react";
import { fetchApi, postJson } from "@/lib/api-client";
import { campo, rotulo, botao, botaoSecundario, botaoPerigo, cartao, tituloSecao, comBase } from "@/lib/ui";

type Aula = { id: string; dataAula: string; presente: boolean; nota: number | null };
type Aluno = {
  id: string; nome: string; serieEtario: string | null; nomePai: string | null; nomeMae: string | null;
  usuario: { id: string; nome: string } | null;
  aulas: Aula[];
  totalAulas: number; presentes: number; media: number | null;
};
type Conta = { id: string; nome: string };

const avisoOk = "rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 font-semibold text-emerald-800";
const avisoErro = "rounded-lg border border-red-200 bg-red-50 px-4 py-3 font-semibold text-red-800";
const fmtData = (iso: string) =>
  new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" })
    .format(new Date(iso));
const hojeIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const vazio = { nome: "", serieEtario: "", nomePai: "", nomeMae: "", usuarioId: "" };

export default function EscolaBiblica() {
  const [alunos, setAlunos] = useState<Aluno[]>([]);
  const [contas, setContas] = useState<Conta[]>([]);
  const [series, setSeries] = useState<string[]>([]);
  const [serie, setSerie] = useState("");
  const [form, setForm] = useState<typeof vazio>(vazio);
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [semPermissao, setSemPermissao] = useState(false);
  const [erroPagina, setErroPagina] = useState("");
  const [msg, setMsg] = useState("");
  const [ok, setOk] = useState(true);
  const [enviando, setEnviando] = useState(false);

  // Painel de presença/nota de um aluno.
  const [lancando, setLancando] = useState<Aluno | null>(null);
  const [hist, setHist] = useState<Aula[]>([]);
  const [dataAula, setDataAula] = useState(hojeIso());
  const [presente, setPresente] = useState(true);
  const [nota, setNota] = useState("");

  async function carregar() {
    const r = await fetchApi(`/api/eb/alunos${serie ? `?serie=${encodeURIComponent(serie)}` : ""}`);
    if (r.status === 401) return void (window.location.href = comBase("/login"));
    if (r.status === 403) return void setSemPermissao(true);
    const j = await r.json().catch(() => ({}));
    if (r.ok) {
      setAlunos(j.alunos ?? []);
      setContas(j.contas ?? []);
      setSeries(j.series ?? []);
    } else setErroPagina(j.erro ?? "Não foi possível carregar os alunos.");
  }
  useEffect(() => { void carregar(); }, [serie]); // eslint-disable-line react-hooks/exhaustive-deps

  function falhar(texto: string) { setOk(false); setMsg(texto); }
  function salvarMsg(texto: string) { setOk(true); setMsg(texto); }

  async function salvarAluno() {
    if (form.nome.trim().length < 2) return falhar("Informe o nome do aluno.");
    setEnviando(true);
    try {
      const corpo = {
        nome: form.nome.trim(),
        serieEtario: form.serieEtario.trim() || undefined,
        nomePai: form.nomePai.trim() || undefined,
        nomeMae: form.nomeMae.trim() || undefined,
        usuarioId: form.usuarioId || undefined,
      };
      const r = editandoId
        ? await fetchApi(`/api/eb/alunos/${editandoId}`, {
            method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo),
          })
        : await postJson("/api/eb/alunos", corpo);
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return falhar(Object.values(j.detalhes ?? {}).flat().join(". ") || j.erro || "Não foi possível salvar.");
      salvarMsg(editandoId ? "Dados do aluno atualizados." : `"${j.nome}" cadastrado na Escola Bíblica.`);
      setForm(vazio);
      setEditandoId(null);
      await carregar();
    } finally { setEnviando(false); }
  }

  function editar(a: Aluno) {
    setEditandoId(a.id);
    setForm({
      nome: a.nome, serieEtario: a.serieEtario ?? "", nomePai: a.nomePai ?? "",
      nomeMae: a.nomeMae ?? "", usuarioId: a.usuario?.id ?? "",
    });
    setMsg("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function excluir(a: Aluno) {
    if (!window.confirm(`Excluir "${a.nome}" e todo o histórico de aulas?`)) return;
    const r = await fetchApi(`/api/eb/alunos/${a.id}`, { method: "DELETE" });
    if (!r.ok) return falhar("Não foi possível excluir o aluno.");
    salvarMsg(`"${a.nome}" excluído.`);
    await carregar();
  }

  async function abrirLancamento(a: Aluno) {
    setLancando(a);
    setDataAula(hojeIso());
    setPresente(true);
    setNota("");
    setMsg("");
    const r = await fetchApi(`/api/eb/presenca/${a.id}`);
    const j = await r.json().catch(() => ({}));
    setHist(r.ok ? j.aulas ?? [] : []);
  }

  async function lancar() {
    if (!lancando) return;
    if (nota !== "" && (Number(nota) < 0 || Number(nota) > 10))
      return falhar("A nota vai de 0 a 10.");
    const r = await postJson("/api/eb/aulas", {
      alunoId: lancando.id, dataAula, presente, nota: nota === "" ? "" : Number(nota),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return falhar(Object.values(j.detalhes ?? {}).flat().join(". ") || j.erro || "Não foi possível lançar.");
    salvarMsg("Lançamento salvo.");
    const h = await fetchApi(`/api/eb/presenca/${lancando.id}`);
    const hj = await h.json().catch(() => ({}));
    setHist(h.ok ? hj.aulas ?? [] : []);
    await carregar();
  }

  if (semPermissao)
    return (
      <main className="mx-auto w-full max-w-6xl p-4 sm:p-6">
        <p className={avisoErro}>Só administrador ou pastor acessa a Escola Bíblica.</p>
        <a className={`${botaoSecundario} mt-4 inline-block`} href={comBase("/")}>Voltar para a início</a>
      </main>
    );

  return (
    <main className="mx-auto w-full max-w-6xl space-y-5 p-4 sm:p-6">
      <h1 className="text-2xl font-bold text-indigo-900">Escola Bíblica</h1>
      <p className="text-sm text-gray-600">
        Cadastro de alunos, presença e notas por aula. Vincule a conta dos pais para acompanhar pela família.
      </p>

      {msg && <p className={ok ? avisoOk : avisoErro}>{msg}</p>}
      {erroPagina && <p className={avisoErro}>{erroPagina}</p>}

      <section className={`${cartao} space-y-3`}>
        <h2 className={tituloSecao}>{editandoId ? "Editar aluno" : "Novo aluno"}</h2>
        <div>
          <label className={rotulo} htmlFor="eb-nome">Nome do aluno *</label>
          <input id="eb-nome" className={campo} value={form.nome}
            onChange={(e) => setForm({ ...form, nome: e.target.value })} placeholder="Nome completo" />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={rotulo} htmlFor="eb-serie">Série / faixa etária</label>
            <input id="eb-serie" className={campo} value={form.serieEtario} list="eb-series"
              onChange={(e) => setForm({ ...form, serieEtario: e.target.value })}
              placeholder="Ex.: Infantil I, Adolescentes" />
            <datalist id="eb-series">
              {series.map((s) => <option key={s} value={s} />)}
            </datalist>
          </div>
          <div>
            <label className={rotulo} htmlFor="eb-conta">Conta do pai/mãe no app (opcional)</label>
            <select id="eb-conta" className={campo} value={form.usuarioId}
              onChange={(e) => setForm({ ...form, usuarioId: e.target.value })}>
              <option value="">— sem vínculo —</option>
              {contas.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select>
          </div>
          <div>
            <label className={rotulo} htmlFor="eb-pai">Nome do pai</label>
            <input id="eb-pai" className={campo} value={form.nomePai}
              onChange={(e) => setForm({ ...form, nomePai: e.target.value })} />
          </div>
          <div>
            <label className={rotulo} htmlFor="eb-mae">Nome da mãe</label>
            <input id="eb-mae" className={campo} value={form.nomeMae}
              onChange={(e) => setForm({ ...form, nomeMae: e.target.value })} />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className={botao} onClick={() => void salvarAluno()} disabled={enviando}>
            {enviando ? "Salvando…" : editandoId ? "Salvar alterações" : "Cadastrar aluno"}
          </button>
          {editandoId && (
            <button className={botaoSecundario} onClick={() => { setEditandoId(null); setForm(vazio); setMsg(""); }}>
              Cancelar
            </button>
          )}
        </div>
      </section>

      <section className={`${cartao} space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className={tituloSecao}>Alunos ({alunos.length})</h2>
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
            <label className={rotulo} htmlFor="eb-filtro">Série</label>
            <select id="eb-filtro" className={`${campo} w-full sm:w-auto`} value={serie} onChange={(e) => setSerie(e.target.value)}>
              <option value="">Todas</option>
              {series.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
        </div>

        {alunos.length === 0 && <p className="text-sm text-gray-500">Nenhum aluno cadastrado ainda.</p>}

        <ul className="space-y-2">
          {alunos.map((a) => (
            <li key={a.id} className="rounded-xl border border-gray-200 bg-white p-3 sm:p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-bold text-indigo-900">{a.nome}</p>
                  <p className="text-sm text-gray-600">
                    {[a.serieEtario, a.nomePai ? `pai: ${a.nomePai}` : null, a.nomeMae ? `mãe: ${a.nomeMae}` : null]
                      .filter(Boolean).join(" · ") || "sem dados adicionais"}
                  </p>
                  <p className="text-sm text-gray-500">
                    {a.usuario ? `conta vinculada: ${a.usuario.nome}` : "sem conta vinculada"} ·{" "}
                    {a.totalAulas > 0
                      ? `presenças ${a.presentes}/${a.totalAulas}${a.media !== null ? ` · média ${a.media}` : ""}`
                      : "nenhuma aula lançada"}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button className={botao} onClick={() => void abrirLancamento(a)}>Presença e nota</button>
                  <button className={botaoSecundario} onClick={() => editar(a)}>Editar</button>
                  <button className={botaoPerigo} onClick={() => void excluir(a)}>Excluir</button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {lancando && (
        <section className={`${cartao} space-y-3`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className={`${tituloSecao} min-w-0 break-words`}>Lançamento — {lancando.nome}</h2>
            <button className={botaoSecundario} onClick={() => setLancando(null)}>Fechar</button>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className={rotulo} htmlFor="eb-data">Data da aula</label>
              <input id="eb-data" type="date" className={campo} value={dataAula}
                onChange={(e) => setDataAula(e.target.value)} />
            </div>
            <div>
              <label className={rotulo} htmlFor="eb-nota">Nota (0–10)</label>
              <input id="eb-nota" type="number" min={0} max={10} step={0.5} className={campo}
                value={nota} onChange={(e) => setNota(e.target.value)} placeholder="sem nota" />
            </div>
            <div className="flex items-end pb-1">
              <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-gray-700">
                <input type="checkbox" className="h-5 w-5 rounded border-gray-300 text-indigo-600"
                  checked={presente} onChange={(e) => setPresente(e.target.checked)} />
                Presente na aula
              </label>
            </div>
          </div>
          <button className={botao} onClick={() => void lancar()} disabled={enviando}>Salvar lançamento</button>

          <div className="border-t border-gray-100 pt-3">
            <h3 className="mb-2 text-sm font-bold uppercase tracking-wide text-gray-500">Histórico</h3>
            {hist.length === 0 && <p className="text-sm text-gray-500">Nenhuma aula lançada.</p>}
            {hist.length > 0 && (
              <div className="max-w-full overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="text-gray-500">
                    <th className="py-1 pr-3 font-semibold">Data</th>
                    <th className="py-1 pr-3 font-semibold">Presença</th>
                    <th className="py-1 font-semibold">Nota</th>
                  </tr>
                </thead>
                <tbody>
                  {hist.map((h) => (
                    <tr key={h.id} className="border-t border-gray-100">
                      <td className="py-1.5 pr-3">{fmtData(h.dataAula)}</td>
                      <td className="py-1.5 pr-3">{h.presente ? "✅ presente" : "❌ ausente"}</td>
                      <td className="py-1.5">{h.nota ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            )}
          </div>
        </section>
      )}
    </main>
  );
}
