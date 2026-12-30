import { prisma } from "@/lib/prisma";
import { HttpError } from "@/server/http";
import {
  exigir, podeAdministrar, podeAcesso, ehPastor, ehLiderLouvorEfetivo, podeMontarRepertorio, podeEscalarArea, podeResponderEscala, ehLiderDe,
  type Contexto,
} from "@/server/auth/permissoes";
import { registrarAuditoria } from "@/server/audit";
import type { Prisma } from "@prisma/client";
import {
  indisponivelEm, indiceRodizio, normalizarParesFamilia,
  type PeriodoIndisponivel, type RegraFamiliaGrupo,
} from "./rodizio";
import { dataLocalISO, janelaProximas4Semanas } from "@/lib/janela-escalas";
import { ehFuncaoVocal } from "@/lib/vocal";
import { normalizarNome } from "@/lib/normalizar-nome";
import type { ModalidadeCulto } from "@/lib/modalidade";
import {
  notificarEscalaAtribuida, notificarEscalaRemovida, notificarEscalaAlterada,
  notificarEscalaCancelada, notificarEscalasGeradas,
} from "./notificacao.service";

type VagaModeloAuto = {
  funcaoId: string; quantidade: number; ativaPorPadrao: boolean;
  funcao: { nome: string };
};
type RegraModeloAuto = {
  funcaoId: string; tipo: string; grupoId: string | null; ancora: Date | null; aCadaSemanas: number;
  pessoas: { usuarioId: string }[];
};

type PlanoVaga = {
  funcaoId: string;
  grupoId: string | null;
  quantidade: number;
  ordem: string[];
  selecionados: string[];
};

export function montarEscalasAutomaticas(
  vagas: VagaModeloAuto[],
  regras: RegraModeloAuto[],
  gruposDoEvento: string[],
  data: Date,
  iso: string,
  periodos: PeriodoIndisponivel[],
  familia: RegraFamiliaGrupo[] = [],
) {
  const planos: PlanoVaga[] = [];
  for (const v of vagas) {
    if (!v.ativaPorPadrao) continue;
    const r = regras.find((x) => x.funcaoId === v.funcaoId);
    if (!r || !r.pessoas.length) continue;
    const pessoas = r.pessoas.map((p) => p.usuarioId);
    const ini = r.tipo === "RODIZIO" ? indiceRodizio(data, r.ancora ?? data, r.aCadaSemanas, pessoas.length) : 0;
    const ordem = pessoas.map((_, i) => pessoas[(ini + i) % pessoas.length]);
    const ehVocal = ehFuncaoVocal(v.funcao.nome);
    // Regra FIXA: entram todas as pessoas da lista, em qualquer função (nenhuma fica travada).
    // Em RODIZIO, a quantidade da vaga continua definindo quantos são escolhidos por vez.
    const quantidade = Math.min(r.tipo === "FIXO" ? pessoas.length : v.quantidade, pessoas.length);
    // Vocal fica no grupo da regra quando ele toca neste culto; instrumentos são do culto todo.
    const grupoId = ehVocal && r.grupoId && gruposDoEvento.includes(r.grupoId) ? r.grupoId : null;
    planos.push({ funcaoId: v.funcaoId, grupoId, quantidade, ordem, selecionados: [] });
  }

  const regrasNunca = familia
    .filter((f) => f.tipo === "NUNCA_JUNTOS" && f.membros.length >= 2)
    .map((f) => [...new Set(f.membros)]);
  const regrasSempre = familia
    .filter((f) => f.tipo === "SEMPRE_JUNTOS" && f.membros.length >= 2)
    .map((f) => [...new Set(f.membros)]);

  const noEvento = () => new Set(planos.flatMap((p) => p.selecionados));
  const disponivel = (usuarioId: string) => !indisponivelEm(periodos, usuarioId, iso);
  const conflitaNunca = (usuarioId: string, escalados: Set<string>) =>
    regrasNunca.some((g) => g.includes(usuarioId) && g.some((m) => m !== usuarioId && escalados.has(m)));
  const parceirosSempre = (usuarioId: string) =>
    regrasSempre.filter((g) => g.includes(usuarioId)).flatMap((g) => g.filter((m) => m !== usuarioId));

  // Primeira passada: rodízio/fixo de cada vaga, respeitando indisponibilidade,
  // "nunca juntos" e priorizando parceiros de "sempre juntos" já escalados no culto.
  for (const plano of planos) {
    const escalados = noEvento();
    while (plano.selecionados.length < plano.quantidade) {
      const naVaga = new Set(plano.selecionados);
      const restantes = plano.ordem.filter((id) =>
        !naVaga.has(id) && disponivel(id) && !conflitaNunca(id, escalados),
      );
      if (!restantes.length) break;
      const parceiro = restantes.find((id) =>
        parceirosSempre(id).some((p) => escalados.has(p)),
      );
      const escolhido = parceiro ?? restantes[0];
      plano.selecionados.push(escolhido);
      escalados.add(escolhido);
    }
  }

  // "Sempre juntos": se um membro do grupo foi escalado, inclui os demais no
  // mesmo culto quando houver vaga/função compatível (com sobra ou substituindo
  // alguém que não esteja preso a outro grupo "sempre juntos").
  for (const grupo of regrasSempre) {
    const escalados = noEvento();
    if (!grupo.some((m) => escalados.has(m))) continue;
    for (const membro of grupo) {
      const atuais = noEvento();
      if (atuais.has(membro) || !disponivel(membro) || conflitaNunca(membro, atuais)) continue;
      const elegiveis = planos.filter((p) => p.ordem.includes(membro) && !p.selecionados.includes(membro));
      if (!elegiveis.length) continue;
      const comSobra = elegiveis.find((p) => p.selecionados.length < p.quantidade);
      if (comSobra) {
        comSobra.selecionados.push(membro);
        continue;
      }
      const protegidos = new Set<string>();
      for (const g of regrasSempre) {
        if (g.some((m) => atuais.has(m))) g.forEach((m) => protegidos.add(m));
      }
      for (const plano of elegiveis) {
        let pos = -1;
        for (let i = plano.selecionados.length - 1; i >= 0; i--) {
          if (!protegidos.has(plano.selecionados[i])) { pos = i; break; }
        }
        if (pos === -1) continue;
        plano.selecionados[pos] = membro;
        break;
      }
    }
  }

  return planos.flatMap((p) =>
    p.selecionados.map((usuarioId) => ({ usuarioId, funcaoId: p.funcaoId, grupoId: p.grupoId })),
  );
}

