const DIA = 86_400_000;
// Semanas contadas de segunda a domingo: sexta e domingo do mesmo fim de semana caem juntos.
const semana = (d: Date) => Math.floor((d.getTime() / DIA + 3) / 7);

export function indiceRodizio(data: Date, ancora: Date, aCadaSemanas: number, total: number) {
  const passos = Math.floor((semana(data) - semana(ancora)) / aCadaSemanas);
  return ((passos % total) + total) % total;
}

// Escolhe `quantidade` pessoas a partir de `inicio` (rodízio), pulando quem
// está indisponível na data. Volta no máximo uma volta completa na lista.
export function escolherPessoas(
  usuarioIds: string[],
  inicio: number,
  quantidade: number,
  disponivel: (usuarioId: string) => boolean,
): string[] {
  if (!usuarioIds.length || quantidade <= 0) return [];
  const escolhidos: string[] = [];
  for (let i = 0; i < usuarioIds.length && escolhidos.length < quantidade; i++) {
    const id = usuarioIds[(inicio + i) % usuarioIds.length];
    if (disponivel(id)) escolhidos.push(id);
  }
  return escolhidos;
}

export type PeriodoIndisponivel = { usuarioId: string; inicio: string; fim: string }; // "YYYY-MM-DD" (data local)

export type RegraFamiliaItem = {
  usuarioAId: string;
  usuarioBId: string;
  tipo: "SEMPRE_JUNTOS" | "NUNCA_JUNTOS" | string;
};

export type RegraFamiliaGrupo = {
  tipo: "SEMPRE_JUNTOS" | "NUNCA_JUNTOS" | string;
  membros: string[];
};

// Regras antigas (par a par) continuam valendo junto com os grupos familiares novos.
export function normalizarParesFamilia(pares: RegraFamiliaItem[]): RegraFamiliaGrupo[] {
  return pares
    .map((p) => ({ tipo: p.tipo, membros: [p.usuarioAId, p.usuarioBId] }))
    .filter((g) => g.membros.length >= 2);
}

/**
 * Filtra/prioriza candidatos com base nas regras de família:
 * - NUNCA_JUNTOS: remove candidato se o par já está escalado no mesmo culto.
 * - SEMPRE_JUNTOS: coloca na frente quem tem par já escalado no mesmo culto.
 */
export function aplicarRegrasFamilia(
  candidatos: string[],
  jaEscaladosNoEvento: Set<string>,
  regras: RegraFamiliaItem[],
): string[] {
  const proibidos = new Set<string>();
  const priorizados = new Set<string>();
  for (const r of regras) {
    const aNoEvento = jaEscaladosNoEvento.has(r.usuarioAId);
    const bNoEvento = jaEscaladosNoEvento.has(r.usuarioBId);
    if (r.tipo === "NUNCA_JUNTOS") {
      if (aNoEvento) proibidos.add(r.usuarioBId);
      if (bNoEvento) proibidos.add(r.usuarioAId);
    } else if (r.tipo === "SEMPRE_JUNTOS") {
      if (aNoEvento) priorizados.add(r.usuarioBId);
      if (bNoEvento) priorizados.add(r.usuarioAId);
    }
  }
  const filtrados = candidatos.filter((id) => !proibidos.has(id));
  if (priorizados.size === 0) return filtrados;
  return [
    ...filtrados.filter((id) => priorizados.has(id)),
    ...filtrados.filter((id) => !priorizados.has(id)),
  ];
}

// Compara como texto: datas ISO "YYYY-MM-DD" ordenam igual ao calendário.
export function indisponivelEm(periodos: PeriodoIndisponivel[], usuarioId: string, dataIsoLocal: string): boolean {
  return periodos.some((p) => p.usuarioId === usuarioId && p.inicio <= dataIsoLocal && dataIsoLocal <= p.fim);
}
