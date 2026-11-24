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

/**
 * Melhor setup da corrida, pronto a aplicar aos robôs — com os padrões de vela que
 * a análise mostrou darem lucro (preferidos) e os que dão perdas (de fora).
 */
export function buildSetupPatch(results = [], run = {}) {
  const withTargets = results.filter((row) => (row.targets?.length ?? 0) > 0);
  const best = withTargets.find((row) => row.approved) ?? withTargets[0] ?? results[0];
  if (!best) return null;

  const targets = best.targets ?? [];
  const pairs = [...new Set(targets.map((key) => key.split("|")[0]).filter(Boolean))];
  const timeframes = [...new Set(targets.map((key) => key.split("|")[1]).filter(Boolean))];
  const timeframe =
    timeframes.length > 1 ? "todos" : (timeframes[0] ?? best.pair?.split(" · ")[1] ?? "1h");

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
    pairs: pairs.length ? pairs : [best.pair?.split(" · ")[0]].filter(Boolean),
    setup: best.name ?? `Setup ${best.n}`,
    setup_n: best.n ?? null,
    setup_timeframe: timeframe,
    setup_config: best.config ?? "",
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
    timeframe,
    timeframes: timeframes.length,
    patterns: prefer.length,
    avoided: avoid.length,
  };
}