async function carregarRegrasFamilia(igrejaId: string): Promise<RegraFamiliaGrupo[]> {
  const [grupos, pares] = await Promise.all([
    prisma.grupoFamiliar.findMany({
      where: { igrejaId },
      include: { membros: { select: { usuarioId: true } } },
    }),
    prisma.regraFamilia.findMany({ where: { igrejaId } }),
  ]);
  return [
    ...grupos
      .map((g) => ({ tipo: g.tipo, membros: g.membros.map((m) => m.usuarioId) }))
      .filter((g) => g.membros.length >= 2),
    ...normalizarParesFamilia(pares),
  ];
}

export async function gerarProximas4Semanas(
  ctx: Contexto, agora: Date = new Date(), opcoes?: { recriarExcluidos?: boolean },
) {
  exigir(podeAcesso(ctx, "escalas"));
  const janela = janelaProximas4Semanas(agora);
  let recriadosExcluidos = 0;
  if (opcoes?.recriarExcluidos) {
    // Exclusão de culto é lógica (cancelado=true) para não voltar sozinho na geração.
    // Quando o admin pede explicitamente para recriar, apaga esses cancelados da janela.
    const apagados = await prisma.evento.deleteMany({
      where: {
        igrejaId: ctx.igrejaId,
        cancelado: true,
        OR: [
          { dataHora: { gte: janela.inicio, lt: janela.fim } },
          { dataPrevista: { gte: janela.inicio, lt: janela.fim } },
        ],
      },
    });
    recriadosExcluidos = apagados.count;
  }
  const modelos = await prisma.cultoModelo.findMany({
    where: { igrejaId: ctx.igrejaId, ativo: true },
    include: {
      grupos: true,
      vagas: { include: { funcao: { select: { nome: true } } } },
      regras: { include: { pessoas: { orderBy: { ordem: "asc" } } } },
    },
  });
  // Indisponibilidades do período: quem está de férias/ausente é pulado na geração.
  const [brutas, regrasFamilia] = await Promise.all([
    prisma.indisponibilidade.findMany({
      where: {
        usuario: { igrejaId: ctx.igrejaId },
        dataInicio: { lte: janela.fim }, dataFim: { gte: janela.inicio },
      },
      select: { usuarioId: true, dataInicio: true, dataFim: true },
    }),
    carregarRegrasFamilia(ctx.igrejaId),
  ]);
  const periodos: PeriodoIndisponivel[] = brutas.map((p) => ({
    usuarioId: p.usuarioId,
    inicio: p.dataInicio.toISOString().slice(0, 10),
    fim: p.dataFim.toISOString().slice(0, 10),
  }));

  let criados = 0;
  let vagasAdicionadas = 0;
  const avisosGerados: { usuarioId: string; titulo: string; dataHora: Date; funcaoNome: string }[] = [];
  for (const iso of janela.datas) {
    const data = new Date(`${iso}T00:00:00Z`);
    for (const m of modelos.filter((x) => x.diaSemana === data.getUTCDay())) {
      const dataHora = new Date(`${iso}T${m.hora}:00-03:00`);
      if (dataHora < new Date()) continue;
      // Não duplica pela data prevista do modelo: culto movido ou cancelado
      // continua ocupando a vaga original e não é recriado na geração.
      const inicioPrevisto = new Date(`${iso}T00:00:00Z`);
      const existente = await prisma.evento.findFirst({
        where: { modeloId: m.id, dataPrevista: { gte: inicioPrevisto, lt: new Date(inicioPrevisto.getTime() + 86_400_000) } },
        select: { id: true, cancelado: true },
      });
      if (existente) {
        // Culto já gerado: completa vagas que entraram no modelo depois (ex.: Violino),
        // sem apagar ajustes já feitos naquele culto.
        if (!existente.cancelado) {
          const vagasDoEvento = await prisma.eventoVaga.findMany({
            where: { eventoId: existente.id }, select: { funcaoId: true },
          });
          const ids = new Set(vagasDoEvento.map((v) => v.funcaoId));
          const faltantes = m.vagas.filter((v) => !ids.has(v.funcaoId));
          if (faltantes.length) {
            await prisma.eventoVaga.createMany({
              data: faltantes.map((v) => ({
                eventoId: existente.id, funcaoId: v.funcaoId, quantidade: v.quantidade,
                obrigatoria: v.obrigatoria, ativa: v.ativaPorPadrao,
              })),
              skipDuplicates: true,
            });
            vagasAdicionadas += faltantes.length;
          }
        }
        continue;
      }

      const escalas = montarEscalasAutomaticas(
        m.vagas, m.regras, m.grupos.map((g) => g.grupoId), data, iso, periodos, regrasFamilia,
      );
      const nomesFuncao = new Map(m.vagas.map((v) => [v.funcaoId, v.funcao.nome]));
      for (const e of escalas) {
        avisosGerados.push({
          usuarioId: e.usuarioId, titulo: m.nome, dataHora,
          funcaoNome: nomesFuncao.get(e.funcaoId) ?? "Escala",
        });
      }
      await prisma.evento.create({
        data: {
          igrejaId: ctx.igrejaId, modeloId: m.id, titulo: m.nome, dataHora,
          dataPrevista: inicioPrevisto, santaCeia: m.santaCeia, modalidade: m.modalidade,
          grupos: { create: m.grupos.map((g, idx) => ({ grupoId: g.grupoId, ordem: idx })) },
          vagas: { create: m.vagas.map((v) => ({ funcaoId: v.funcaoId, quantidade: v.quantidade, obrigatoria: v.obrigatoria, ativa: v.ativaPorPadrao })) },
          escalas: { create: escalas },
        },
      });
      criados++;
    }
  }
  await registrarAuditoria({
    usuarioId: ctx.id, entidade: "escala", entidadeId: `${janela.inicioISO}..${janela.fimISO}`,
    acao: "gerar_proximas_4_semanas",
    detalhes: { criados, vagasAdicionadas, recriadosExcluidos, inicio: janela.inicioISO, fim: janela.fimISO },
  });
  await notificarEscalasGeradas(ctx.igrejaId, avisosGerados);
  return { criados, vagasAdicionadas, recriadosExcluidos, inicio: janela.inicioISO, fim: janela.fimISO };
}

