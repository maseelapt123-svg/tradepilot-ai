import { loadCandles, mapLimit } from "@/lib/market-data.server";
import { buildContext, confluenceFor, signalFor } from "@/lib/optimizer-rules.server";
import { patternsAt } from "@/lib/indicators";

// Stop mínimo por mercado, em percentagem do preço.
export const MIN_STOP_PCT = {
  forex: 0.0012,
  metais: 0.0025,
  indices: 0.0015,
  cripto: 0.004,
  acoes: 0.006,
};

// Piso de R:R por mercado. Medido em 88 mil sinais reais de 1h: um alvo de 2R rende
// 0,18R por entrada e um de 1R apenas 0,05R; nos metais e na cripto o 3R sobe a 0,37R
// e 0,34R. Abaixo de 2R cada acerto vale quase o mesmo que cada falha.
const MIN_RR = {
  forex: 2,
  metais: 2,
  indices: 2,
  cripto: 2,
  acoes: 2,
};

/**
 * Leitura do plano de setups: cada entrada do plano só olha para os seus pares e
 * para o seu timeframe. As velas de cada (par × timeframe) são carregadas uma vez
 * e reaproveitadas entre entradas.
 */
export async function scanPlan(plan, assets, { avoidPatterns } = {}) {
  const bySymbol = new Map(assets.map((asset) => [asset.symbol, asset]));
  const tasks = [];
  const seen = new Set();
  plan.forEach((entry) => {
    (entry.pairs ?? []).forEach((symbol) => {
      if (!bySymbol.has(symbol)) return;
      const key = `${symbol}|${entry.tf}`;
      if (seen.has(key)) return;
      seen.add(key);
      tasks.push({ key, symbol, tf: entry.tf });
    });
  });

  const loaded = new Map();
  await mapLimit(tasks, 6, async (task) => {
    try {
      const { candles, live } = await loadCandles(bySymbol.get(task.symbol), task.tf);
      // Série simulada não serve para negociar: os preços não correspondem ao mercado.
      if (!live || !candles || candles.length < 60) return;
      loaded.set(task.key, { candles, ctx: buildContext(candles) });
    } catch {
      // série indisponível: o par fica de fora deste ciclo
    }
  });

  // Um candidato por setup, timeframe e par: o mesmo par pode receber várias entradas,
  // desde que venham de setups (ou timeframes) diferentes.
  const found = new Map();
  for (const entry of plan) {
    for (const symbol of entry.pairs ?? []) {
      const data = loaded.get(`${symbol}|${entry.tf}`);
      if (!data) continue;
      const index = data.candles.length - 1;
      const direction = signalFor(entry.n, data.ctx, index);
      if (!direction) continue;

      const price = data.candles[index].c;
      const asset = bySymbol.get(symbol);
      const atr = data.ctx.atrValues[index] || price * 0.005;
      // Stop mínimo por mercado: nos timeframes de 1 e 3 minutos o ATR dá stops de um
      // pip, que o spread e o ruído fecham antes de o alvo ter qualquer hipótese.
      const floor = price * (MIN_STOP_PCT[asset.market] ?? 0.0015);
      const risk = Math.max(atr * (entry.stopAtr ?? 1), floor);
      if (!(risk > 0)) continue;

      // O alvo é o do setup, mas nunca abaixo do piso: o MT5 passa a usar exatamente o
      // mesmo alvo, para o que o simulado ganha ser o que a conta real ganha.
      const target = Math.max(Number(entry.rr ?? 1), MIN_RR[asset.market] ?? 2);

      const labels = patternsAt(data.candles, index)
        // Os padrões usam "bull"/"bear"; a entrada usa "long"/"short".
        .filter((pattern) => pattern.dir === "neutral" || (pattern.dir === "bull" ? "long" : "short") === direction)
        .map((pattern) => pattern.label);
      if (avoidPatterns?.size && labels.some((label) => avoidPatterns.has(label))) continue;

      const { bull, bear } = confluenceFor(data.ctx, index);
      const votes = direction === "long" ? bull : bear;
      const candidate = {
        symbol,
        name: asset.name,
        market: asset.market,
        direction,
        price,
        entry: price,
        stop_loss: direction === "long" ? price - risk : price + risk,
        take_profit: direction === "long" ? price + risk * target : price - risk * target,
        rr: target,
        strategy: entry.name,
        twelve: Math.min(votes, 12),
        sniper: votes,
        patterns: labels.map((label) => ({ label })),
        plan_tf: entry.tf,
        score: entry.expectancy ?? 0,
      };

      const key = `${symbol}|${entry.n}|${entry.tf}`;
      const previous = found.get(key);
      if (!previous || candidate.score > previous.score) found.set(key, candidate);
    }
  }

  return [...found.values()].sort((a, b) => b.score - a.score);
}