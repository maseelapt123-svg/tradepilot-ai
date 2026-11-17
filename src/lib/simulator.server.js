import { MARKETS } from "@/lib/markets";
import { loadCandles, mapLimit } from "@/lib/market-data.server";
import { buildContext, confluenceFor } from "@/lib/optimizer-rules.server";
import { SIM_PERIODS } from "@/lib/sim-periods";

/**
 * Simulador de trades: corre os sinais de confluência (12C / Sniper 20) sobre
 * as velas do período escolhido, em todos os pares, e aplica os trades por ordem
 * cronológica a uma banca única. Risco fixo de 1% por trade, stop 1,5× ATR e R:R 2.
 */

const WARMUP = 30;
const RISK_PCT = 1;
const STOP_ATR = 1.5;
const RR = 2;
const SPREAD_ATR = 0.08;
const MAX_CURVE_POINTS = 70;

function aiAllows(ctx, index, direction, conf) {
  const strength = direction === "long" ? conf.bull : conf.bear;
  if (strength < 13) return false;
  const { e50, e200, adx, rsi } = ctx;
  const trend = direction === "long" ? e50[index] > e200[index] : e50[index] < e200[index];
  const momentum = direction === "long" ? rsi[index] > 45 && rsi[index] < 76 : rsi[index] > 24 && rsi[index] < 55;
  return trend && momentum && adx[index] > 20;
}

function datasetTrades(dataset, cfg) {
  const { candles, ctx, start } = dataset;
  const trades = [];
  let i = start;

  while (i < candles.length - 1) {
    const conf = confluenceFor(ctx, i);
    let direction = conf.direction;
    if (direction && cfg.aiFilter && !aiAllows(ctx, i, direction, conf)) direction = null;
    if (!direction) {
      i += 1;
      continue;
    }

    const long = direction === "long";
    const entry = candles[i].c;
    const atrRaw = ctx.atrValues[i];
    const atr = Number.isFinite(atrRaw) && atrRaw > 0 ? atrRaw : entry * 0.005;
    const risk = atr * STOP_ATR;
    if (!(risk > 0)) {
      i += 1;
      continue;
    }

    const stop = long ? entry - risk : entry + risk;
    const target = long ? entry + risk * RR : entry - risk * RR;
    let exitPrice = null;
    let exitIndex = Math.min(candles.length - 1, i + cfg.hold);

    for (let k = i + 1; k < candles.length && k <= i + cfg.hold; k += 1) {
      const bar = candles[k];
      if (long) {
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

    trades.push({
      symbol: dataset.asset.symbol,
      name: dataset.asset.name,
      side: direction,
      at: candles[i].t,
      exit_at: candles[exitIndex].t,
      entry,
      exit: exitPrice,
      risk,
      atr,
      diff: long ? exitPrice - entry : entry - exitPrice,
    });

    i = exitIndex + 1;
  }

  return trades;
}

function sampleCurve(curve) {
  if (curve.length <= MAX_CURVE_POINTS) return curve;
  const step = Math.ceil(curve.length / MAX_CURVE_POINTS);
  const out = curve.filter((_, index) => index % step === 0);
  if (out[out.length - 1] !== curve[curve.length - 1]) out.push(curve[curve.length - 1]);
  return out;
}

export async function runSimulation(config) {
  const started = Date.now();
  const period = SIM_PERIODS[config.period] ?? SIM_PERIODS["1m"];

  const datasets = await mapLimit(MARKETS, 6, async (asset) => {
    try {
      const { candles, live } = await loadCandles(asset, period.timeframe);
      if (!candles || candles.length < WARMUP + 20) return null;
      return {
        asset,
        candles,
        ctx: buildContext(candles),
        start: Math.max(WARMUP, candles.length - period.bars),
        live,
      };
    } catch {
      return null;
    }
  });
  const valid = datasets.filter(Boolean);
  const allTrades = valid.flatMap((dataset) => datasetTrades(dataset, { hold: period.hold, aiFilter: config.aiFilter }));
  allTrades.sort((a, b) => a.at - b.at);

  const startBalance = config.balance;
  let balance = startBalance;
  let peak = startBalance;
  let maxDD = 0;
  let wins = 0;
  let gain = 0;
  let loss = 0;
  const curve = [];
  const pairs = new Map();
  const executed = [];

  for (const trade of allTrades) {
    if (balance <= 0) break;
    const basis = config.compound ? balance : startBalance;
    const units = (basis * RISK_PCT) / 100 / trade.risk;
    const spreadCost = config.spread ? trade.atr * SPREAD_ATR : 0;
    const pnl = (trade.diff - spreadCost) * units;

    balance = Math.max(balance + pnl, 0);
    if (pnl > 0) {
      wins += 1;
      gain += pnl;
    } else {
      loss += Math.abs(pnl);
    }
    if (balance > peak) peak = balance;
    const drawdown = peak > 0 ? ((peak - balance) / peak) * 100 : 0;
    if (drawdown > maxDD) maxDD = drawdown;

    curve.push({ t: trade.exit_at, balance: Number(balance.toFixed(2)) });

    const row = pairs.get(trade.symbol) ?? { symbol: trade.symbol, name: trade.name, trades: 0, pnl: 0 };
    row.trades += 1;
    row.pnl += pnl;
    pairs.set(trade.symbol, row);

    executed.push({ ...trade, pnl: Number(pnl.toFixed(2)) });
  }

  const count = executed.length;
  const netPnl = balance - startBalance;
  const best = executed.reduce((acc, item) => (!acc || item.pnl > acc.pnl ? item : acc), null);
  const worst = executed.reduce((acc, item) => (!acc || item.pnl < acc.pnl ? item : acc), null);

  return {
    ran_at: new Date().toISOString(),
    period: config.period,
    period_label: period.label,
    timeframe: period.timeframe,
    start_balance: startBalance,
    final_balance: Number(balance.toFixed(2)),
    net_pnl: Number(netPnl.toFixed(2)),
    return_pct: Number(((netPnl / startBalance) * 100).toFixed(2)),
    trades: count,
    wins,
    win_rate: count ? Number(((wins / count) * 100).toFixed(1)) : 0,
    profit_factor: loss > 0 ? Number((gain / loss).toFixed(2)) : gain > 0 ? 9.99 : 0,
    max_dd: Number(maxDD.toFixed(1)),
    best: best ? { symbol: best.symbol, pnl: best.pnl } : null,
    worst: worst ? { symbol: worst.symbol, pnl: worst.pnl } : null,
    curve: sampleCurve(
      curve.length ? [{ t: allTrades[0].at, balance: Number(startBalance.toFixed(2)) }, ...curve] : [],
    ),
    pairs: [...pairs.values()]
      .sort((a, b) => b.pnl - a.pnl)
      .slice(0, 8)
      .map((row) => ({ ...row, pnl: Number(row.pnl.toFixed(2)) })),
    recent: executed.slice(-12).reverse().map((trade) => ({
      symbol: trade.symbol,
      name: trade.name,
      side: trade.side,
      pnl: trade.pnl,
      at: trade.at,
    })),
    live_share: valid.length ? Math.round((valid.filter((dataset) => dataset.live).length / valid.length) * 100) : 0,
    symbols: valid.length,
    duration_ms: Date.now() - started,
    settings: {
      spread: !!config.spread,
      compound: !!config.compound,
      ai_filter: !!config.aiFilter,
      risk_pct: RISK_PCT,
      stop_atr: STOP_ATR,
      rr: RR,
    },
  };
}