// Somente cultos a partir do dia atual (o culto do dia só some na virada para o
// dia seguinte) dentro das próximas 4 semanas. Os dias exibidos são derivados dos
// eventos cadastrados (inclusive excepcionais em outro dia da semana).
export async function listarProximas(ctx: Contexto, agora: Date = new Date()) {
  const janela = janelaProximas4Semanas(agora);
  // Completa automaticamente vagas que entraram no culto-modelo depois que o culto
  // foi gerado (ex.: Violino cadastrado no modelo) — sem precisar gerar de novo.
  // Não mexe em vagas já existentes nem nas quantidades ajustadas naquele culto.
  const eventosJanela = await prisma.evento.findMany({
    where: {
      igrejaId: ctx.igrejaId, cancelado: false, modeloId: { not: null },
      dataHora: { gte: janela.inicio, lt: janela.fim },
    },
    select: { id: true, modeloId: true },
  });
  if (eventosJanela.length) {
    const modelos = await prisma.cultoModelo.findMany({
      where: {
        igrejaId: ctx.igrejaId, ativo: true,
        id: { in: [...new Set(eventosJanela.map((e) => e.modeloId!).filter(Boolean))] },
      },
      include: { vagas: true },
    });
    const vagasPorModelo = new Map(modelos.map((m) => [m.id, m.vagas]));
    const existentes = await prisma.eventoVaga.findMany({
      where: { eventoId: { in: eventosJanela.map((e) => e.id) } },
      select: { eventoId: true, funcaoId: true },
    });
    const idsPorEvento = new Map<string, Set<string>>();
    for (const v of existentes) {
      if (!idsPorEvento.has(v.eventoId)) idsPorEvento.set(v.eventoId, new Set());
      idsPorEvento.get(v.eventoId)!.add(v.funcaoId);
    }
    const faltantes = eventosJanela.flatMap((e) =>
      (e.modeloId ? vagasPorModelo.get(e.modeloId) ?? [] : [])
        .filter((v) => !idsPorEvento.get(e.id)?.has(v.funcaoId))
        .map((v) => ({
          eventoId: e.id, funcaoId: v.funcaoId, quantidade: v.quantidade,
          obrigatoria: v.obrigatoria, ativa: v.ativaPorPadrao,
        })),
    );
    if (faltantes.length) {
      await prisma.eventoVaga.createMany({ data: faltantes, skipDuplicates: true });
      await registrarAuditoria({
        usuarioId: ctx.id, entidade: "escala", entidadeId: `${janela.inicioISO}..${janela.fimISO}`,
        acao: "sincronizar_vagas_modelo",
        detalhes: { vagasAdicionadas: faltantes.length, eventos: [...new Set(faltantes.map((f) => f.eventoId))] },
      });
    }
  }
  const eventos = await prisma.evento.findMany({
    where: { igrejaId: ctx.igrejaId, cancelado: false, dataHora: { gte: janela.inicio, lt: janela.fim } },
    orderBy: { dataHora: "asc" },
    include: {
      vagas: { where: { ativa: true }, include: { funcao: true } },
      escalas: { include: { usuario: { select: { nome: true } }, grupo: { select: { nome: true } } } },
      grupos: { select: { grupoId: true, ordem: true }, orderBy: { ordem: "asc" } },
      musicas: {
        orderBy: { ordem: "asc" },
        include: {
          musica: { select: { id: true, titulo: true, artista: true, tomOriginal: true } },
          grupo: { select: { id: true, nome: true } },
        },
      },
    },
  });
  const eventosNormalizados = eventos.map((e) => ({
    ...e,
    musicas: e.musicas.map((im) => ({
      ...im,
      musica: {
        ...im.musica,
        titulo: normalizarNome(im.musica.titulo),
        artista: im.musica.artista ? normalizarNome(im.musica.artista) : im.musica.artista,
      },
    })),
  }));
  const excluidos = await prisma.evento.count({
    where: {
      igrejaId: ctx.igrejaId, cancelado: true,
      OR: [
        { dataHora: { gte: janela.inicio, lt: janela.fim } },
        { dataPrevista: { gte: janela.inicio, lt: janela.fim } },
      ],
    },
  });
  return { eventos: eventosNormalizados, periodo: { inicio: janela.inicioISO, fim: janela.fimISO }, excluidos };
}

// Gestor, coordenador da área, líder de um grupo do culto ou líder de louvor
// (este só em funções de áreas que têm grupos de louvor) pode escalar manualmente.
async function exigirPodeEscalar(ctx: Contexto, areaId: string, grupoIds: string[]) {
  let ehLouvor = false;
  if (ehLiderLouvorEfetivo(ctx))
    ehLouvor = (await prisma.grupo.count({ where: { areaId } })) > 0;
  exigir(
    podeEscalarArea(ctx, areaId) || grupoIds.some((g) => ehLiderDe(ctx, g)) || ehLouvor,
    "Você não pode escalar este culto.",
  );
}

