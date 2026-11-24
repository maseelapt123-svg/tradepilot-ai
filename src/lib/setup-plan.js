/**
 * Plano de setups aplicado a cada robô: cada entrada é uma estratégia num
 * timeframe, com o seu stop (× ATR), o seu R:R e os pares onde deu lucro no
 * otimizador. Guardado em texto compacto no robô (setups_json).
 */

export function encodePlan(plan = []) {
  return JSON.stringify(
    plan.map((entry) => ({
      n: entry.n,
      m: entry.name,
      tf: entry.tf,
      s: entry.stopAtr,
      rr: entry.rr,
      p: entry.pairs ?? [],
      x: Number((entry.expectancy ?? 0).toFixed(3)),
    })),
  );
}

export function decodePlan(raw) {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry) => entry && entry.n && entry.tf)
      .map((entry) => ({
        n: entry.n,
        name: entry.m ?? `Setup ${entry.n}`,
        tf: entry.tf,
        stopAtr: entry.s ?? 1,
        rr: entry.rr ?? 1,
        pairs: entry.p ?? [],
        expectancy: entry.x ?? 0,
      }));
  } catch {
    return [];
  }
}