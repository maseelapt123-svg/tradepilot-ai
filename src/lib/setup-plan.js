/**
 * Plano de setups aplicado a cada robô: cada entrada é uma estratégia num
 * timeframe, com o seu stop (× ATR), o seu R:R e os pares onde deu lucro no
 * otimizador. Guardado em texto compacto no robô (setups_json): os pares ficam
 * como índices de um dicionário de símbolos, senão o plano não cabia no limite
 * de tamanho do registo assim que passou a ter dezenas de setups.
 */

export function encodePlan(plan = []) {
  const symbols = [...new Set(plan.flatMap((entry) => entry.pairs ?? []))];
  const index = new Map(symbols.map((symbol, position) => [symbol, position]));
  return JSON.stringify({
    s: symbols,
    e: plan.map((entry) => [
      entry.n,
      entry.name,
      entry.tf,
      entry.stopAtr,
      entry.rr,
      (entry.pairs ?? []).map((symbol) => index.get(symbol)).filter((position) => position !== undefined),
      Number((entry.expectancy ?? 0).toFixed(3)),
    ]),
  });
}

export function decodePlan(raw) {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    // Formato antigo: lista de objetos por setup.
    if (Array.isArray(parsed)) {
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
    }

    const symbols = Array.isArray(parsed?.s) ? parsed.s : [];
    const rows = Array.isArray(parsed?.e) ? parsed.e : [];
    return rows
      .filter((row) => Array.isArray(row) && row[0] && row[2])
      .map(([n, name, tf, stopAtr, rr, pairs, expectancy]) => ({
        n,
        name: name ?? `Setup ${n}`,
        tf,
        stopAtr: stopAtr ?? 1,
        rr: rr ?? 1,
        pairs: (pairs ?? []).map((position) => symbols[position]).filter(Boolean),
        expectancy: expectancy ?? 0,
      }));
  } catch {
    return [];
  }
}