export async function atribuir(
  ctx: Contexto,
  dados: { eventoId: string; usuarioId: string; funcaoId: string; grupoId?: string | null },
) {
  const evento = await prisma.evento.findFirst({
    where: { id: dados.eventoId, igrejaId: ctx.igrejaId },
    include: { grupos: true },
  });
  if (!evento) throw new HttpError(404, "Culto não encontrado.");
  const vaga = await prisma.eventoVaga.findFirst({
    where: { eventoId: evento.id, funcaoId: dados.funcaoId, ativa: true },
    include: { funcao: true },
  });
  if (!vaga) throw new HttpError(400, "Esta função não tem vaga ativa neste culto.");

  // Vocal é do grupo de louvor: exige um grupo selecionado neste culto.
  // Instrumentos (levitas) e demais funções são do culto todo (grupoId nulo).
  const vocal = ehFuncaoVocal(vaga.funcao.nome);
  let grupoId: string | null = null;
  if (vocal) {
    if (!dados.grupoId) throw new HttpError(400, "Escolha o grupo de louvor deste vocal.");
    if (!evento.grupos.some((g) => g.grupoId === dados.grupoId))
      throw new HttpError(400, "Este grupo de louvor não está selecionado neste culto.");
    grupoId = dados.grupoId;
    await exigirPodeEscalar(ctx, vaga.funcao.areaId, [grupoId]);
  } else {
    await exigirPodeEscalar(ctx, vaga.funcao.areaId, evento.grupos.map((g) => g.grupoId));
  }

  const usuario = await prisma.usuario.findFirst({ where: { id: dados.usuarioId, igrejaId: ctx.igrejaId } });
  if (!usuario) throw new HttpError(404, "Pessoa não encontrada.");
  if (!usuario.ativo) throw new HttpError(400, "Pessoa inativa não pode ser escalada.");
  if (!(await prisma.usuarioFuncao.findUnique({
    where: { usuarioId_funcaoId: { usuarioId: usuario.id, funcaoId: vaga.funcaoId } },
  }))) throw new HttpError(400, `${usuario.nome} não tem a função ${vaga.funcao.nome} cadastrada.`);
  if (vocal && grupoId && !(await prisma.grupoMembro.findUnique({
    where: { grupoId_usuarioId: { grupoId, usuarioId: usuario.id } },
  }))) throw new HttpError(400, `${usuario.nome} não é membro deste grupo de louvor. Vocal só pode ser escalado no próprio grupo.`);

  // Vocal pode cantar em mais de um grupo no mesmo culto: só bloqueia repetir
  // o mesmo grupo (ou uma atribuição antiga sem grupo). Instrumentos: uma vez por culto.
  const existentes = await prisma.escala.findMany({
    where: { eventoId: evento.id, usuarioId: usuario.id, funcaoId: vaga.funcaoId },
    select: { grupoId: true },
  });
  const jaEscalado = vocal
    ? existentes.some((x) => x.grupoId === grupoId || x.grupoId === null)
    : existentes.length > 0;
  if (jaEscalado)
    throw new HttpError(409, vocal
      ? `${usuario.nome} já está escalado como vocal deste grupo neste culto.`
      : `${usuario.nome} já está escalado nesta função neste culto.`);

  // Nenhuma função é travada na atribuição manual: qualquer função cadastrada
  // (instrumento, vocal, pastor etc.) pode ter vários músicos/pessoas no mesmo culto.
  // A quantidade da vaga continua valendo apenas como referência da geração automática.

  const dia = new Date(`${dataLocalISO(evento.dataHora)}T00:00:00Z`);
  if (await prisma.indisponibilidade.findFirst({
    where: { usuarioId: usuario.id, dataInicio: { lte: dia }, dataFim: { gte: dia } },
  })) throw new HttpError(400, `${usuario.nome} está indisponível nesta data.`);

  const escala = await prisma.escala.create({
    data: { eventoId: evento.id, usuarioId: usuario.id, funcaoId: vaga.funcaoId, grupoId },
    include: { usuario: { select: { nome: true } }, funcao: { select: { nome: true } }, grupo: { select: { nome: true } } },
  });
  await registrarAuditoria({
    usuarioId: ctx.id, entidade: "escala", entidadeId: escala.id, acao: "atribuir",
    detalhes: { eventoId: evento.id, escaladoId: usuario.id, funcaoId: vaga.funcaoId, grupoId },
  });
  await notificarEscalaAtribuida(ctx.igrejaId, {
    usuario,
    evento: { titulo: evento.titulo, dataHora: evento.dataHora },
    funcaoNome: vaga.funcao.nome,
    grupoNome: escala.grupo?.nome ?? null,
  });
  return escala;
}

// Ajusta quantas pessoas cabem numa vaga deste culto (ex.: 1 -> 3 vocais).
// Não pode ficar menor que o número de já escalados na função.
export async function ajustarVaga(
  ctx: Contexto, dados: { eventoId: string; funcaoId: string; quantidade: number },
) {
  const evento = await prisma.evento.findFirst({
    where: { id: dados.eventoId, igrejaId: ctx.igrejaId },
    include: { grupos: true },
  });
  if (!evento) throw new HttpError(404, "Culto não encontrado.");
  const vaga = await prisma.eventoVaga.findFirst({
    where: { eventoId: evento.id, funcaoId: dados.funcaoId },
    include: { funcao: true },
  });
  if (!vaga) throw new HttpError(404, "Vaga não encontrada neste culto.");
  await exigirPodeEscalar(ctx, vaga.funcao.areaId, evento.grupos.map((g) => g.grupoId));
  const escalados = await prisma.escala.count({ where: { eventoId: evento.id, funcaoId: vaga.funcaoId } });
  if (dados.quantidade < escalados)
    throw new HttpError(400, `Não dá para reduzir: já há ${escalados} pessoa(s) escalada(s) como ${vaga.funcao.nome} neste culto. Remova alguém antes.`);
  const atualizada = await prisma.eventoVaga.update({
    where: { id: vaga.id }, data: { quantidade: dados.quantidade },
  });
  await registrarAuditoria({
    usuarioId: ctx.id, entidade: "escala", entidadeId: evento.id, acao: "ajustar_vaga",
    detalhes: { funcaoId: vaga.funcaoId, de: vaga.quantidade, para: dados.quantidade },
  });
  return atualizada;
}

// Adiciona (ou ativa) uma vaga de função neste culto específico — ex.: membro novo
// que toca violino, mas o culto de amanhã foi gerado antes de a vaga existir no modelo.
export async function adicionarVagaAoCulto(
  ctx: Contexto, dados: { eventoId: string; funcaoId: string; quantidade?: number },
) {
  const evento = await prisma.evento.findFirst({
    where: { id: dados.eventoId, igrejaId: ctx.igrejaId, cancelado: false },
    include: { grupos: true },
  });
  if (!evento) throw new HttpError(404, "Culto não encontrado.");
  const funcao = await prisma.funcao.findFirst({
    where: { id: dados.funcaoId, area: { igrejaId: ctx.igrejaId } },
  });
  if (!funcao) throw new HttpError(404, "Função não encontrada.");
  await exigirPodeEscalar(ctx, funcao.areaId, evento.grupos.map((g) => g.grupoId));

  const vagaDoModelo = evento.modeloId
    ? await prisma.cultoModeloVaga.findUnique({
        where: { modeloId_funcaoId: { modeloId: evento.modeloId, funcaoId: funcao.id } },
      })
    : null;
  const quantidade = dados.quantidade ?? vagaDoModelo?.quantidade ?? 1;
  const vaga = await prisma.eventoVaga.upsert({
    where: { eventoId_funcaoId: { eventoId: evento.id, funcaoId: funcao.id } },
    update: { ativa: true, quantidade: Math.max(quantidade, 1) },
    create: {
      eventoId: evento.id, funcaoId: funcao.id, quantidade,
      obrigatoria: vagaDoModelo?.obrigatoria ?? true, ativa: true,
    },
    include: { funcao: { select: { nome: true } } },
  });
  await registrarAuditoria({
    usuarioId: ctx.id, entidade: "escala", entidadeId: evento.id, acao: "adicionar_vaga",
    detalhes: { funcaoId: funcao.id, funcao: funcao.nome, quantidade: vaga.quantidade },
  });
  return vaga;
}

