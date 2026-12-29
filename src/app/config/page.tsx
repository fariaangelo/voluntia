"use client";
import { useEffect, useState } from "react";
import { fetchApi, postJson } from "@/lib/api-client";
import { campo, rotulo, botao, botaoSecundario, botaoPerigo, cartao, tituloSecao, selo, iconeBtn, comBase } from "@/lib/ui";
import { IconeLapiz, IconeX } from "@/lib/icones";
import { MODALIDADES_CULTO, rotuloModalidadeCulto, classeModalidadeCulto, type ModalidadeCulto } from "@/lib/modalidade";
import Logo from "./Logo";

type Vaga = { funcaoId: string; quantidade: number; obrigatoria: boolean; ativaPorPadrao: boolean };
type Culto = {
  id?: string; nome: string; diaSemana: number; hora: string; modalidade?: ModalidadeCulto; ativo: boolean; santaCeia?: boolean;
  vagas: Vaga[]; grupoIds?: string[]; grupos?: { grupoId: string }[];
};
type Funcao = { id: string; nome: string; usuarios?: { usuarioId: string }[] };
type Area = { id: string; nome: string; funcoes: Funcao[] };
type Grupo = { id: string; nome: string; areaId: string; area?: { nome: string }; membros?: { usuarioId: string; papel: string }[] };
type Usuario = { id: string; nome: string; email: string; ativo: boolean; funcoes: { funcaoId: string }[] };
type Celula = { recurso: string; papel: string; liberado: boolean };
type TipoMembro = {
  id: string; nome: string; chave: string; protegido: boolean; acessoTotal: boolean;
  padrao: boolean; ordem: number; usuarios?: number;
};
type Dados = {
  igreja?: { nome: string; logo: string | null; endereco?: string | null } | null;
  areas: Area[]; cultos: Culto[]; grupos: Grupo[]; usuarios: Usuario[];
  perfil?: { gestor: boolean; liderLouvor?: boolean; liderGrupos: string[]; coordenadorAreas: string[]; euId: string };
  permissoes?: Celula[] | null; // matriz recurso × tipo — só o ADMIN recebe
  tiposMembro?: TipoMembro[] | null; // tipos configuráveis — só o ADMIN recebe
  podeBackup?: boolean; // backup/restauração — só o ADMIN recebe
};

// Matriz de permissões: o que cada recurso controla e quem pode.
const RECURSOS_UI: { id: string; nome: string; nota: string }[] = [
  { id: "membros", nome: "Membros", nota: "Cadastrar, editar, excluir, gerar senha temporária e convidar." },
  { id: "louvores", nome: "Louvores", nota: "Ver todos os louvores e gerir o cadastro (inclusive importação)." },
  { id: "escalas", nome: "Escalas", nota: "Gerar as próximas semanas, criar e excluir cultos da programação." },
  { id: "repertorio", nome: "Repertório", nota: "Montar o repertório dos cultos. Continua limitado aos grupos que a pessoa lidera." },
  { id: "indisponibilidades", nome: "Indisponibilidades", nota: "Ver e marcar indisponibilidades de outros membros." },
  { id: "config", nome: "Configurações", nota: "Acesso à tela /config: igreja, ministérios, grupos e cultos." },
  { id: "email", nome: "E-mail", nota: "Configurar o e-mail de recuperação de senha." },
  { id: "spotify", nome: "Spotify", nota: "Configurar a busca de links de louvores." },
  { id: "logo", nome: "Logomarca", nota: "Trocar a logomarca da igreja." },
  { id: "escola-biblica", nome: "Escola Bíblica", nota: "Alunos, séries, aulas e presença." },
  { id: "carteirinha", nome: "Carteirinha", nota: "Emitir a carteirinha de outros membros (a própria sempre pode)." },
  { id: "aniversariantes", nome: "Aniversariantes", nota: "Quadro de aniversariantes na página inicial." },
  { id: "mais-usadas", nome: "Mais usadas", nota: "Tela /mais-usadas." },
];
const DIAS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const NOVO: Culto = { nome: "", diaSemana: 0, hora: "19:30", modalidade: "PRESENCIAL", ativo: true, santaCeia: false, vagas: [], grupoIds: [] };
const entradaNum = "w-20 rounded-lg border border-gray-300 bg-white px-2 py-2 text-center shadow-sm";
const avisoOk = "rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 font-semibold text-emerald-800";
const avisoErro = "rounded-lg border border-red-200 bg-red-50 px-4 py-3 font-semibold text-red-800";

