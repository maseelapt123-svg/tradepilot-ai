import { OPTIMIZER } from "@/lib/strategies";
import { encodePlan } from "@/lib/setup-plan";
import { encodeResults } from "@/lib/optimizer-format";

/** Um par só entra à força nos robôs quando rende pelo menos isto por semana. */
export const HOT_WEEKLY_PCT = 20;

/** Guarda uma corrida do otimizador no formato compacto. */
export function persistOptimizerRun(sdk, run) {
  return sdk.entities.OptimizerRun.create({
    ran_at: run.ran_at,
    scope: run.scope,
    combinations: run.combinations,
    approved: run.approved,
    best: run.best?.label ?? "",
    duration_ms: run.duration_ms,
    live_share: run.liveShare,
    results_json: encodeResults(run.results, {
      symbols: run.symbols,
      timeframes: run.timeframes,
      combos: run.combos,
      combosTotal: run.combos_total,
      patterns: run.patterns,
      weakPatterns: run.weakPatterns,
      reasons: run.reasons,
      pairsByProfit: run.pairs_by_profit,
    }),
  });
}

const CONFIGS = OPTIMIZER.stopAtr.flatMap((stopAtr) => OPTIMIZER.rr.map((rr) => ({ stopAtr, rr })));

// Quantos setups o robô passa a seguir: várias estratégias, cada uma no seu
// timeframe, com os pares onde essa combinação deu lucro. As duas vias de cada
// setup entram como entradas próprias, por isso há mais setups por par.
const MAX_ENTRIES = 90;
const MAX_PER_STRATEGY = 12;
const MAX_PER_TIMEFRAME = 20;

// Timeframes com vantagem comprovada na simulação completa (62 setups, todos os
// pares, 4 formas de gestão de saída): 1h e 4h juntos rendem +20,4% por mês com
// 21,5% de drawdown, contra +11,7% só em 1h e +10,8% só em 4h. Já 30m perde
// -20,6% e 2h perde -10,7% por si sós, e misturados com 1h e 4h arrastam o
// resultado para negativo: ficam de fora do plano.
const PLAN_TIMEFRAMES = new Set(["1h", "4h"]);

/**
 * Plano de setups: parte das duas vias de cada setup (a de acerto alto e a de lucro
 * alto) e divide os alvos por timeframe — cada (estratégia × timeframe × configuração)
 * é uma entrada com os seus pares. Fica com as entradas de melhor expectância, sem
 * repetir a mesma configuração nem encher o robô com um só timeframe.
 */
export function buildSetupPlan(results = []) {
  const candidates = [];
  for (const row of results) {
    for (const route of [row]) {
      if (!route || !(route.targets?.length > 0)) continue;
      const config = CONFIGS[route.configIndex];
      if (!config) continue;
      const byTimeframe = new Map();
      route.targets.forEach((key) => {
        const [symbol, tf] = key.split("|");
        if (!symbol || !tf) return;
        const list = byTimeframe.get(tf) ?? [];
        list.push(symbol);
        byTimeframe.set(tf, list);
      });
      byTimeframe.forEach((pairs, tf) => {
        if (!PLAN_TIMEFRAMES.has(tf)) return;
        candidates.push({
          n: route.n,
          name: route.name ?? row.name,
          tf,
          stopAtr: config.stopAtr,
          rr: config.rr,
          pairs: [...new Set(pairs)],
          expectancy: route.expectancy ?? 0,
          approved: Boolean(route.approved),
        });
      });
    }
  }

  const plan = [];
  const perStrategy = new Map();
  const perTimeframe = new Map();
  const taken = new Set();
  const routes = new Set();
  const slotKey = (item) => `${item.n}|${item.tf}|${item.stopAtr}|${item.rr}`;
  const routeKey = (item) => `${item.n}|${item.stopAtr}|${item.rr}`;
  const add = (item) => {
    plan.push(item);
    taken.add(slotKey(item));
    routes.add(routeKey(item));
    perStrategy.set(item.n, (perStrategy.get(item.n) ?? 0) + 1);
    perTimeframe.set(item.tf, (perTimeframe.get(item.tf) ?? 0) + 1);
  };
  const fits = (item) => (perStrategy.get(item.n) ?? 0) < MAX_PER_STRATEGY && !taken.has(slotKey(item));

  // Por timeframe, os candidatos de melhor resultado primeiro: aprovados pela regra
  // (os que dão lucro) e depois os de maior expectância.
  const byTimeframe = new Map();
  candidates.forEach((item) => {
    const list = byTimeframe.get(item.tf) ?? [];
    list.push(item);
    byTimeframe.set(item.tf, list);
  });
  byTimeframe.forEach((list) =>
    list.sort((a, b) => Number(b.approved) - Number(a.approved) || (b.expectancy ?? 0) - (a.expectancy ?? 0)),
  );

  // Uma entrada por vez, a cada timeframe: assim o plano mistura timeframes em vez de
  // ficar só com o que dispara mais vezes. Primeiro as vias ainda não usadas (o acerto
  // e o lucro de cada setup), só depois os outros timeframes da mesma via.
  while (plan.length < MAX_ENTRIES) {
    let pick = null;
    for (const [tf, list] of byTimeframe) {
      if ((perTimeframe.get(tf) ?? 0) >= MAX_PER_TIMEFRAME) continue;
      const item = list.find((row) => fits(row) && !routes.has(routeKey(row))) ?? list.find((row) => fits(row));
      if (!item) continue;
      if (
        !pick ||
        Number(item.approved) > Number(pick.approved) ||
        (Number(item.approved) === Number(pick.approved) && (item.expectancy ?? 0) > (pick.expectancy ?? 0))
      ) {
        pick = item;
      }
    }
    if (!pick) break;
    add(pick);
  }
  return plan;
}