// Edita um culto já gerado: data, horário, título, Santa Ceia, local, link e observações.
// Quem pode: gestor, pastor, líder de louvor ou líder de um dos grupos do culto
// (a mesma permissão de montar o repertório — exigirPodeRepertorio).
export async function editarEvento(
  ctx: Contexto,
  dados: { eventoId: string; titulo?: string; data: string; hora: string; santaCeia?: boolean; modalidade?: ModalidadeCulto; local?: string | null; linkTransmissao?: string | null; observacoes?: string | null },
) {
  const evento = await prisma.evento.findFirst({
    where: { id: dados.eventoId, igrejaId: ctx.igrejaId },
    include: { grupos: true },
  });
  if (!evento) throw new HttpError(404, "Culto não encontrado.");
  exigirPodeRepertorio(ctx, evento.grupos.map((g) => g.grupoId));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dados.data) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(dados.hora))
    throw new HttpError(400, "Data ou horário inválidos.");
  const dataHora = new Date(`${dados.data}T${dados.hora}:00-03:00`);
  if (Number.isNaN(dataHora.getTime())) throw new HttpError(400, "Data ou horário inválidos.");
  const titulo = dados.titulo?.trim();
  if (titulo !== undefined && titulo.length < 2) throw new HttpError(400, "Informe o título do culto.");
  // Mover para um dia em que este mesmo modelo já tem culto criaria duplicidade.
  if (evento.modeloId) {
    const inicioDia = new Date(`${dados.data}T00:00:00-03:00`);
    const existeNoDia = await prisma.evento.count({
      where: {
        modeloId: evento.modeloId, id: { not: evento.id }, cancelado: false,
        dataHora: { gte: inicioDia, lt: new Date(inicioDia.getTime() + 86_400_000) },
      },
    });
    if (existeNoDia)
      throw new HttpError(409, "Já existe um culto deste modelo neste dia. Exclua um deles ou escolha outra data.");
  }
  const atualizado = await prisma.evento.update({
    where: { id: evento.id },
    data: {
      dataHora,
      ...(titulo ? { titulo } : {}),
      ...(dados.santaCeia !== undefined ? { santaCeia: dados.santaCeia } : {}),
      ...(dados.modalidade !== undefined ? { modalidade: dados.modalidade } : {}),
      ...(dados.local !== undefined ? { local: dados.local?.trim() || null } : {}),
      ...(dados.linkTransmissao !== undefined ? { linkTransmissao: dados.linkTransmissao?.trim() || null } : {}),
      ...(dados.observacoes !== undefined ? { observacoes: dados.observacoes?.trim() || null } : {}),
    },
    select: {
      id: true, titulo: true, dataHora: true, dataPrevista: true, santaCeia: true, cancelado: true, modalidade: true,
      modeloId: true, local: true, linkTransmissao: true, observacoes: true,
    },
  });
  await registrarAuditoria({
    usuarioId: ctx.id, entidade: "evento", entidadeId: evento.id, acao: "editar",
    detalhes: { de: evento.dataHora.toISOString(), para: dataHora.toISOString(), santaCeia: atualizado.santaCeia },
  });
  const mudou = evento.dataHora.getTime() !== dataHora.getTime()
    || evento.titulo !== atualizado.titulo
    || evento.santaCeia !== atualizado.santaCeia
    || evento.modalidade !== atualizado.modalidade
    || evento.local !== atualizado.local
    || evento.linkTransmissao !== atualizado.linkTransmissao
    || evento.observacoes !== atualizado.observacoes;
  if (mudou) {
    const escalados = await prisma.escala.findMany({
      where: { eventoId: evento.id },
      select: { usuario: { select: { id: true, email: true, ativo: true, preCadastro: true } } },
    });
    const usuarios = [...new Map(escalados.map((e) => [e.usuario.id, e.usuario])).values()];
    if (usuarios.length)
      await notificarEscalaAlterada(evento.igrejaId, usuarios, { titulo: atualizado.titulo, dataHora: atualizado.dataHora }, evento.dataHora);
  }
  return atualizado;
}

