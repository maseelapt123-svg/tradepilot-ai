import { MARKETS } from "@/lib/markets";
import { OPTIMIZER, STRATEGIES } from "@/lib/strategies";
import { loadCandles } from "@/lib/market-data.server";
import { buildContext, signalFor } from "@/lib/optimizer-rules.server";

/**
 * Otimizador: testa todas as estratégias do catálogo em cada par e timeframe, com
 * as grelhas de stop (× ATR) e R:R, e guarda a melhor combinação de cada setup.
 * Risco fixo de 1% do capital por trade, como nos robôs.
 */

const TIMEFRAMES = OPTIMIZER.timeframes;
const RISK_PCT = 1;
const MIN_TRADES = 8;
const MIN_PAIR_TRADES = 4;
const MAX_TARGETS = 10;
const MAX_HOLD = 50;
const WARMUP = 30;
const CONCURRENCY = 8;

const CONFIGS = OPTIMIZER.stopAtr.flatMap((stopAtr) => OPTIMIZER.rr.map((rr) => ({ stopAtr, rr })));

// Carrega as séries com poucas ligações em paralelo (o Workers não gosta de 100 pedidos ao mesmo tempo).
async function mapLimit(items, limit, fn) {
  const output = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      output[index] = await fn(items[index]);
    }
  });
  await Promise.all(workers);
  return output;
}

function emptyBucket() {
  return { trades: 0, wins: 0, gain: 0, loss: 0, netR: 0, equity: 1, peak: 1, maxDD: 0, bySymbol: new Map() };
}

function pushTrade(bucket, symbol, r) {
  const value = Number.isFinite(r) ? Math.max(Math.min(r, 20), -1.05) : 0;
  bucket.trades += 1;
  if (value > 0) {
    bucket.wins += 1;
    bucket.gain += value;
  } else {
    bucket.loss += Math.abs(value);
  }
  bucket.netR += value;
  bucket.equity *= 1 + (value * RISK_PCT) / 100;
  if (bucket.equity > bucket.peak) bucket.peak = bucket.equity;
  const drawdown = ((bucket.peak - bucket.equity) / bucket.peak) * 100;
  if (drawdown > bucket.maxDD) bucket.maxDD = drawdown;

  const row = bucket.bySymbol.get(symbol) ?? { trades: 0, netR: 0 };
  row.trades += 1;
  row.netR += value;
  bucket.bySymbol.set(symbol, row);
}

function simulate(candles, atrValues, signals, config, onTrade) {
  let i = WARMUP;
  while (i < candles.length - 1) {
    const direction = signals[i];
    if (!direction) {
      i += 1;
      continue;
    }
    const entry = candles[i].c;
    const atr = Number.isNaN(atrValues[i]) || !atrValues[i] ? entry * 0.005 : atrValues[i];
    const risk = atr * config.stopAtr;
    if (!(risk > 0)) {
      i += 1;
      continue;
    }
    const stop = direction === "long" ? entry - risk : entry + risk;
    const target = direction === "long" ? entry + risk * config.rr : entry - risk * config.rr;

    let exitPrice = null;
    let exitIndex = Math.min(candles.length - 1, i + MAX_HOLD);
    for (let k = i + 1; k < candles.length && k <= i + MAX_HOLD; k += 1) {
      const bar = candles[k];
      if (direction === "long") {
        if (bar.l <= stop) {
          exitPrice = stop;
          exitIndex = k;
          break;
        }
        if (bar.h >= target) {
          exitPrice = target;
          exitIndex = k;
          break;
        }
      } else {
        if (bar.h >= stop) {
          exitPrice = stop;
          exitIndex = k;
          break;
        }
        if (bar.l <= target) {
          exitPrice = target;
          exitIndex = k;
          break;
        }
      }
    }
    if (exitPrice == null) exitPrice = candles[exitIndex].c;

    const r = direction === "long" ? (exitPrice - entry) / risk : (entry - exitPrice) / risk;
    onTrade(r);
    i = exitIndex + 1;
  }
}

function summarize(bucket) {
  return {
    trades: bucket.trades,
    winRate: bucket.trades ? Number(((bucket.wins / bucket.trades) * 100).toFixed(1)) : 0,
    netPct: Number(((bucket.equity - 1) * 100).toFixed(1)),
    avgR: bucket.trades ? Number((bucket.netR / bucket.trades).toFixed(2)) : 0,
    profitFactor: bucket.loss > 0 ? Number((bucket.gain / bucket.loss).toFixed(2)) : bucket.gain > 0 ? 9.99 : 0,
    maxDD: Number(bucket.maxDD.toFixed(1)),
  };
}

function bestPair(bucket) {
  let best = null;
  bucket.bySymbol.forEach((row, symbol) => {
    if (!best || row.netR > best.netR) best = { symbol, netR: row.netR };
  });
  return best?.symbol ?? "—";
}

