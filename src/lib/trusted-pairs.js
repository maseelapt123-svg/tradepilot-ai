// Acerto por par: a regra é a mesma na simulação e no MetaTrader. Um par só conta
// com amostra suficiente (6 trades fechados) e acima de 65% de acerto.
export const HIGH_WIN_RATE = 65;
export const MIN_TRADES_FOR_TRUST = 6;

export function winRateBySymbol(rows) {
  const tally = new Map();
  for (const row of rows) {
    if (!row?.symbol || !Number.isFinite(Number(row.pnl))) continue;
    const item = tally.get(row.symbol) ?? { trades: 0, wins: 0 };
    item.trades += 1;
    if (Number(row.pnl) > 0) item.wins += 1;
    tally.set(row.symbol, item);
  }

  const rates = new Map();
  for (const [symbol, item] of tally) {
    rates.set(symbol, { ...item, rate: Math.round((item.wins / item.trades) * 100) });
  }
  return rates;
}

/** Map(símbolo → acerto em %) dos pares com histórico que justifica confiança. */
export function trustedFromRows(rows) {
  const trusted = new Map();
  for (const [symbol, item] of winRateBySymbol(rows)) {
    if (item.trades >= MIN_TRADES_FOR_TRUST && item.rate > HIGH_WIN_RATE) trusted.set(symbol, item.rate);
  }
  return trusted;
}

export async function trustedSymbols(sdk, userId) {
  const query = { status: "closed" };
  if (userId) query.created_by_id = userId;
  const page = await sdk.entities.Position.filter(query, { sort: "-closed_at", limit: 400 });
  const rows = Array.isArray(page) ? page : (page.items ?? []);
  return trustedFromRows(rows);
}