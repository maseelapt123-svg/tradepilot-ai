/**
 * Resultado real de cada setup na conta. O plano vem do backtest do otimizador, mas
 * é o histórico das entradas já fechadas que diz se o setup continua a dar lucro.
 * Um setup que já perdeu dinheiro em oito entradas não volta a entrar só porque o
 * backtest gostava dele — era assim que as mesmas vermelhas se repetiam todos os dias.
 */

// Com alvos de 3R a 10R o setup acerta uma entrada em cada seis ou sete: oito perdas
// seguidas são normais, por isso só uma amostra maior diz que o setup perde.
const MIN_TRADES = 30;

const baseName = (label) => String(label ?? "").replace(/\s*\([^)]*\)$/, "");

/** Totais por setup (com timeframe e só pelo nome) das entradas fechadas. */
export function liveEdge(closed = []) {
  const map = new Map();
  for (const position of closed) {
    const pnl = Number(position.pnl);
    if (!Number.isFinite(pnl)) continue;
    for (const key of [position.strategy, baseName(position.strategy)]) {
      if (!key) continue;
      const row = map.get(key) ?? { n: 0, pnl: 0 };
      row.n += 1;
      row.pnl += pnl;
      map.set(key, row);
    }
  }
  return map;
}

/** Devolve uma função que diz se um setup já provou que perde dinheiro. */
export function weakSetup(closed = []) {
  const edge = liveEdge(closed);
  return (label) => {
    const row = edge.get(String(label ?? ""));
    return Boolean(row && row.n >= MIN_TRADES && row.pnl <= 0);
  };
}