/**
 * O que fica nos robôs: o plano de setups (várias estratégias, vários timeframes),
 * os pares de todos eles e os padrões de vela que a análise mostrou darem lucro
 * (preferidos) e os que dão perdas (de fora).
 */
export function buildSetupPatch(results = [], run = {}) {
  const plan = buildSetupPlan(results);
  const withTargets = results.filter((row) => (row.targets?.length ?? 0) > 0);
  const best = withTargets.find((row) => row.approved) ?? withTargets[0] ?? results[0];
  if (!best || !plan.length) return null;

  // Pares que rendem 20% ou mais por semana entram nos robôs mesmo quando nenhum
  // setup do plano os apanhou: são os que o histórico mostra a pagar o risco.
  const hotPairs = (run.pairs_by_profit ?? [])
    .filter((item) => item.weeklyPct >= HOT_WEEKLY_PCT)
    .map((item) => item.symbol);
  const pairs = [...new Set([...plan.flatMap((entry) => entry.pairs), ...hotPairs])];
  const timeframes = [...new Set(plan.map((entry) => entry.tf))];

  // Padrões de vela: só os que mostram vantagem clara por trade ficam preferidos,
  // e os que perdem de forma clara ficam de fora das entradas dos robôs.
  const prefer = (run.patterns ?? [])
    .filter((item) => item.expectancy >= 0.03)
    .slice(0, 8)
    .map((item) => item.label);
  const avoid = (run.weakPatterns ?? [])
    .filter((item) => item.expectancy <= -0.02 && !prefer.includes(item.label))
    .slice(0, 8)
    .map((item) => item.label);

  const patch = {
    pairs,
    setup: best.name ?? `Setup ${best.n}`,
    setup_n: best.n ?? null,
    setup_timeframe: timeframes.length > 1 ? "todos" : timeframes[0],
    setup_config: best.config ?? "",
    setups_json: encodePlan(plan),
    applied_at: new Date().toISOString(),
  };
  // Quando a corrida trouxe análise de padrões, as duas listas passam a ser as dela:
  // um padrão nunca pode ficar preferido e de fora ao mesmo tempo.
  if ((run.patterns ?? []).length || (run.weakPatterns ?? []).length) {
    patch.prefer_patterns = prefer;
    patch.avoid_patterns = avoid;
  }

  return {
    patch,
    setup: patch.setup,
    setups: plan.length,
    strategies: new Set(plan.map((entry) => entry.n)).size,
    timeframes,
    pairs: pairs.length,
    hot: hotPairs.length,
    patterns: prefer.length,
    avoided: avoid.length,
  };
}