// Culto avulso/excepcional a partir de um culto-modelo (ex.: feriado movido para
// outro dia da semana): copia grupos, vagas e regras do modelo para a data pedida.
// Cadastrar/excluir da programação é só do administrador.
export async function criarEventoAvulso(
  ctx: Contexto,
  dados: {
    modeloId: string; titulo?: string; data: string; hora: string; santaCeia?: boolean; modalidade?: ModalidadeCulto;
    local?: string | null; linkTransmissao?: string | null; observacoes?: string | null;
  },
) {
  exigir(podeAcesso(ctx, "escalas"), "Você não tem permissão para cadastrar cultos na programação.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dados.data) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(dados.hora))
    throw new HttpError(400, "Data ou horário inválidos.");
  const dataHora = new Date(`${dados.data}T${dados.hora}:00-03:00`);
  if (Number.isNaN(dataHora.getTime())) throw new HttpError(400, "Data ou horário inválidos.");
  if (dataHora < new Date()) throw new HttpError(400, "Escolha uma data/horário que ainda não passou.");
  const titulo = dados.titulo?.trim() || "";
  if (titulo && titulo.length < 2) throw new HttpError(400, "Informe o título do culto.");

  const modelo = await prisma.cultoModelo.findFirst({
    where: { id: dados.modeloId, igrejaId: ctx.igrejaId, ativo: true },
    include: {
      grupos: true,
      vagas: { include: { funcao: { select: { nome: true } } } },
      regras: { include: { pessoas: { orderBy: { ordem: "asc" } } } },
    },
  });
  if (!modelo) throw new HttpError(404, "Culto-modelo não encontrado.");

  const inicioPrevisto = new Date(`${dados.data}T00:00:00Z`);
  const inicioDia = new Date(`${dados.data}T00:00:00-03:00`);
  const [jaExisteNaData, jaExisteNoDia] = await Promise.all([
    prisma.evento.count({
      where: {
        modeloId: modelo.id, cancelado: false,
        dataPrevista: { gte: inicioPrevisto, lt: new Date(inicioPrevisto.getTime() + 86_400_000) },
      },
    }),
    prisma.evento.count({
      where: {
        modeloId: modelo.id, cancelado: false,
        dataHora: { gte: inicioDia, lt: new Date(inicioDia.getTime() + 86_400_000) },
      },
    }),
  ]);
  if (jaExisteNaData || jaExisteNoDia)
    throw new HttpError(409, "Já existe um culto deste modelo nesta data. Edite ou mova o existente em vez de criar outro.");

  const dia = new Date(`${dados.data}T00:00:00Z`);
  const [brutas, regrasFamilia] = await Promise.all([
    prisma.indisponibilidade.findMany({
      where: { usuario: { igrejaId: ctx.igrejaId }, dataInicio: { lte: dia }, dataFim: { gte: dia } },
      select: { usuarioId: true, dataInicio: true, dataFim: true },
    }),
    carregarRegrasFamilia(ctx.igrejaId),
  ]);
  const periodos: PeriodoIndisponivel[] = brutas.map((p) => ({
    usuarioId: p.usuarioId,
    inicio: p.dataInicio.toISOString().slice(0, 10),
    fim: p.dataFim.toISOString().slice(0, 10),
  }));
  const escalas = montarEscalasAutomaticas(
    modelo.vagas, modelo.regras, modelo.grupos.map((g) => g.grupoId), dia, dados.data, periodos, regrasFamilia,
  );
  // Um culto avulso criado explicitamente nesta data substitui o cancelado anterior.
  await prisma.evento.deleteMany({
    where: {
      igrejaId: ctx.igrejaId, modeloId: modelo.id, cancelado: true,
      dataPrevista: { gte: inicioPrevisto, lt: new Date(inicioPrevisto.getTime() + 86_400_000) },
    },
  });
  const evento = await prisma.evento.create({
    data: {
      igrejaId: ctx.igrejaId, modeloId: modelo.id, titulo: titulo || modelo.nome, dataHora,
      dataPrevista: inicioPrevisto, santaCeia: dados.santaCeia ?? modelo.santaCeia, modalidade: dados.modalidade ?? modelo.modalidade,
      local: dados.local?.trim() || null, linkTransmissao: dados.linkTransmissao?.trim() || null,
      observacoes: dados.observacoes?.trim() || null,
      grupos: { create: modelo.grupos.map((g, idx) => ({ grupoId: g.grupoId, ordem: idx })) },
      vagas: {
        create: modelo.vagas.map((v) => ({
          funcaoId: v.funcaoId, quantidade: v.quantidade, obrigatoria: v.obrigatoria, ativa: v.ativaPorPadrao,
        })),
      },
      escalas: { create: escalas },
    },
    select: { id: true, titulo: true, dataHora: true, dataPrevista: true, santaCeia: true, modeloId: true },
  });
  await registrarAuditoria({
    usuarioId: ctx.id, entidade: "evento", entidadeId: evento.id, acao: "criar_avulso",
    detalhes: { modeloId: modelo.id, dataHora: evento.dataHora.toISOString(), santaCeia: evento.santaCeia },
  });
  const nomesFuncao = new Map(modelo.vagas.map((v) => [v.funcaoId, v.funcao.nome]));
  await notificarEscalasGeradas(ctx.igrejaId, escalas.map((e) => ({
    usuarioId: e.usuarioId, titulo: evento.titulo, dataHora: evento.dataHora,
    funcaoNome: nomesFuncao.get(e.funcaoId) ?? "Escala",
  })));
  return evento;
}

// Exclui um culto da programação (cancelamento lógico): ele sai da tela e a
// geração não o recria na data prevista. Só o administrador.
export async function excluirEventoProgramacao(ctx: Contexto, eventoId: string) {
  exigir(podeAcesso(ctx, "escalas"), "Você não tem permissão para excluir cultos da programação.");
  const evento = await prisma.evento.findFirst({ where: { id: eventoId, igrejaId: ctx.igrejaId, cancelado: false } });
  if (!evento) throw new HttpError(404, "Culto não encontrado.");
  const escalados = await prisma.escala.findMany({
    where: { eventoId: evento.id },
    select: { usuario: { select: { id: true, email: true, ativo: true, preCadastro: true } } },
  });
  const usuarios = [...new Map(escalados.map((e) => [e.usuario.id, e.usuario])).values()];
  const excluido = await prisma.evento.update({
    where: { id: evento.id },
    data: { cancelado: true },
    select: { id: true, titulo: true, dataHora: true, dataPrevista: true, santaCeia: true, modeloId: true },
  });
  await registrarAuditoria({
    usuarioId: ctx.id, entidade: "evento", entidadeId: evento.id, acao: "excluir_programacao",
    detalhes: { titulo: evento.titulo, dataHora: evento.dataHora.toISOString(), dataPrevista: evento.dataPrevista.toISOString().slice(0, 10) },
  });
  if (usuarios.length)
    await notificarEscalaCancelada(evento.igrejaId, usuarios, { titulo: evento.titulo, dataHora: evento.dataHora });
  return excluido;
}

export async function remover(ctx: Contexto, escalaId: string) {
  const escala = await prisma.escala.findFirst({
    where: { id: escalaId, evento: { igrejaId: ctx.igrejaId } },
    include: {
      evento: { include: { grupos: true } }, funcao: true,
      grupo: { select: { nome: true } },
      usuario: { select: { id: true, email: true, ativo: true, preCadastro: true } },
    },
  });
  if (!escala) throw new HttpError(404, "Escala não encontrada.");
  const gruposParaPermissao = ehFuncaoVocal(escala.funcao.nome) && escala.grupoId
    ? [escala.grupoId]
    : escala.evento.grupos.map((g) => g.grupoId);
  await exigirPodeEscalar(ctx, escala.funcao.areaId, gruposParaPermissao);
  await prisma.escala.delete({ where: { id: escala.id } });
  await registrarAuditoria({ usuarioId: ctx.id, entidade: "escala", entidadeId: escala.id, acao: "remover" });
  await notificarEscalaRemovida(ctx.igrejaId, {
    usuario: escala.usuario,
    evento: { titulo: escala.evento.titulo, dataHora: escala.evento.dataHora },
    funcaoNome: escala.funcao.nome,
    grupoNome: escala.grupo?.nome ?? null,
  });
  return { id: escala.id };
}

// Confirmar/recusar: somente o próprio escalado (conforme podeResponderEscala).
export async function responder(
  ctx: Contexto, escalaId: string,
  status: "PENDENTE" | "CONFIRMADO" | "RECUSADO", motivo?: string,
) {
  const escala = await prisma.escala.findFirst({
    where: { id: escalaId, evento: { igrejaId: ctx.igrejaId } },
    include: { usuario: { select: { nome: true } }, funcao: { select: { nome: true } } },
  });
  if (!escala) throw new HttpError(404, "Escala não encontrada.");
  exigir(podeResponderEscala(ctx, escala), "Somente o próprio escalado pode confirmar ou recusar.");
  const atualizada = await prisma.escala.update({
    where: { id: escala.id },
    data: { status, motivo: status === "RECUSADO" ? (motivo?.trim().slice(0, 500) || null) : null },
    include: { usuario: { select: { nome: true } }, funcao: { select: { nome: true } } },
  });
  await registrarAuditoria({
    usuarioId: ctx.id, entidade: "escala", entidadeId: escala.id, acao: status.toLowerCase(),
    detalhes: { motivo: atualizada.motivo },
  });
  return atualizada;
}

// ---------- Repertório do culto (louvores atribuídos ao evento, com ordem) ----------
// Quem monta: gestor (ADMIN/PASTOR) ou líder de um dos grupos que tocam neste culto.

export { podeMontarRepertorio };

function exigirPodeRepertorio(ctx: Contexto, grupoIds: string[]) {
  exigir(
    podeMontarRepertorio(ctx, grupoIds),
    "Você não pode montar o repertório deste culto.",
  );
}

async function eventoDoCulto(ctx: Contexto, eventoId: string) {
  const evento = await prisma.evento.findFirst({
    where: { id: eventoId, igrejaId: ctx.igrejaId },
    include: { grupos: true },
  });
  if (!evento) throw new HttpError(404, "Culto não encontrado.");
  exigirPodeRepertorio(ctx, evento.grupos.map((g) => g.grupoId));
  return evento;
}

export const MAX_LOUVORES_POR_GRUPO = 3;

function exigirPodeAlterarGrupos(
  ctx: Contexto,
  eventoGrupos: { grupoId: string }[],
  grupoIds: string[],
) {
  exigir(
    podeAdministrar(ctx) || ehPastor(ctx) || ehLiderLouvorEfetivo(ctx)
      || eventoGrupos.some((g) => ehLiderDe(ctx, g.grupoId))
      || grupoIds.some((g) => ehLiderDe(ctx, g)),
    "Você não pode alterar os grupos de louvor deste culto.",
  );
}

// Define quais grupos de louvor tocam neste culto (ex.: 2–3 grupos no domingo).
// Mantém a ordem de apresentação dos que já estavam; grupo novo entra no fim.
// Louvores de grupos retirados saem do repertório junto.
export async function definirGruposDoCulto(
  ctx: Contexto, dados: { eventoId: string; grupoIds: string[] },
) {
  const evento = await prisma.evento.findFirst({
    where: { id: dados.eventoId, igrejaId: ctx.igrejaId },
    include: { grupos: { orderBy: { ordem: "asc" } } },
  });
  if (!evento) throw new HttpError(404, "Culto não encontrado.");
  const grupoIds = [...new Set(dados.grupoIds)];
  exigirPodeAlterarGrupos(ctx, evento.grupos, grupoIds);
  if (grupoIds.length
    && (await prisma.grupo.count({ where: { id: { in: grupoIds }, area: { igrejaId: ctx.igrejaId } } })) !== grupoIds.length)
    throw new HttpError(400, "Grupo inválido.");
  const atuaisOrdenados = evento.grupos.map((g) => g.grupoId).filter((id) => grupoIds.includes(id));
  const novosNoFim = grupoIds.filter((id) => !atuaisOrdenados.includes(id));
  const ordenados = [...atuaisOrdenados, ...novosNoFim];
  await prisma.$transaction(async (tx) => {
    await tx.eventoMusica.deleteMany({
      where: { eventoId: evento.id, grupoId: { notIn: grupoIds } },
    });
    await tx.eventoGrupo.deleteMany({ where: { eventoId: evento.id } });
    if (ordenados.length)
      await tx.eventoGrupo.createMany({
        data: ordenados.map((grupoId, ordem) => ({ eventoId: evento.id, grupoId, ordem })),
      });
  });
  await registrarAuditoria({
    usuarioId: ctx.id, entidade: "evento", entidadeId: evento.id, acao: "definir_grupos",
    detalhes: { grupoIds: ordenados },
  });
  return { eventoId: evento.id, grupoIds: ordenados };
}

// Reordena a apresentação dos grupos já selecionados neste culto.
export async function reordenarGruposDoCulto(
  ctx: Contexto, dados: { eventoId: string; grupoIds: string[] },
) {
  const evento = await prisma.evento.findFirst({
    where: { id: dados.eventoId, igrejaId: ctx.igrejaId },
    include: { grupos: { orderBy: { ordem: "asc" } } },
  });
  if (!evento) throw new HttpError(404, "Culto não encontrado.");
  const grupoIds = [...new Set(dados.grupoIds)];
  exigirPodeAlterarGrupos(ctx, evento.grupos, grupoIds);
  const atuais = evento.grupos.map((g) => g.grupoId);
  if (grupoIds.length !== atuais.length || !grupoIds.every((id) => atuais.includes(id)))
    throw new HttpError(400, "A nova ordem precisa conter exatamente os grupos já selecionados neste culto.");
  await prisma.$transaction(grupoIds.map((grupoId, ordem) => prisma.eventoGrupo.update({
    where: { eventoId_grupoId: { eventoId: evento.id, grupoId } },
    data: { ordem },
  })));
  await registrarAuditoria({
    usuarioId: ctx.id, entidade: "evento", entidadeId: evento.id, acao: "reordenar_grupos",
    detalhes: { grupoIds },
  });
  return { eventoId: evento.id, grupoIds };
}

export async function adicionarMusicaAoCulto(
  ctx: Contexto, dados: { eventoId: string; musicaId: string; grupoId: string; tomUsado?: string },
) {
  const evento = await eventoDoCulto(ctx, dados.eventoId);
  if (!(await prisma.eventoGrupo.findFirst({ where: { eventoId: evento.id, grupoId: dados.grupoId } }))) {
    const grupo = await prisma.grupo.findFirst({ where: { id: dados.grupoId }, select: { nome: true } });
    throw new HttpError(400, grupo
      ? `O grupo ${grupo.nome} não está selecionado neste culto. Selecione-o primeiro.`
      : "Grupo inválido.");
  }
  const musica = await prisma.musica.findFirst({
    where: { id: dados.musicaId, igrejaId: ctx.igrejaId },
    include: { grupos: { select: { grupoId: true, grupo: { select: { nome: true } } } } },
  });
  if (!musica) throw new HttpError(404, "Louvor não encontrado.");
  // O louvor precisa pertencer ao grupo escolhido (ou ser geral, sem grupo).
  if (musica.grupos.length > 0 && !musica.grupos.some((g) => g.grupoId === dados.grupoId))
    throw new HttpError(400, `Este louvor é do(s) grupo(s) ${musica.grupos.map((g) => g.grupo.nome).join(", ")}, não deste.`);
  if (await prisma.eventoMusica.findFirst({ where: { eventoId: evento.id, musicaId: musica.id, grupoId: dados.grupoId } }))
    throw new HttpError(409, `“${musica.titulo}” já está no repertório deste grupo neste culto.`);
  const doGrupo = await prisma.eventoMusica.count({ where: { eventoId: evento.id, grupoId: dados.grupoId } });
  if (doGrupo >= MAX_LOUVORES_POR_GRUPO)
    throw new HttpError(400, `Limite de ${MAX_LOUVORES_POR_GRUPO} louvores por grupo neste culto já foi atingido.`);
  const max = await prisma.eventoMusica.aggregate({
    where: { eventoId: evento.id, grupoId: dados.grupoId }, _max: { ordem: true },
  });
  const item = await prisma.eventoMusica.create({
    data: {
      eventoId: evento.id, musicaId: musica.id, grupoId: dados.grupoId,
      ordem: (max._max.ordem ?? 0) + 1, tomUsado: dados.tomUsado?.trim() || null,
    },
    include: { musica: { select: { id: true, titulo: true, artista: true, tomOriginal: true } } },
  });
  await registrarAuditoria({
    usuarioId: ctx.id, entidade: "evento_musica", entidadeId: item.id, acao: "adicionar",
    detalhes: { eventoId: evento.id, musicaId: musica.id, grupoId: dados.grupoId },
  });
  return item;
}

async function itemDoRepertorio(ctx: Contexto, eventoMusicaId: string) {
  const item = await prisma.eventoMusica.findFirst({
    where: { id: eventoMusicaId, evento: { igrejaId: ctx.igrejaId } },
    include: {
      evento: { include: { grupos: true } },
      musica: { select: { titulo: true } },
    },
  });
  if (!item) throw new HttpError(404, "Louvor não encontrado neste culto.");
  exigirPodeRepertorio(ctx, item.evento.grupos.map((g) => g.grupoId));
  return item;
}

// Renumera a ordem do repertório (1..n) a partir da lista dada.
async function renumerar(tx: Prisma.TransactionClient, idsOrdenados: string[]) {
  for (const [indice, id] of idsOrdenados.entries())
    await tx.eventoMusica.update({ where: { id }, data: { ordem: indice + 1 } });
}

export async function removerMusicaDoCulto(ctx: Contexto, eventoMusicaId: string) {
  const item = await itemDoRepertorio(ctx, eventoMusicaId);
  const restantes = await prisma.eventoMusica.findMany({
    where: { eventoId: item.eventoId, grupoId: item.grupoId, id: { not: item.id } }, orderBy: { ordem: "asc" }, select: { id: true },
  });
  await prisma.$transaction(async (tx) => {
    await tx.eventoMusica.delete({ where: { id: item.id } });
    await renumerar(tx, restantes.map((r) => r.id));
  });
  await registrarAuditoria({
    usuarioId: ctx.id, entidade: "evento_musica", entidadeId: item.id, acao: "remover",
    detalhes: { eventoId: item.eventoId, musicaId: item.musicaId },
  });
  return { id: item.id };
}

export async function moverMusicaDoCulto(
  ctx: Contexto, eventoMusicaId: string, direcao: -1 | 1,
) {
  const item = await itemDoRepertorio(ctx, eventoMusicaId);
  const lista = await prisma.eventoMusica.findMany({
    where: { eventoId: item.eventoId, grupoId: item.grupoId }, orderBy: { ordem: "asc" }, select: { id: true },
  });
  const indice = lista.findIndex((x) => x.id === item.id);
  const troca = indice + direcao;
  if (troca < 0 || troca >= lista.length)
    throw new HttpError(400, direcao < 0 ? "Este louvor já está primeiro na lista." : "Este louvor já está por último na lista.");
  const ids = lista.map((x) => x.id);
  [ids[indice], ids[troca]] = [ids[troca], ids[indice]];
  await prisma.$transaction(async (tx) => renumerar(tx, ids));
  await registrarAuditoria({ usuarioId: ctx.id, entidade: "evento_musica", entidadeId: item.id, acao: "mover" });
  return { id: item.id };
}

// Próximos cultos em que ESTE usuário está escalado (tela do membro comum),
// com o repertório de cada culto para ele ver/ensaiar os louvores.
// O culto de hoje continua visível até a virada do dia (00:00 de amanhã).
export async function listarMinhasEscalas(ctx: Contexto, agora: Date = new Date()) {
  const inicioDoDia = new Date(`${dataLocalISO(agora)}T00:00:00-03:00`);
  const eventos = await prisma.evento.findMany({
    where: {
      igrejaId: ctx.igrejaId,
      cancelado: false,
      dataHora: { gte: inicioDoDia },
      escalas: { some: { usuarioId: ctx.id } },
    },
    orderBy: { dataHora: "asc" },
    take: 10,
    include: {
      escalas: {
        where: { usuarioId: ctx.id },
        include: {
          funcao: { select: { nome: true } }, usuario: { select: { nome: true } }, grupo: { select: { nome: true } },
        },
      },
      musicas: {
        orderBy: { ordem: "asc" },
        include: {
          musica: { select: { id: true, titulo: true, artista: true, tomOriginal: true } },
          grupo: { select: { id: true, nome: true } },
        },
      },
      grupos: { include: { grupo: { select: { id: true, nome: true } } }, orderBy: { ordem: "asc" } },
    },
  });
  return eventos.map((e) => ({
    ...e,
    musicas: e.musicas.map((im) => ({
      ...im,
      musica: {
        ...im.musica,
        titulo: normalizarNome(im.musica.titulo),
        artista: im.musica.artista ? normalizarNome(im.musica.artista) : im.musica.artista,
      },
    })),
  }));
}
