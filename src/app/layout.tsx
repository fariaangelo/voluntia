import "./globals.css";
import { Open_Sans, Poppins } from "next/font/google";
import { unstable_cache } from "next/cache";
import { comBase } from "@/lib/ui";
import { prisma } from "@/lib/prisma";
import { versaoInstalada } from "@/server/services/atualizacao.service";
import MenuPrincipal from "./MenuPrincipal";
import ServiceWorker from "./ServiceWorker";

const openSans = Open_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-open-sans",
  display: "swap",
});

const poppins = Poppins({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-poppins",
  display: "swap",
});

const obterIgreja = unstable_cache(
  async () => {
    const rows = await prisma.$queryRaw<{ nome: string; temLogo: boolean }[]>`
      SELECT nome, logo IS NOT NULL AS "temLogo" FROM igrejas ORDER BY "criadaEm" ASC LIMIT 1`;
    return rows[0] ?? null;
  },
  ["layout-igreja"],
  { revalidate: 60, tags: ["igreja"] }
);

export const metadata = {
  title: "Voluntia",
  description: "Voluntia — Pessoas em Serviço: escalas, cultos e louvores da igreja",
  // Sem isto o Next gera href="/manifest.webmanifest" (raiz), que 404 neste deploy sob /escala.
  manifest: comBase("/manifest.webmanifest"),
  icons: {
    icon: comBase("/icons/voluntia-icone-192.png"),
    apple: comBase("/icons/voluntia-icone-180.png"),
  },
};

export const viewport = { themeColor: "#0B2545" };
export const dynamic = "force-dynamic"; // o logo vem do banco

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Uma instalação por igreja.
  const nome = "Voluntia";
  let igreja: { nome: string; temLogo: boolean } | null = null;
  try {
    // Só pergunta se há logo (sem trazer o base64): a imagem vem de /api/logo, com cache.
    igreja = await obterIgreja();
  } catch (e) {
    // Não derruba a página se o banco estiver fora, mas deixa o erro visível no log
    // (foi assim que a falta da coluna "logo" ficou invisível por um tempo).
    console.error("layout: não foi possível carregar nome/logo da igreja", e);
  }
  return (
    <html lang="pt-BR" className={`${openSans.variable} ${poppins.variable}`} suppressHydrationWarning>
      <body className="text-[15px] leading-normal">
        {/* Tema claro/escuro salvo: aplica antes da primeira pintura (evita flash) */}
        <script dangerouslySetInnerHTML={{ __html: `try{var t=localStorage.getItem('tema');if(t==='escuro'||(!t&&window.matchMedia('(prefers-color-scheme: dark)').matches))document.documentElement.classList.add('dark')}catch(e){}` }} />
        <header className="topo print:hidden">
          <MenuPrincipal igreja={igreja} nome={nome} />
        </header>
        <ServiceWorker />
        {children}
        <footer className="mx-auto w-full max-w-6xl px-4 pb-6 pt-2 text-center text-xs text-gray-500 print:hidden">
          Voluntia <strong className="font-semibold text-gray-600">v{versaoInstalada()}</strong> · Desenvolvido por Ângelo Faria · Distribuído sob a licença{" "}
          <a className="underline hover:text-indigo-700" href="https://polyformproject.org/licenses/noncommercial/1.0.0" target="_blank" rel="noreferrer">
            PolyForm Noncommercial 1.0.0
          </a>
        </footer>
        <div className="h-20 md:hidden" aria-hidden />
      </body>
    </html>
  );
}
