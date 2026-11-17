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
    }),
  });
}

/** Melhor setup da corrida, pronto a aplicar aos robôs. */
export function buildSetupPatch(results = []) {
  const withTargets = results.filter((row) => (row.targets?.length ?? 0) > 0);
  const best = withTargets.find((row) => row.approved) ?? withTargets[0] ?? results[0];
  if (!best) return null;

  const targets = best.targets ?? [];
  const pairs = [...new Set(targets.map((key) => key.split("|")[0]).filter(Boolean))];
  const timeframes = [...new Set(targets.map((key) => key.split("|")[1]).filter(Boolean))];
  const timeframe =
    timeframes.length > 1 ? "todos" : (timeframes[0] ?? best.pair?.split(" · ")[1] ?? "1h");

  return {
    patch: {
      pairs: pairs.length ? pairs : [best.pair?.split(" · ")[0]].filter(Boolean),
      setup: best.name ?? `Setup ${best.n}`,
      setup_n: best.n ?? null,
      setup_timeframe: timeframe,
      setup_config: best.config ?? "",
      applied_at: new Date().toISOString(),
    },
    timeframe,
    timeframes: timeframes.length,
  };
}