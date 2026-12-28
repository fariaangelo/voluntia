"use client";
import { useEffect, useState } from "react";
import { fetchApi } from "@/lib/api-client";
import { cartao, botao, selo, rotuloPapel, comBase } from "@/lib/ui";

type Carteirinha = {
  nome: string; papel: string; ativo: boolean; igreja: string; temLogo: boolean;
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

  if (erro) return <main className="mx-auto w-full max-w-4xl p-4 sm:p-6"><p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 font-semibold text-red-800">{erro}</p></main>;
  if (!carta) return <main className="mx-auto w-full max-w-4xl p-4 sm:p-6"><p className={cartao}>Gerando carteirinha…</p></main>;

  return (
    <main className="mx-auto w-full max-w-4xl space-y-5 p-4 sm:p-6">
      <h1 className="text-2xl font-bold text-indigo-900">Carteirinha digital</h1>
      <p className="text-sm text-gray-600">
        Apresente o QR Code para conferência. O código é assinado e vale por 1 ano — quem confere precisa estar
        logado no app.
      </p>

      <section className={`${cartao} overflow-hidden p-0`}>
        <div className="bg-indigo-900 px-5 py-4 text-white">
          <div className="flex items-center gap-3">
            {carta.temLogo && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={comBase("/api/logo")} alt="" className="h-10 w-10 rounded-lg bg-white object-contain p-0.5"
                onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }} />
            )}
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold uppercase tracking-wide text-indigo-200">{carta.igreja}</p>
              <p className="truncate text-lg font-bold">Voluntia</p>
            </div>
          </div>
        </div>

        <div className="space-y-4 px-5 py-5 text-center">
          <div>
            <p className="text-xl font-bold text-indigo-900">{carta.nome}</p>
            <p className="mt-1">
              <span className={`${selo} bg-indigo-100 font-semibold text-indigo-700`}>{rotuloPapel(carta.papel)}</span>
              {!carta.ativo && <span className={`${selo} ml-1 bg-red-100 text-red-800`}>inativo</span>}
            </p>
          </div>

          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={carta.qr} alt="QR Code da carteirinha" className="mx-auto h-56 w-56 rounded-xl border border-gray-200" />

          <p className="text-sm text-gray-500">Válida até {fmt(carta.validade)}</p>
        </div>
      </section>

      <div className="flex flex-wrap gap-2">
        <button className={botao} onClick={() => window.print()}>Imprimir / salvar em PDF</button>
        <a className={`${botao} inline-block no-underline`} href={comBase("/")}>Voltar para a início</a>
      </div>
    </main>
  );
}
