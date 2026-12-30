"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { fetchApi } from "@/lib/api-client";
import { cartao, botao, botaoSecundario, selo, rotuloPapel, comBase } from "@/lib/ui";

type Carteirinha = {
  nome: string; papel: string; ativo: boolean; foto?: string | null; funcoes?: string[];
  igreja: string; igrejaEndereco?: string | null; temLogo: boolean;
  qr: string; token: string; validade: string;
};

const fmt = (iso: string) =>
  new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(iso));

export default function CarteirinhaDigital() {
  const [carta, setCarta] = useState<Carteirinha>();
  const [erro, setErro] = useState("");

  useEffect(() => {
    (async () => {
      const me = await fetchApi("/api/auth/me");
      if (me.status === 401) return void (window.location.href = comBase("/login"));
      if (!me.ok) return setErro("Não foi possível identificar você.");
      const { usuario } = await me.json();
      const r = await fetchApi(`/api/membro/${usuario.id}/carteirinha`);
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return setErro(j.erro ?? "Não foi possível gerar a carteirinha.");
      setCarta(j.carteirinha);
    })();
  }, []);

  if (erro) return <main className="mx-auto w-full max-w-6xl p-4 sm:p-6"><p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 font-semibold text-red-800">{erro}</p></main>;
  if (!carta) return <main className="mx-auto w-full max-w-6xl p-4 sm:p-6"><p className={cartao}>Gerando carteirinha…</p></main>;

  return (
    <main className="mx-auto w-full max-w-6xl space-y-5 p-4 sm:p-6">
      <h1 className="text-2xl font-bold text-indigo-900">Carteirinha digital</h1>
      <p className="text-sm text-gray-600">
        Apresente o QR Code para conferência. O código é assinado, vale por 1 ano e pode ser lido pela câmera do celular.
      </p>

      <section className={`${cartao} mx-auto max-w-xl overflow-hidden border-2 border-indigo-900/15 p-0 shadow-lg print:shadow-none`}>
        <div className="bg-[#0B2545] px-5 py-4 text-white">
          <div className="flex items-center gap-3">
            {carta.temLogo && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={comBase("/api/logo")} alt="" className="h-12 w-12 shrink-0 rounded-xl bg-white object-contain p-1"
                onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }} />
            )}
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-teal-300">Carteira de Membro</p>
              <p className="truncate text-lg font-bold leading-tight">{carta.igreja}</p>
              {carta.igrejaEndereco && (
                <p className="mt-0.5 truncate text-xs text-blue-100/85">{carta.igrejaEndereco}</p>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-col items-center gap-5 p-5 sm:flex-row sm:items-stretch sm:justify-between">
          <div className="flex flex-1 flex-col items-center gap-3 text-center sm:flex-row sm:items-start sm:text-left">
            {carta.foto ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={carta.foto} alt={carta.nome}
                className="h-24 w-24 shrink-0 rounded-2xl border-2 border-indigo-100 object-cover shadow-sm" />
            ) : (
              <div className="flex h-24 w-24 shrink-0 items-center justify-center rounded-2xl bg-indigo-100 text-2xl font-bold text-indigo-800">
                {carta.nome.trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join("").toUpperCase()}
              </div>
            )}
            <div className="min-w-0 space-y-1.5">
              <p className="break-words text-xl font-bold leading-snug text-indigo-900">{carta.nome}</p>
              <div className="flex flex-wrap justify-center gap-1.5 sm:justify-start">
                <span className={`${selo} bg-indigo-100 font-semibold text-indigo-700`}>{rotuloPapel(carta.papel, (carta as { tipoNome?: string | null }).tipoNome)}</span>
                <span className={`${selo} ${carta.ativo ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-800"}`}>
                  {carta.ativo ? "Ativo" : "Inativo"}
                </span>
              </div>
              {carta.funcoes && carta.funcoes.length > 0 && (
                <p className="text-xs text-gray-600">
                  <strong>Funções:</strong> {carta.funcoes.join(", ")}
                </p>
              )}
              <p className="pt-1 text-xs text-gray-500">Válida até {fmt(carta.validade)}</p>
            </div>
          </div>

          <div className="flex shrink-0 flex-col items-center justify-center rounded-xl border border-gray-200 bg-white p-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={carta.qr} alt="QR Code da carteirinha" className="h-48 w-48 sm:h-52 sm:w-52" />
            <span className="mt-1 text-[10px] font-medium text-gray-400">Validação</span>
          </div>
        </div>
      </section>

      <div className="flex flex-wrap gap-2 print:hidden">
        <button className={botao} onClick={() => window.print()}>Imprimir / salvar em PDF</button>
        <Link className={`${botaoSecundario} inline-block no-underline`} href={comBase("/perfil")}>Editar foto no perfil</Link>
        <Link className={`${botaoSecundario} inline-block no-underline`} href={comBase("/")}>Voltar para o início</Link>
      </div>
    </main>
  );
}