export async function runOptimizer() {
  const started = Date.now();
  const pairs = MARKETS.flatMap((asset) => TIMEFRAMES.map((timeframe) => ({ asset, timeframe })));

  const loaded = await mapLimit(pairs, CONCURRENCY, async ({ asset, timeframe }) => {
    try {
      const { candles, live } = await loadCandles(asset, timeframe);
      if (!candles || candles.length < 80) return null;
      return { asset, timeframe, candles, live, ctx: buildContext(candles) };
    } catch {
      return null;
    }
  });
  const datasets = loaded.filter(Boolean);

  const buckets = new Map();
  datasets.forEach((dataset) => {
    const { candles, ctx, asset, timeframe } = dataset;
    const label = `${asset.symbol} · ${timeframe}`;
    STRATEGIES.forEach((strategy) => {
      const signals = new Array(candles.length).fill(null);
      for (let i = WARMUP; i < candles.length; i += 1) signals[i] = signalFor(strategy.n, ctx, i);
      CONFIGS.forEach((config, index) => {
        const key = `${strategy.n}|${index}`;
        const bucket = buckets.get(key) ?? emptyBucket();
        simulate(candles, ctx.atrValues, signals, config, (r) => pushTrade(bucket, label, r));
        buckets.set(key, bucket);
      });
    });
  });

  const results = STRATEGIES.map((strategy) => {
    let chosen = null;
    CONFIGS.forEach((config, index) => {
      const bucket = buckets.get(`${strategy.n}|${index}`);
      if (!bucket || !bucket.trades) return;
      const stats = summarize(bucket);
      const candidate = { config, index, stats, trades: bucket.trades, bucket };
      if (!chosen) {
        chosen = candidate;
        return;
      }
      const chosenValid = chosen.trades >= MIN_TRADES;
      const candidateValid = bucket.trades >= MIN_TRADES;
      if (candidateValid && !chosenValid) chosen = candidate;
      else if (candidateValid && chosenValid && stats.netPct > chosen.stats.netPct) chosen = candidate;
      else if (!candidateValid && !chosenValid && bucket.trades > chosen.trades) chosen = candidate;
    });

    if (!chosen) {
      return {
        n: strategy.n,
        name: strategy.name,
        group: strategy.group,
        trades: 0,
        winRate: 0,
        netPct: 0,
        avgR: 0,
        profitFactor: 0,
        maxDD: 0,
        config: "sem amostra",
        configIndex: -1,
        pair: "—",
        targets: [],
        target_count: 0,
        approved: false,
      };
    }

    const { stats } = chosen;
    return {
      n: strategy.n,
      name: strategy.name,
      group: strategy.group,
      ...stats,
      config: `${chosen.config.stopAtr}× ATR · R:R ${chosen.config.rr}`,
      configIndex: chosen.index,
      pair: bestPair(chosen.bucket),
      approved:
        chosen.trades >= MIN_TRADES &&
        stats.netPct > 0 &&
        ((stats.winRate > 55 && stats.netPct >= 6) || stats.netPct > 25),
    };
  });

  // Segunda passagem: com a configuração escolhida, mede cada setup par a par e
  // timeframe a timeframe. Só ficam as combinações que dão lucro, para o simulador
  // correr cada setup apenas onde ela funciona.
  const refined = results.map((row) => {
    const config = CONFIGS[row.configIndex];
    if (!config) return row;
    const found = [];
    datasets.forEach((dataset) => {
      const { candles, ctx, asset, timeframe } = dataset;
      const signals = new Array(candles.length).fill(null);
      for (let i = WARMUP; i < candles.length; i += 1) signals[i] = signalFor(row.n, ctx, i);
      const bucket = emptyBucket();
      simulate(candles, ctx.atrValues, signals, config, (r) => pushTrade(bucket, "", r));
      if (bucket.trades < MIN_PAIR_TRADES) return;
      const stats = summarize(bucket);
      if (stats.netPct <= 0) return;
      found.push({
        symbol: asset.symbol,
        timeframe,
        net_pct: stats.netPct,
        win_rate: stats.winRate,
        trades: bucket.trades,
      });
    });
    found.sort((a, b) => b.net_pct - a.net_pct);
    const targets = found.slice(0, MAX_TARGETS);
    return {
      ...row,
      pair: targets[0] ? `${targets[0].symbol} · ${targets[0].timeframe}` : "—",
      targets,
      target_count: targets.length,
    };
  });

  const ranked = [...refined].sort((a, b) => {
    if (a.approved !== b.approved) return a.approved ? -1 : 1;
    return b.netPct - a.netPct;
  });

  const approvedList = ranked.filter((item) => item.approved);
  const top = approvedList[0] ?? ranked[0];
  const liveShare = datasets.length
    ? Math.round((datasets.filter((dataset) => dataset.live).length / datasets.length) * 100)
    : 0;

  return {
    ran_at: new Date().toISOString(),
    scope: `${STRATEGIES.length} estratégias × ${new Set(datasets.map((dataset) => dataset.asset.symbol)).size} pares × ${TIMEFRAMES.length} timeframes`,
    combinations: STRATEGIES.length * datasets.length * CONFIGS.length,
    approved: approvedList.length,
    positive: ranked.filter((item) => item.target_count > 0).length,
    targets_total: ranked.reduce((sum, item) => sum + item.target_count, 0),
    best: top
      ? {
          label: `${top.name} · ${top.pair} · ${top.config}`,
          netPct: top.netPct,
          winRate: top.winRate,
        }
      : null,
    liveShare,
    datasets: datasets.length,
    duration_ms: Date.now() - started,
    results: ranked,
  };
}