// Agendador interno do Voluntia: envia lembretes de escala 1 dia antes.
// Roda no processo Node do Next (container persistente) a cada 30 minutos; a
// chave única de cada lembrete evita duplicidade mesmo com reinícios/sobreposição.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const g = globalThis as typeof globalThis & { __voluntiaLembretes?: boolean };
  if (g.__voluntiaLembretes) return;
  g.__voluntiaLembretes = true;

  const rodar = async () => {
    try {
      const { enviarLembretesEscala } = await import("./server/services/notificacao.service");
      const r = await enviarLembretesEscala();
      if (r.criadas > 0) console.log(`[lembretes-escala] ${r.criadas} lembrete(s) enviado(s) de ${r.verificadas} escala(s).`);
    } catch (e) {
      console.error("[lembretes-escala] erro:", e);
    }
  };

  setTimeout(() => void rodar(), 15_000);
  setInterval(() => void rodar(), 30 * 60_000);
}