export default function Config() {
  const [dados, setDados] = useState<Dados>();
  const [c, setC] = useState<Culto>();
  const [novo, setNovo] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState("");
  const [ok, setOk] = useState(true);
  const [editArea, setEditArea] = useState<{ id: string; nome: string }>();
  const [editFuncao, setEditFuncao] = useState<{ id: string; nome: string }>();
  const [editGrupo, setEditGrupo] = useState<{ id: string; nome: string }>();
  const [nomeIgreja, setNomeIgreja] = useState("");
  const [enderecoIgreja, setEnderecoIgreja] = useState("");
  const [selecaoMembros, setSelecaoMembros] = useState<Record<string, string[]>>({});
  const [matriz, setMatriz] = useState<Celula[]>([]);
  const [novoTipo, setNovoTipo] = useState({ nome: "", copiarDe: "" });
  const [editandoTipo, setEditandoTipo] = useState<{ id: string; nome: string }>();
  const [arquivoBackup, setArquivoBackup] = useState<File | null>(null);
  const [confirmarRestauracao, setConfirmarRestauracao] = useState("");
  const [restaurando, setRestaurando] = useState(false);
  const [avisoVersao, setAvisoVersao] = useState<{ atual: string; nova: string; url: string } | null>(null);
  const [versaoInstalada, setVersaoInstalada] = useState("");

  // Versão instalada + aviso de versão nova (rota só responde para administrador;
  // não-admin recebe 403 e nada aparece).
  useEffect(() => {
    fetchApi("/api/atualizacao").then(async (r) => {
      if (!r.ok) return;
      const j = (await r.json().catch(() => ({}))) as { atual?: string; nova?: string | null; url?: string | null };
      if (j.atual) setVersaoInstalada(j.atual);
      if (!j.nova) return;
      let vista = "";
      try { vista = localStorage.getItem("versao-ja-vista") ?? ""; } catch { /* sem localStorage */ }
      if (vista === j.nova) return;
      setAvisoVersao({ atual: j.atual ?? "", nova: j.nova, url: j.url ?? "" });
    }).catch(() => { /* sem rede/GitHub: segue sem aviso */ });
  }, []);

  function dispensarVersao() {
    if (avisoVersao) {
      try { localStorage.setItem("versao-ja-vista", avisoVersao.nova); } catch { /* ignora */ }
    }
    setAvisoVersao(null);
  }

  async function carregar() {
    const r = await fetchApi("/api/config");
    if (r.status === 401) return void (window.location.href = comBase("/login"));
    const j = await r.json().catch(() => ({}));
    if (r.ok) setDados(j);
    else { setOk(false); setMsg(j.erro ?? "Não foi possível carregar."); }
  }
  useEffect(() => { carregar(); }, []);
  useEffect(() => {
    if (dados?.igreja?.nome) setNomeIgreja(dados.igreja.nome);
  }, [dados?.igreja?.nome]);
  useEffect(() => {
    if (dados?.permissoes) setMatriz(dados.permissoes);
  }, [dados?.permissoes]);

  async function enviar(corpo: object, chave?: string): Promise<boolean> {
    const r = await postJson("/api/config", corpo);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      setOk(false);
      setMsg(Object.values(j.detalhes ?? {}).flat().join(". ") || j.erro || "Não foi possível salvar.");
      await carregar();
      return false;
    }
    setOk(true); setMsg("Salvo.");
    if (chave) setNovo((p) => ({ ...p, [chave]: "" }));
    await carregar();
    return true;
  }

  function alternarPermissao(recurso: string, papel: string, marcado: boolean) {
    setMatriz((m) => m.map((c) => (c.recurso === recurso && c.papel === papel ? { ...c, liberado: marcado } : c)));
  }
  async function criarTipoMembro() {
    if (novoTipo.nome.trim().length < 2) { setOk(false); setMsg("Informe o nome do tipo de membro (mínimo 2 letras)."); return; }
    if (await enviar({ tipo: "tipo_membro", nome: novoTipo.nome.trim(), copiarDe: novoTipo.copiarDe || null }))
      setNovoTipo({ nome: "", copiarDe: "" });
  }
  async function salvarTipoMembro() {
    if (!editandoTipo) return;
    if (editandoTipo.nome.trim().length < 2) { setOk(false); setMsg("Informe o nome do tipo de membro (mínimo 2 letras)."); return; }
    if (await enviar({ tipo: "tipo_membro", id: editandoTipo.id, nome: editandoTipo.nome.trim() }))
      setEditandoTipo(undefined);
  }
  async function restaurarBackup() {
    if (!arquivoBackup) { setOk(false); setMsg("Escolha o arquivo .sql do backup."); return; }
    if (confirmarRestauracao.trim().toUpperCase() !== "RESTAURAR") {
      setOk(false); setMsg('Digite "RESTAURAR" para confirmar.');
      return;
    }
    setRestaurando(true);
    try {
      const r = await fetchApi("/api/config/backup", {
        method: "POST",
        headers: { "Content-Type": "application/sql", "X-Confirmar-Restauracao": "RESTAURAR" },
        body: arquivoBackup,
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setOk(false); setMsg(j.erro || "Não foi possível restaurar o backup."); return; }
      setOk(true);
      setMsg("Backup restaurado com sucesso. Recarregando...");
      setArquivoBackup(null);
      setConfirmarRestauracao("");
      window.setTimeout(() => window.location.reload(), 1500);
    } finally { setRestaurando(false); }
  }
  const valorMatriz = (recurso: string, papel: string) =>
    matriz.find((c) => c.recurso === recurso && c.papel === papel)?.liberado ?? false;

  async function excluir(corpo: object, rotuloItem: string) {
    if (window.confirm(`Excluir ${rotuloItem}? Esta ação não pode ser desfeita.`)) await enviar(corpo);
  }

  const linhaNovo = (chave: string, placeholder: string, textoBotao: string, onOk: () => void | Promise<void>) => (
    <div className="flex flex-col gap-2 sm:flex-row">
      <input className={campo} placeholder={placeholder} value={novo[chave] ?? ""}
        onChange={(e) => setNovo({ ...novo, [chave]: e.target.value })}
        onKeyDown={(e) => { if (e.key === "Enter") void onOk(); }} />
      <button className={`${botao} shrink-0`} onClick={() => void onOk()}>{textoBotao}</button>
    </div>
  );

  function vagaDe(funcaoId: string): Vaga {
    return c?.vagas.find((v) => v.funcaoId === funcaoId)
      ?? { funcaoId, quantidade: 0, obrigatoria: true, ativaPorPadrao: true };
  }
  function atualizarVaga(funcaoId: string, patch: Partial<Vaga>) {
    if (!c) return;
    const resto = c.vagas.filter((v) => v.funcaoId !== funcaoId);
    const atual = { ...vagaDe(funcaoId), ...patch };
    setC({ ...c, vagas: atual.quantidade > 0 ? [...resto, atual] : resto });
  }
  function alternarGrupo(grupoId: string, marcado: boolean) {
    if (!c) return;
    const ids = new Set(c.grupoIds ?? []);
    if (marcado) ids.add(grupoId); else ids.delete(grupoId);
    setC({ ...c, grupoIds: [...ids] });
  }

  async function salvarCulto() {
    if (!c || c.nome.trim().length < 2) { setOk(false); setMsg("Informe o nome do culto."); return; }
    if (await enviar({
      ...c, tipo: "culto", id: c.id, grupoIds: c.grupoIds ?? [],
      vagas: c.vagas.filter((v) => v.quantidade > 0),
    })) setC(undefined);
  }

  const nomeGrupo = (id: string) => dados?.grupos.find((g) => g.id === id)?.nome ?? "?";

  // Perfil: gestor (ADMIN/PASTOR) faz tudo; líder/coordenador só a sua área/grupos.
  const gestor = dados?.perfil?.gestor ?? false;
  const liderDaArea = (areaId: string) =>
    !!dados?.perfil?.liderGrupos.some((gid) => dados.grupos.some((g) => g.id === gid && g.areaId === areaId));
  const podeFuncao = (areaId: string) =>
    gestor || liderDaArea(areaId) || (dados?.perfil?.coordenadorAreas.includes(areaId) ?? false)
    || !!(dados?.perfil?.liderLouvor && dados?.grupos.some((g) => g.areaId === areaId));
  // Atribuição membro↔grupo: somente administrador/pastor (o servidor também barra o líder aqui).
  const podeMembrosDoGrupo = (_grupoId: string) => gestor;

  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-bold text-indigo-900">Configurações</h1>
        {versaoInstalada && (
          <span className={`${selo} bg-gray-100 text-gray-600`} title="Versão do Voluntia instalada neste servidor">
            v{versaoInstalada}
          </span>
        )}
      </div>
      {avisoVersao && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4" role="status">
          <p className="text-sm text-amber-900">
            Nova versão do Voluntia: <strong>{avisoVersao.nova}</strong> — você está na <strong>{avisoVersao.atual}</strong>.
            {avisoVersao.url && (
              <>{" "}<a className="font-semibold underline" href={avisoVersao.url} target="_blank" rel="noreferrer">Ver o que mudou</a>.</>
            )}
            {" "}Para atualizar, quem administra o servidor roda, na pasta do projeto: <code>git pull && docker compose up -d --build</code>.
          </p>
          <button className={botaoSecundario} onClick={dispensarVersao}>Agora não</button>
        </div>
      )}
      {msg && <p role="status" className={ok ? avisoOk : avisoErro}>{msg}</p>}
      <nav className="flex flex-wrap gap-2" aria-label="Configurações rápidas">
        <a href={comBase("/config/regras")} className={botaoSecundario}>Regras de escala e famílias</a>
        {gestor && <a href={comBase("/config/email")} className={botaoSecundario}>E-mail (recuperação de senha)</a>}
        {gestor && <a href={comBase("/config/spotify")} className={botaoSecundario}>Spotify (busca de links)</a>}
        {gestor && <a href={comBase("/membros")} className={botaoSecundario}>Membros (contas de acesso)</a>}
        <a href={comBase("/indisponibilidades")} className={botaoSecundario}>Indisponibilidades</a>
        <a href={comBase("/escalas")} className={botaoSecundario}>Ver escalas</a>
      </nav>
      {gestor && (
      <section className={`${cartao} space-y-3`}>
        <h2 className={tituloSecao}>Dados da igreja</h2>
        <p className="text-sm text-gray-600">
          Nome e logomarca exibidos no topo do aplicativo. Uma instalação nova cadastra a igreja
          pela tela de primeiro acesso (<a href={comBase("/setup")} className="font-semibold text-indigo-700 underline">/setup</a>).
        </p>
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-0 flex-1 sm:min-w-56">
            <label className={rotulo} htmlFor="igreja-nome">Nome da igreja</label>
            <input id="igreja-nome" className={campo} value={nomeIgreja} placeholder="Nome da igreja"
              onChange={(e) => setNomeIgreja(e.target.value)} />
          </div>
          <div className="min-w-0 flex-1 sm:min-w-64">
            <label htmlFor="igreja-endereco" className={rotulo}>Endereço da igreja (exibido na carteirinha)</label>
            <input id="igreja-endereco" className={campo} value={enderecoIgreja || dados?.igreja?.endereco || ""} placeholder="Rua, número, bairro, cidade"
              onChange={(e) => setEnderecoIgreja(e.target.value)} />
          </div>
          <button className={botao} onClick={async () => {
            if (nomeIgreja.trim().length < 2) { setOk(false); setMsg("Informe o nome da igreja."); return; }
            const end = (enderecoIgreja || dados?.igreja?.endereco || "").trim();
            if (await enviar({ tipo: "igreja", nome: nomeIgreja.trim(), endereco: end || null })) window.location.reload();
          }}>Salvar igreja</button>
        </div>
        <Logo logo={dados?.igreja?.logo} />
      </section>
      )}

      {/* ---------- Tipos de membro e matriz de permissões (só o ADMIN recebe) ---------- */}
      {dados?.tiposMembro && (
      <section className={`${cartao} space-y-3`}>
        <h2 className={tituloSecao}>Tipos de membro</h2>
        <p className="text-sm text-gray-600">
          Renomeie os tipos padrão ou crie tipos novos (ex.: Obreiro, Diácono, Mídia). Cada tipo tem as
          próprias permissões na matriz abaixo. O tipo Administrador é fixo e dá acesso total.
        </p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input className={campo} placeholder="Nome do novo tipo (ex.: Diácono)" aria-label="Nome do novo tipo de membro"
            value={novoTipo.nome}
            onChange={(e) => setNovoTipo({ ...novoTipo, nome: e.target.value })}
            onKeyDown={(e) => { if (e.key === "Enter") void criarTipoMembro(); }} />
          <select className={`${campo} sm:max-w-64`} aria-label="Copiar permissões de"
            value={novoTipo.copiarDe}
            onChange={(e) => setNovoTipo({ ...novoTipo, copiarDe: e.target.value })}>
            <option value="">Começar sem permissões extras</option>
            {dados.tiposMembro.map((t) => (
              <option key={t.id} value={t.chave}>Copiar permissões de {t.nome}</option>
            ))}
          </select>
          <button className={`${botao} shrink-0`} onClick={() => void criarTipoMembro()}>Criar tipo</button>
        </div>
        <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200">
          {dados.tiposMembro.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
              {editandoTipo?.id === t.id ? (
                <div className="flex min-w-0 flex-1 flex-wrap gap-2">
                  <input className={`${campo} min-w-0 flex-1`} aria-label={`Novo nome para ${t.nome}`}
                    value={editandoTipo.nome}
                    onChange={(e) => setEditandoTipo({ ...editandoTipo, nome: e.target.value })}
                    onKeyDown={(e) => { if (e.key === "Enter") void salvarTipoMembro(); }} />
                  <button className={botao} onClick={() => void salvarTipoMembro()}>Salvar</button>
                  <button className={botaoSecundario} onClick={() => setEditandoTipo(undefined)}>Cancelar</button>
                </div>
              ) : (
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-1.5 font-semibold text-gray-800">
                    <span className="break-words">{t.nome}</span>
                    {t.padrao && <span className={`${selo} bg-sky-100 text-sky-800`}>padrão em convites</span>}
                    {t.protegido && <span className={`${selo} bg-indigo-100 text-indigo-800`}>acesso total</span>}
                    <span className={`${selo} bg-gray-100 text-gray-600`}>{t.usuarios ?? 0} membro(s)</span>
                  </p>
                </div>
              )}
              {editandoTipo?.id !== t.id && (
                <div className="flex flex-wrap gap-1.5">
                  {!t.protegido && (
                    <button className={botaoSecundario} onClick={() => setEditandoTipo({ id: t.id, nome: t.nome })}>
                      Renomear
                    </button>
                  )}
                  {!t.padrao && !t.protegido && !t.acessoTotal && (
                    <button className={botaoSecundario} onClick={() => void enviar({ tipo: "tipo_membro_padrao", id: t.id })}>
                      Tornar padrão
                    </button>
                  )}
                  {!t.protegido && !t.padrao && (
                    <button className={botaoPerigo} onClick={() => void excluir({ tipo: "tipo_membro_excluir", id: t.id }, `o tipo "${t.nome}"`)}>
                      Excluir
                    </button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>
      )}

      {dados?.permissoes && (
      <section className="space-y-3">
        <h2 className={tituloSecao}>Permissões</h2>
        <p className="text-sm text-gray-600">
          Marque o que cada tipo de membro pode acessar. O tipo Administrador é fixo e nunca se bloqueia.
          O que está igual ao padrão não é gravado: sem alterações, tudo continua funcionando como hoje.
        </p>
        <div className="-mx-1 max-w-full overflow-x-auto px-1">
          <table className="w-full min-w-[36rem] text-sm">
            <thead>
              <tr className="border-b border-gray-200">
                <th className="py-2 pr-3 text-left font-semibold text-gray-700">Recurso</th>
                {(dados.tiposMembro ?? []).map((p) => (
                  <th key={p.chave} className="w-24 px-1 py-2 text-center text-xs font-semibold uppercase text-gray-500">
                    <span className="block break-words normal-case">{p.nome}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {RECURSOS_UI.map((r) => (
                <tr key={r.id} className="border-b border-gray-100 align-top">
                  <td className="py-2 pr-3">
                    <span className="font-semibold text-gray-800">{r.nome}</span>
                    <span className="block text-xs leading-snug text-gray-500">{r.nota}</span>
                  </td>
                  {(dados.tiposMembro ?? []).map((p) => {
                    const travado = p.protegido || p.acessoTotal;
                    return (
                      <td key={p.chave} className="px-1 py-2 text-center">
                        <input
                          type="checkbox"
                          className="h-4 w-4 cursor-pointer"
                          aria-label={`${r.nome} — ${p.nome}`}
                          disabled={travado}
                          checked={travado ? true : valorMatriz(r.id, p.chave)}
                          onChange={(e) => alternarPermissao(r.id, p.chave, e.target.checked)}
                        />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button className={botao} onClick={() => void enviar({ tipo: "permissoes", linhas: matriz })}>
          Salvar permissões
        </button>
      </section>
      )}

      {/* ---------- Cultos ---------- */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className={tituloSecao}>Cultos e programações semanais</h2>
          {!c && gestor && <button className={botao} onClick={() => setC(NOVO)}>Novo culto</button>}
        </div>
        {!c && dados && dados.cultos.length === 0 && (
          <p className={cartao}>Nenhum culto cadastrado ainda. Cadastre o primeiro com “Novo culto”.</p>
        )}
        {!c && dados?.cultos.map((x) => (
          <article key={x.id} className={`${cartao} flex flex-wrap items-center justify-between gap-3`}>
            <div>
              <p className="font-bold">{x.nome}{" "}
                <span className={`${selo} ${x.ativo ? "bg-emerald-100 text-emerald-800" : "bg-gray-200 text-gray-600"}`}>{x.ativo ? "Ativo" : "Inativo"}</span>
                {x.modalidade && <span className={`${selo} ml-1 ${classeModalidadeCulto(x.modalidade)}`}>{rotuloModalidadeCulto[x.modalidade]}</span>}
                {x.santaCeia && <span className={`${selo} ml-1 bg-amber-100 text-amber-800`}>Santa Ceia</span>}
              </p>
              <p className="text-sm text-gray-600">
                {DIAS[x.diaSemana]} às {x.hora} · {x.vagas.length} função(ões) com vaga
                {x.grupos?.length ? ` · Grupo(s): ${x.grupos.map((g) => nomeGrupo(g.grupoId)).join(", ")}` : ""}
              </p>
            </div>
            {gestor && (
              <div className="flex gap-1.5">
                <button className={iconeBtn} title="Editar culto" aria-label={`Editar ${x.nome}`} onClick={() => setC({ ...x, grupoIds: x.grupos?.map((g) => g.grupoId) ?? [] })}><IconeLapiz /></button>
                <button className={`${iconeBtn} text-red-600 hover:bg-red-50`} title="Excluir culto" aria-label={`Excluir ${x.nome}`} onClick={() => void excluir({ tipo: "culto_excluir", id: x.id }, `o culto ${x.nome}`)}><IconeX /></button>
              </div>
            )}
          </article>
        ))}
        {c && (
          <section className={`${cartao} space-y-4`}>
            <div>
              <label className={rotulo} htmlFor="culto-nome">Nome do culto</label>
              <input id="culto-nome" className={campo} placeholder="Ex.: Culto de Domingo" value={c.nome} onChange={(e) => setC({ ...c, nome: e.target.value })} />
              <label className="mt-2 flex items-center gap-2 font-medium">
                <input type="checkbox" className="h-5 w-5" checked={!!c.santaCeia}
                  onChange={(e) => setC({ ...c, santaCeia: e.target.checked })} />
                Santa Ceia neste culto-modelo
              </label>
              <p className="mt-1 text-sm text-gray-500">
                Marque aqui só se toda ocorrência deste modelo for Santa Ceia. Para um domingo específico
                (ex.: último domingo do mês), marque “Santa Ceia” ao editar aquele culto em Escalas.
              </p>
              <div className="mt-3 max-w-xs">
                <label className={rotulo} htmlFor="culto-modalidade">Modalidade</label>
                <select id="culto-modalidade" className={campo} value={c.modalidade ?? "PRESENCIAL"}
                  onChange={(e) => setC({ ...c, modalidade: e.target.value as ModalidadeCulto })}>
                  {MODALIDADES_CULTO.map((m) => <option key={m} value={m}>{rotuloModalidadeCulto[m]}</option>)}
                </select>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className={rotulo} htmlFor="culto-dia">Dia da semana</label>
                <select id="culto-dia" className={campo} value={c.diaSemana} onChange={(e) => setC({ ...c, diaSemana: Number(e.target.value) })}>
                  {DIAS.map((d, i) => <option key={d} value={i}>{d}</option>)}
                </select>
              </div>
              <div>
                <label className={rotulo} htmlFor="culto-hora">Horário</label>
                <input id="culto-hora" type="time" className={campo} value={c.hora} onChange={(e) => setC({ ...c, hora: e.target.value })} />
              </div>
            </div>
            <label className="flex items-center gap-2 font-medium">
              <input type="checkbox" className="h-5 w-5" checked={c.ativo} onChange={(e) => setC({ ...c, ativo: e.target.checked })} />
              Ativo (gera escalas)
            </label>

            <fieldset>
              <legend className="font-bold">Grupos que tocam por padrão</legend>
              {dados && dados.grupos.length === 0 && <p className="text-sm text-gray-600">Nenhum grupo cadastrado ainda (cadastre em “Grupos de louvor” abaixo).</p>}
              <div className="mt-1 flex flex-wrap gap-x-5 gap-y-1">
                {dados?.grupos.map((g) => (
                  <label key={g.id} className="flex items-center gap-2">
                    <input type="checkbox" className="h-5 w-5" checked={(c.grupoIds ?? []).includes(g.id)}
                      onChange={(e) => alternarGrupo(g.id, e.target.checked)} />
                    {g.nome}
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset>
              <legend className="font-bold">Vagas por função</legend>
              <p className="text-sm text-gray-600">Quantidade 0 deixa a função fora deste culto. “Obrigatória” aparece em vermelho quando ninguém é escalado; “Ativa ao gerar” desliga vagas opcionais (ex.: projeção) que nascem desativadas. <strong>Vocal é liberado</strong>: na escala dá para adicionar vários vocais (a quantidade abaixo segue valendo para o rodízio automático).</p>
              {dados?.areas.map((a) => (
                <details key={a.id} className="border-t border-gray-100 py-1" open>
                  <summary className="cursor-pointer py-2 font-bold">{a.nome}</summary>
                  {a.funcoes.length === 0 && <p className="pb-2 text-sm text-gray-500">Sem funções — cadastre em “Ministérios e funções”.</p>}
                  {a.funcoes.map((f) => {
                    const v = vagaDe(f.id);
                    return (
                      <div key={f.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-1.5">
                        <span className="min-w-36 flex-1 font-medium">{f.nome}</span>
                        <label className="flex items-center gap-1 text-sm">Qtd.
                          <input type="number" min={0} max={20} className={entradaNum} value={v.quantidade}
                            onChange={(e) => atualizarVaga(f.id, { quantidade: Math.max(0, Number(e.target.value) || 0) })} />
                        </label>
                        <label className="flex items-center gap-1 text-sm">
                          <input type="checkbox" className="h-4 w-4" disabled={v.quantidade === 0} checked={v.obrigatoria}
                            onChange={(e) => atualizarVaga(f.id, { obrigatoria: e.target.checked })} /> Obrigatória
                        </label>
                        <label className="flex items-center gap-1 text-sm">
                          <input type="checkbox" className="h-4 w-4" disabled={v.quantidade === 0} checked={v.ativaPorPadrao}
                            onChange={(e) => atualizarVaga(f.id, { ativaPorPadrao: e.target.checked })} /> Ativa ao gerar
                        </label>
                      </div>
                    );
                  })}
                </details>
              ))}
            </fieldset>

            <div className="flex flex-wrap gap-2">
              <button className={botao} onClick={() => void salvarCulto()}>Salvar culto</button>
              <button className={botaoSecundario} onClick={() => setC(undefined)}>Cancelar</button>
            </div>
          </section>
        )}
      </section>

      {/* ---------- Ministérios e funções ---------- */}
      <section className="space-y-3">
        <h2 className={tituloSecao}>Ministérios e funções</h2>
        {dados?.areas.map((a) => (
          <article key={a.id} className={cartao}>
            {editArea?.id === a.id ? (
              <div className="flex flex-wrap items-center gap-2">
                <input className={campo} aria-label="Nome do ministério" value={editArea.nome}
                  onChange={(e) => setEditArea({ ...editArea, nome: e.target.value })} />
                <button className={botao} onClick={async () => { if (await enviar({ tipo: "area", id: a.id, nome: editArea.nome })) setEditArea(undefined); }}>Salvar</button>
                <button className={botaoSecundario} onClick={() => setEditArea(undefined)}>Cancelar</button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-bold">{a.nome}</h3>
                {gestor && (
                  <div className="flex gap-1.5">
                    <button className={iconeBtn} title="Editar ministério" aria-label={`Editar ${a.nome}`} onClick={() => setEditArea({ id: a.id, nome: a.nome })}><IconeLapiz /></button>
                    <button className={`${iconeBtn} text-red-600 hover:bg-red-50`} title="Excluir ministério" aria-label={`Excluir ${a.nome}`} onClick={() => void excluir({ tipo: "area_excluir", id: a.id }, `o ministério ${a.nome}`)}><IconeX /></button>
                  </div>
                )}
              </div>
            )}
            <ul className="mt-2 divide-y divide-gray-100">
              {a.funcoes.map((f) => (
                <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  {editFuncao?.id === f.id ? (
                    <span className="flex flex-1 flex-wrap items-center gap-2">
                      <input className={campo} aria-label="Nome da função" value={editFuncao.nome}
                        onChange={(e) => setEditFuncao({ ...editFuncao, nome: e.target.value })} />
                      <button className={botao} onClick={async () => { if (await enviar({ tipo: "funcao", id: f.id, areaId: a.id, nome: editFuncao.nome })) setEditFuncao(undefined); }}>Salvar</button>
                      <button className={botaoSecundario} onClick={() => setEditFuncao(undefined)}>Cancelar</button>
                    </span>
                  ) : (
                    <>
                      <span>{f.nome} <span className="text-sm text-gray-500">· {f.usuarios?.length ?? 0} pessoa(s)</span></span>
                      {podeFuncao(a.id) && (
                        <span className="flex gap-1.5">
                          <button className={iconeBtn} title="Editar função" aria-label={`Editar ${f.nome}`} onClick={() => setEditFuncao({ id: f.id, nome: f.nome })}><IconeLapiz /></button>
                          <button className={`${iconeBtn} text-red-600 hover:bg-red-50`} title="Excluir função" aria-label={`Excluir ${f.nome}`} onClick={() => void excluir({ tipo: "funcao_excluir", id: f.id }, `a função ${f.nome}`)}><IconeX /></button>
                        </span>
                      )}
                    </>
                  )}
                </li>
              ))}
              {a.funcoes.length === 0 && <li className="py-2 text-sm text-gray-500">Sem funções neste ministério.</li>}
            </ul>
            {podeFuncao(a.id) && (
            <div className="mt-3">
              {linhaNovo(a.id, "Nova função (ex.: Baixo)", "Adicionar", async () => {
                const nomeNova = (novo[a.id] ?? "").trim();
                if (nomeNova.length < 2) { setOk(false); setMsg("Informe o nome da função."); return; }
                await enviar({ tipo: "funcao", areaId: a.id, nome: nomeNova }, a.id);
              })}
            </div>
            )}
          </article>
        ))}
        {dados && dados.areas.length === 0 && <p className={cartao}>Nenhum ministério cadastrado.</p>}
        {gestor && linhaNovo("area", "Novo ministério (ex.: Louvor)", "Adicionar ministério", async () => {
          const nomeNovo = (novo.area ?? "").trim();
          if (nomeNovo.length < 2) { setOk(false); setMsg("Informe o nome do ministério."); return; }
          await enviar({ tipo: "area", nome: nomeNovo }, "area");
        })}
      </section>

      {/* ---------- Grupos ---------- */}
      <section className="space-y-3">
        <h2 className={tituloSecao}>Grupos de louvor</h2>
        <p className="text-sm text-gray-600">Grupos (ex.: Boa Obra, Altares) são selecionados no cadastro do culto. Abra “Membros” para adicionar/remover pessoas e definir o líder do grupo.</p>
        {dados?.grupos.map((g) => (
          <article key={g.id} className={`${cartao} flex flex-wrap items-center justify-between gap-2`}>
            {editGrupo?.id === g.id ? (
              <span className="flex flex-1 flex-wrap items-center gap-2">
                <input className={campo} aria-label="Nome do grupo" value={editGrupo.nome}
                  onChange={(e) => setEditGrupo({ ...editGrupo, nome: e.target.value })} />
                <button className={botao} onClick={async () => { if (await enviar({ tipo: "grupo", id: g.id, areaId: g.areaId, nome: editGrupo.nome })) setEditGrupo(undefined); }}>Salvar</button>
                <button className={botaoSecundario} onClick={() => setEditGrupo(undefined)}>Cancelar</button>
              </span>
            ) : (
              <>
                <span className="min-w-0 break-words"><strong>{g.nome}</strong> <span className="text-sm text-gray-500">· {g.area?.nome ?? ""} · {g.membros?.length ?? 0} membro(s)</span></span>
                {gestor && (
                  <span className="flex gap-1.5">
                    <button className={iconeBtn} title="Editar grupo" aria-label={`Editar ${g.nome}`} onClick={() => setEditGrupo({ id: g.id, nome: g.nome })}><IconeLapiz /></button>
                    <button className={`${iconeBtn} text-red-600 hover:bg-red-50`} title="Excluir grupo" aria-label={`Excluir ${g.nome}`} onClick={() => void excluir({ tipo: "grupo_excluir", id: g.id }, `o grupo ${g.nome}`)}><IconeX /></button>
                  </span>
                )}
              </>
            )}
            <details className="mt-3 w-full border-t border-gray-100 pt-2">
              <summary className="cursor-pointer font-semibold">Membros do grupo ({g.membros?.length ?? 0})</summary>
              {g.membros && g.membros.length > 0 ? (
                <ul className="mt-2 divide-y divide-gray-100">
                  {g.membros.map((m) => {
                    const u = dados?.usuarios.find((x) => x.id === m.usuarioId);
                    return (
                      <li key={m.usuarioId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                        <span className="min-w-0 break-words font-medium">{u?.nome ?? m.usuarioId}</span>
                        <span className="flex items-center gap-2">
                          <select aria-label={`Papel de ${u?.nome ?? ""} no grupo`} disabled={!podeMembrosDoGrupo(g.id)} className="rounded-lg border border-gray-300 bg-white px-2 py-1.5 shadow-sm disabled:opacity-60"
                            value={m.papel}
                            onChange={(e) => void enviar({ tipo: "grupo_membro", grupoId: g.id, usuarioId: m.usuarioId, membro: true, papel: e.target.value })}>
                            <option value="MEMBRO">Membro</option>
                            <option value="LIDER">Líder</option>
                          </select>
                          {podeMembrosDoGrupo(g.id) && (
                            <button className={`${iconeBtn} text-red-600 hover:bg-red-50`} title="Remover do grupo" aria-label={`Remover ${u?.nome ?? "pessoa"} do grupo`}
                              onClick={() => void excluir({ tipo: "grupo_membro", grupoId: g.id, usuarioId: m.usuarioId, membro: false, papel: "MEMBRO" }, `${u?.nome ?? "esta pessoa"} do grupo ${g.nome}`)}>
                              <IconeX />
                            </button>
                          )}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="mt-2 text-sm text-gray-500">Nenhum membro ainda — adicione abaixo (pode marcar vários de uma vez).</p>
              )}

              {podeMembrosDoGrupo(g.id) && (
              <div className="mt-3 border-t border-gray-100 pt-3">
                <h4 className="font-semibold">Adicionar vários membros</h4>
                <p className="mt-0.5 text-sm text-gray-600">Marque quantas pessoas quiser (cantores, instrumentistas…) e clique uma vez em “Adicionar selecionados”. O papel de cada um (membro/líder) é ajustado na lista acima.</p>
                <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5">
                  {(dados?.usuarios ?? []).filter((u) => u.ativo && !g.membros?.some((m) => m.usuarioId === u.id)).map((u) => (
                    <label key={u.id} className="flex items-center gap-2">
                      <input type="checkbox" className="h-4 w-4"
                        checked={(selecaoMembros[g.id] ?? []).includes(u.id)}
                        onChange={(e) => setSelecaoMembros((p) => ({
                          ...p,
                          [g.id]: e.target.checked
                            ? [...(p[g.id] ?? []), u.id]
                            : (p[g.id] ?? []).filter((id) => id !== u.id),
                        }))} />
                      {u.nome}
                    </label>
                  ))}
                </div>
                {dados && dados.usuarios.filter((u) => u.ativo && !g.membros?.some((m) => m.usuarioId === u.id)).length === 0 && (
                  <p className="mt-2 text-sm text-gray-500">Todas as pessoas ativas já estão no grupo (ou não há pessoas ativas cadastradas).</p>
                )}
                <button className={`${botao} mt-3`} disabled={(selecaoMembros[g.id] ?? []).length === 0}
                  onClick={async () => {
                    const ids = selecaoMembros[g.id] ?? [];
                    if (ids.length && await enviar({ tipo: "grupo_membros_lote", grupoId: g.id, usuarioIds: ids, papel: "MEMBRO" }))
                      setSelecaoMembros((p) => ({ ...p, [g.id]: [] }));
                  }}>
                  Adicionar selecionados ({(selecaoMembros[g.id] ?? []).length})
                </button>
              </div>
              )}
            </details>
          </article>
        ))}
        {dados && dados.grupos.length === 0 && <p className={cartao}>Nenhum grupo cadastrado.</p>}
        {gestor && (
        <div className="flex flex-wrap gap-2">
          <select className="min-w-0 flex-1 basis-44 rounded-lg border border-gray-300 bg-white px-3 py-2.5 shadow-sm sm:min-w-44" aria-label="Ministério do grupo"
            value={novo["grupo-area"] ?? ""} onChange={(e) => setNovo({ ...novo, "grupo-area": e.target.value })}>
            <option value="">Ministério…</option>
            {dados?.areas.map((a) => <option key={a.id} value={a.id}>{a.nome}</option>)}
          </select>
          <input className={`${campo} min-w-0 flex-1`} placeholder="Novo grupo (ex.: Boa Obra)" value={novo["grupo-nome"] ?? ""}
            onChange={(e) => setNovo({ ...novo, "grupo-nome": e.target.value })} />
          <button className={botao} onClick={async () => {
            const areaId = novo["grupo-area"] ?? "";
            const nomeNovo = (novo["grupo-nome"] ?? "").trim();
            if (!areaId || nomeNovo.length < 2) { setOk(false); setMsg("Escolha o ministério e informe o nome do grupo."); return; }
            await enviar({ tipo: "grupo", areaId, nome: nomeNovo }, "grupo-nome");
          }}>Adicionar grupo</button>
        </div>
        )}
      </section>

      {/* ---------- Pessoas × funções ---------- */}
      <section className="space-y-3">
        <h2 className={tituloSecao}>Pessoas × funções</h2>
        <p className="text-sm text-gray-600">Marque as funções de cada pessoa. Isso define quem pode ser escalado (inclusive na escala manual) naquela função.</p>
        {dados?.usuarios.map((u) => (
          <details key={u.id} className={cartao}>
            <summary className="cursor-pointer break-words font-bold">
              {u.nome}{!u.ativo && <span className={`${selo} ml-2 bg-gray-200 text-gray-600`}>Inativo</span>}{" "}
              <span className="font-normal text-gray-500">· {u.email} · {u.funcoes.length} função(ões)</span>
            </summary>
            <div className="mt-3 space-y-2">
              {dados.areas.map((a) => (
                <div key={a.id}>
                  <h4 className="font-semibold text-gray-700">{a.nome}</h4>
                  <div className="flex flex-wrap gap-x-5 gap-y-1">
                    {a.funcoes.map((f) => (
                      <label key={f.id} className="flex items-center gap-2">
                        <input type="checkbox" className="h-4 w-4" disabled={!u.ativo || !podeFuncao(a.id)}
                          checked={u.funcoes.some((x) => x.funcaoId === f.id)}
                          onChange={(e) => void enviar({ tipo: "atribuir_funcao", usuarioId: u.id, funcaoId: f.id, atribuido: e.target.checked })} />
                        {f.nome}
                      </label>
                    ))}
                    {a.funcoes.length === 0 && <span className="text-sm text-gray-500">Sem funções.</span>}
                  </div>
                </div>
              ))}
            </div>
          </details>
        ))}
        {dados && dados.usuarios.length === 0 && <p className={cartao}>Nenhuma pessoa cadastrada.</p>}
      </section>

      {dados?.podeBackup && (
      <section className={`${cartao} space-y-3`}>
        <h2 className={tituloSecao}>Backup e restauração</h2>
        <p className="text-sm text-gray-600">
          Backup manual e completo do banco (arquivo .sql). Nenhum backup automático é guardado no servidor:
          o arquivo é gerado na hora do download e excluído em seguida. Guarde-o em local seguro.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <a className={botao} href={comBase("/api/config/backup")}>Baixar backup completo</a>
        </div>
        <div className="space-y-2 rounded-xl border border-gray-200 p-3">
          <p className="text-sm font-semibold text-gray-800">Restaurar backup</p>
          <p className="text-xs text-gray-600">
            A restauração substitui todos os dados atuais pelos dados do arquivo. Use apenas um backup
            gerado pelo próprio Voluntia. Digite <strong>RESTAURAR</strong> para confirmar.
          </p>
          <input type="file" accept=".sql,application/sql" className={campo} aria-label="Arquivo de backup (.sql)"
            onChange={(e) => setArquivoBackup(e.target.files?.[0] ?? null)} />
          <div className="flex flex-wrap items-center gap-2">
            <label className={`${rotulo} sr-only`} htmlFor="confirmar-restauracao">Confirmação</label>
            <input id="confirmar-restauracao" className={`${campo} max-w-52`} placeholder="RESTAURAR"
              value={confirmarRestauracao}
              onChange={(e) => setConfirmarRestauracao(e.target.value)} />
            <button className={botaoPerigo} disabled={restaurando} onClick={() => void restaurarBackup()}>
              {restaurando ? "Restaurando..." : "Restaurar backup"}
            </button>
          </div>
        </div>
      </section>
      )}
    </main>
  );
}
