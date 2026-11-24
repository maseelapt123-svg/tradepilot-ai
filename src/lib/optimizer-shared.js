import { OPTIMIZER } from "@/lib/strategies";
import { encodePlan } from "@/lib/setup-plan";
import { encodeResults } from "@/lib/optimizer-format";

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
    }),
  });
}

const CONFIGS = OPTIMIZER.stopAtr.flatMap((stopAtr) => OPTIMIZER.rr.map((rr) => ({ stopAtr, rr })));

// Quantos setups o robô passa a seguir: várias estratégias, cada uma no seu
// timeframe, com os pares onde essa combinação deu lucro.
const MAX_ENTRIES = 10;
const MAX_PER_STRATEGY = 2;
const MAX_PER_TIMEFRAME = 3;

/**
 * Plano de setups: parte das vias aprovadas (a escolhida e a alternativa de cada
 * setup) e divide os alvos por timeframe — cada (estratégia × timeframe) é uma
 * entrada com os seus pares. Fica com as entradas de melhor expectância, sem
 * repetir estratégia nem encher o robô com um só timeframe.
 */
export function buildSetupPlan(results = []) {
  const candidates = [];
  for (const row of results) {
    for (const route of [row, row.alt]) {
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

  candidates.sort((a, b) => Number(b.approved) - Number(a.approved) || b.expectancy - a.expectancy);

  const plan = [];
  const perStrategy = new Map();
  const perTimeframe = new Map();
  for (const item of candidates) {
    if (plan.length >= MAX_ENTRIES) break;
    if ((perStrategy.get(item.n) ?? 0) >= MAX_PER_STRATEGY) continue;
    if ((perTimeframe.get(item.tf) ?? 0) >= MAX_PER_TIMEFRAME) continue;
    if (plan.some((entry) => entry.n === item.n && entry.tf === item.tf)) continue;
    plan.push(item);
    perStrategy.set(item.n, (perStrategy.get(item.n) ?? 0) + 1);
    perTimeframe.set(item.tf, (perTimeframe.get(item.tf) ?? 0) + 1);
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

  const pairs = [...new Set(plan.flatMap((entry) => entry.pairs))];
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
    patterns: prefer.length,
    avoided: avoid.length,
  };
}