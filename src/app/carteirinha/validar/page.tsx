"use client";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { fetchApi } from "@/lib/api-client";
import { cartao, botao, selo, rotuloPapel, comBase } from "@/lib/ui";

type Resultado = {
  valido: boolean;
  nome?: string;
  papel?: string;
  igreja?: string;
  ativo?: boolean;
  erro?: string;
};

function ValidarConteudo() {
  const params = useSearchParams();
  const token = params.get("token") ?? "";
  const [res, setRes] = useState<Resultado | null>(null);
  const [precisaLogin, setPrecisaLogin] = useState(false);

  useEffect(() => {
    if (!token) {
      setRes({ valido: false, erro: "QR Code sem token de validação." });
      return;
    }
    fetchApi(`/api/carteirinha/validar?token=${encodeURIComponent(token)}`)
      .then(async (r) => {
        if (r.status === 401) {
          setPrecisaLogin(true);
          return;
        }
        const j = await r.json().catch(() => ({ valido: false, erro: "Erro ao validar." }));
        setRes(j);
      })
      .catch(() => setRes({ valido: false, erro: "Não foi possível conectar ao servidor." }));
  }, [token]);

  if (precisaLogin) {
    return (
      <section className={`${cartao} space-y-3 text-center`}>
        <p className="font-semibold text-amber-800">Faça login no app para conferir esta carteirinha.</p>
        <Link href={comBase("/login")} className={`${botao} inline-block no-underline`}>Entrar no app</Link>
      </section>
    );
  }

  if (!res) return <p className={cartao}>Validando carteirinha…</p>;

  if (!res.valido) {
    return (
      <section className="rounded-2xl border border-red-200 bg-red-50 p-5 text-center text-red-800">
        <p className="text-lg font-bold">Carteirinha inválida ou expirada</p>
        <p className="mt-1 text-sm">{res.erro}</p>
      </section>
    );
  }

  return (
    <section className={`${cartao} space-y-3 border-2 border-emerald-500/40 text-center`}>
      <span className={`${selo} bg-emerald-100 font-semibold text-emerald-800`}>✓ Carteirinha válida</span>
      <p className="text-2xl font-bold text-indigo-900">{res.nome}</p>
      <div className="flex flex-wrap justify-center gap-2">
        {res.papel && <span className={`${selo} bg-indigo-100 font-semibold text-indigo-700`}>{rotuloPapel(res.papel)}</span>}
        <span className={`${selo} ${res.ativo ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-800"}`}>
          {res.ativo ? "Ativo" : "Inativo"}
        </span>
      </div>
      {res.igreja && <p className="text-sm text-gray-600">{res.igreja}</p>}
    </section>
  );
}

export default function ValidarCarteirinhaPage() {
  return (
    <main className="mx-auto w-full max-w-md space-y-4 p-4 sm:p-6">
      <h1 className="text-xl font-bold text-indigo-900">Conferência de Carteirinha</h1>
      <Suspense fallback={<p className={cartao}>Carregando…</p>}>
        <ValidarConteudo />
      </Suspense>
      <div className="text-center">
        <Link href={comBase("/")} className="text-sm text-indigo-700 underline">Voltar para o início</Link>
      </div>
    </main>
  );
}
