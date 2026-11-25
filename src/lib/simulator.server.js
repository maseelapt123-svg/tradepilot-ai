import { MARKETS } from "@/lib/markets";
import { STRATEGIES } from "@/lib/strategies";
import { loadCandles, mapLimit } from "@/lib/market-data.server";
import { buildContext, confluenceFor, signalFor } from "@/lib/optimizer-rules.server";
import { SIM_PERIODS } from "@/lib/sim-periods";
import { LIVE_TIMEFRAMES, TF_SHORT } from "@/lib/timeframes";
import { RR_FLOOR } from "@/lib/mt-bridge.server";
import { MIN_STOP_PCT } from "@/lib/plan-scan.server";

/**
 * Simulador multi-setup e multi-timeframe: corre as 50 setups do catálogo (cada
 * uma com o stop × ATR e o R:R escolhidos pelo otimizador) em todos os pares e em
 * todos os timeframes escolhidos. Os trades de cada timeframe são aplicados por
 * ordem cronológica à mesma banca, com uma posição por par e até 30 em simultâneo.
 */

const WARMUP = 30;
const RISK_PCT = 1;
const SPREAD_ATR = 0.08;
const MAX_OPEN = 30;
// Regras da conta real, aplicadas aqui para o simulado não prometer o que o MT5 recusa:
// risco somado das posições abertas, travão de perda diária, grades de cripto e o
// mínimo de confirmações que o robô exige antes de entrar.
const MAX_RISK_PCT = 6;
const MAX_DAILY_LOSS_PCT = 10;
// Objetivo do dia: cumprido o lucro de 4% sobre o capital de abertura, o dia fecha e
// não se abrem mais posições — o ganho fica garantido. É o piso da banda de 4% a 6%
// que a conta pode configurar.
const DAILY_TARGET_PCT = 4;
const MAX_CRYPTO_GRADES = 2;
const MIN_VOTES = 10;
const MIN_BARS = 24;
const MAX_BARS = 260;
const MAX_CURVE_POINTS = 90;
const DEFAULT_STOP_ATR = 1.5;
const DEFAULT_RR = 2;

// Gestão de saídas testada no comparador: a 1R fecha 15% (TP1) e/ou o stop passa
// para a entrada (break even).
const TP1_R = 1;
const TP1_PART = 0.15;
const MANAGE_VARIANTS = ["none", "tp1", "be", "both"];
const NO_MANAGE = { tp1: false, be: false };
const MANAGE_FLAGS = {
  none: NO_MANAGE,
  tp1: { tp1: true, be: false },
  be: { tp1: false, be: true },
  both: { tp1: true, be: true },
};
const BOOK_TTL = 4 * 60 * 1000;
const BOOK_CACHE_MAX = 21;

const TF_MS = {
  "1m": 60_000,
  "3m": 180_000,
  "5m": 300_000,
  "15m": 900_000,
  "30m": 1_800_000,
  "1h": 3_600_000,
  "2h": 7_200_000,
  "4h": 14_400_000,
  "6h": 21_600_000,
  "1d": 86_400_000,
  "1w": 604_800_000,
};

const TF_HOLD = {
  "1m": 60,
  "3m": 36,
  "5m": 24,
  "15m": 18,
  "30m": 14,
  "1h": 12,
  "2h": 10,
  "4h": 8,
  "6h": 7,
  "1d": 6,
  "1w": 4,
};

const BOOK_CACHE = new Map();

export function barsFor(periodKey, timeframe) {
  const days = (SIM_PERIODS[periodKey] ?? SIM_PERIODS["1m"]).days;
  const target = Math.round((days * 86_400_000) / (TF_MS[timeframe] ?? TF_MS["1h"]));
  return Math.min(MAX_BARS, Math.max(MIN_BARS, target));
}

function parseConfig(text) {
  const stop = /([\d.]+)\s*[×x]/i.exec(text ?? "");
  const rr = /R:R\s*([\d.]+)/i.exec(text ?? "");
  return {
    stopAtr: stop ? Number(stop[1]) || DEFAULT_STOP_ATR : DEFAULT_STOP_ATR,
    rr: rr ? Number(rr[1]) || DEFAULT_RR : DEFAULT_RR,
  };
}

function setupUniverse(optimizedRows, { removeNegatives, useTargets }) {
  const byNumber = new Map();
  (optimizedRows ?? []).forEach((row) => {
    if (row && Number.isFinite(row.n) && row.config) byNumber.set(row.n, row);
  });
  const hasRun = byNumber.size > 0;

  const setups = STRATEGIES.map((strategy) => {
    const row = byNumber.get(strategy.n);
    const config = row ? parseConfig(row.config) : { stopAtr: DEFAULT_STOP_ATR, rr: DEFAULT_RR };
    const targets = useTargets && Array.isArray(row?.targets) ? row.targets : [];
    return {
      n: strategy.n,
      name: strategy.name,
      group: strategy.group,
      stopAtr: config.stopAtr,
      rr: config.rr,
      approved: !!row?.approved,
      profitable: targets.length > 0 || Number(row?.netPct) > 0,
      // targets: "SYMBOL|timeframe" — só onde a setup deu lucro no otimizador.
      targets: targets.length ? new Set(targets.filter((target) => typeof target === "string")) : null,
    };
  });

  if (!removeNegatives || !hasRun) return setups;
  return setups.filter((setup) => setup.profitable);
}

function trendAllows(ctx, index, direction) {
  const { e50, e200, adx, rsi } = ctx;
  const bullish = e50[index] > e200[index];
  if (direction === "long" ? !bullish : bullish) return false;
  if (!(adx[index] > 20)) return false;
  return direction === "long" ? rsi[index] > 45 && rsi[index] < 78 : rsi[index] > 22 && rsi[index] < 55;
}

// Percorre as velas até ao stop, ao alvo ou ao limite de tempo e devolve a saída.
// manage liga o TP1 (fecha 15% a 1R) e o break even (stop na entrada a 1R).
function exitFor(candles, i, last, long, entry, risk, target, hold, manage) {
  let stop = long ? entry - risk : entry + risk;
  let tp1 = 0;
  let realized = 0;
  let beMoved = false;
  const limit = Math.min(last, i + hold);
  let exitPrice = null;
  let exitIndex = limit;

  for (let k = i + 1; k <= limit; k += 1) {
    const bar = candles[k];

    if (manage.tp1 && !tp1) {
      const level = long ? entry + risk * TP1_R : entry - risk * TP1_R;
      if (long ? bar.h >= level : bar.l <= level) {
        tp1 = TP1_PART;
        realized = (long ? level - entry : entry - level) * TP1_PART;
        if (manage.be) {
          stop = entry;
          beMoved = true;
        }
      }
    }

    // Break even só depois do TP1: sem fechar os 15%, o stop só passa para a
    // entrada quando o nível do TP1 é atingido.
    if (manage.be && !beMoved && !tp1) {
      const level = long ? entry + risk * TP1_R : entry - risk * TP1_R;
      if (long ? bar.h >= level : bar.l <= level) {
        stop = entry;
        beMoved = true;
      }
    }

    if (long ? bar.l <= stop : bar.h >= stop) {
      exitPrice = stop;
      exitIndex = k;
      break;
    }
    if (long ? bar.h >= target : bar.l <= target) {
      exitPrice = target;
      exitIndex = k;
      break;
    }
  }
  if (exitPrice == null) exitPrice = candles[exitIndex].c;

  const remaining = 1 - tp1;
  const diff = realized + (long ? exitPrice - entry : entry - exitPrice) * remaining;
  return { exit: exitPrice, exit_at: candles[exitIndex].t, index: exitIndex, diff };
}

function collectTrades(dataset, setup, options, out) {
  const { candles, ctx, start, asset } = dataset;
  const market = asset.market;
  if (setup.targets && !setup.targets.has(`${asset.symbol}|${options.timeframe}`)) return;
  const last = candles.length - 1;
  let i = start;

  while (i < last) {
    const direction = signalFor(setup.n, ctx, i);
    if (!direction || (options.aiFilter && !trendAllows(ctx, i, direction))) {
      i += 1;
      continue;
    }

    // Confirmações do robô: sem votos suficientes a entrada nunca chega ao MT5, por
    // isso também não conta aqui.
    const { bull, bear } = confluenceFor(ctx, i);
    const votes = direction === "long" ? bull : bear;
    if (votes < MIN_VOTES) {
      i += 1;
      continue;
    }

    const entry = candles[i].c;
    const atrRaw = ctx.atrValues[i];
    const atr = Number.isFinite(atrRaw) && atrRaw > 0 ? atrRaw : entry * 0.005;
    // Stop mínimo por mercado, igual ao que o bridge aplica antes de enviar a ordem.
    const risk = Math.max(atr * setup.stopAtr, entry * (MIN_STOP_PCT[market] ?? 0.0015));
    if (!(risk > 0)) {
      i += 1;
      continue;
    }

    const long = direction === "long";
    // Piso de R:R por mercado: o alvo do setup só conta se chegar a este mínimo.
    const rr = Math.max(setup.rr, RR_FLOOR[market] ?? 2);
    const target = long ? entry + risk * rr : entry - risk * rr;
    const manage = options.manage ?? NO_MANAGE;
    const chosen = exitFor(candles, i, last, long, entry, risk, target, options.hold, manage);
    const variants = options.variants
      ? {
          none: manage.tp1 || manage.be ? exitFor(candles, i, last, long, entry, risk, target, options.hold, NO_MANAGE) : chosen,
          tp1: exitFor(candles, i, last, long, entry, risk, target, options.hold, { tp1: true, be: false }),
          be: exitFor(candles, i, last, long, entry, risk, target, options.hold, { tp1: false, be: true }),
          both: exitFor(candles, i, last, long, entry, risk, target, options.hold, { tp1: true, be: true }),
        }
      : null;

    out.push({
      symbol: asset.symbol,
      name: asset.name,
      side: direction,
      at: candles[i].t,
      exit_at: chosen.exit_at,
      entry,
      exit: chosen.exit,
      risk,
      atr,
      diff: chosen.diff,
      market,
      votes,
      variants,
      setup: setup.n,
      setup_name: setup.name,
      timeframe: options.timeframe,
    });

    i = chosen.index + 1;
  }
}

async function timeframeBook({ period, timeframe, setups, aiFilter, mode, signature, variants, manage }) {
  const flags = manage ?? NO_MANAGE;
  const key = `${period}|${timeframe}|${mode}|${aiFilter ? 1 : 0}|${variants ? "v" : ""}|${flags.tp1 ? 1 : 0}${
    flags.be ? 1 : 0
  }|${signature ?? ""}`;
  const cached = BOOK_CACHE.get(key);
  if (cached && Date.now() - cached.at < BOOK_TTL) return cached.value;

  const bars = barsFor(period, timeframe);
  const loaded = await mapLimit(MARKETS, 6, async (asset) => {
    try {
      const { candles, live } = await loadCandles(asset, timeframe);
      if (!candles || candles.length < MIN_BARS + 12) return null;
      return {
        asset,
        candles,
        live,
        ctx: buildContext(candles),
        start: Math.max(WARMUP, candles.length - bars),
      };
    } catch {
      return null;
    }
  });
  const datasets = loaded.filter(Boolean);
  const trades = [];
  const options = {
    hold: TF_HOLD[timeframe] ?? 12,
    aiFilter,
    timeframe,
    variants: !!variants,
    manage: flags,
  };

  datasets.forEach((dataset) => {
    setups.forEach((setup) => collectTrades(dataset, setup, options, trades));
  });

  const value = {
    trades,
    bars,
    datasets: datasets.length,
    symbols: datasets.map((dataset) => dataset.asset.symbol),
    live: datasets.filter((dataset) => dataset.live).length,
  };
  BOOK_CACHE.set(key, { at: Date.now(), value });
  if (BOOK_CACHE.size > BOOK_CACHE_MAX) BOOK_CACHE.delete(BOOK_CACHE.keys().next().value);
  return value;
}

// Dia de calendário de Lisboa: é assim que a conta real conta a perda do dia.
function dayOf(at) {
  return new Date(at).toLocaleDateString("sv-SE", { timeZone: "Europe/Lisbon" });
}

function resetDay(day, at, balance) {
  const key = dayOf(at);
  if (key === day.key) return;
  day.key = key;
  day.start = balance;
  day.stopped = false;
  day.done = false;
}

// Regras da conta real: travão diário, teto de risco em aberto, limite de grades de
// cripto e uma posição por par. Sem isto o simulado abria trinta posições a 1% e
// deixava o dia correr até ao fim.
function accountAllows(open, trade, day) {
  if (day.stopped || day.done) return false;
  if (open.length >= MAX_OPEN) return false;
  if ((open.length + 1) * RISK_PCT > MAX_RISK_PCT) return false;
  if (open.some((position) => position.symbol === trade.symbol)) return false;
  if (
    trade.market === "cripto" &&
    open.filter((position) => position.market === "cripto").length >= MAX_CRYPTO_GRADES
  ) {
    return false;
  }
  return true;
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
  const timeframes = (config.timeframes?.length ? config.timeframes : LIVE_TIMEFRAMES).filter((tf) =>
    LIVE_TIMEFRAMES.includes(tf),
  );
  const mode = config.mode === "all" ? "all" : "optimized";
  const removeNegatives = !!config.removeNegatives;
  const setups = setupUniverse(mode === "optimized" ? config.optimized : null, {
    removeNegatives,
    useTargets: mode === "optimized",
  });
  const signature = `${removeNegatives ? "neg" : "all"}|${config.runId ?? ""}`;
  const manageKey = MANAGE_FLAGS[config.manage] ? config.manage : "none";
  const manage = MANAGE_FLAGS[manageKey];

  const startBalance = config.balance;
  let balance = startBalance;
  let peak = startBalance;
  let maxDD = 0;
  let wins = 0;
  let gain = 0;
  let loss = 0;

  const curve = [];
  const pairs = new Map();
  const setupRows = new Map();
  const tfRows = [];
  const executed = [];
  const symbolsSeen = new Set();
  let datasets = 0;
  let liveDatasets = 0;

  for (const timeframe of timeframes) {
    const book = await timeframeBook({
      period: config.period,
      timeframe,
      setups,
      aiFilter: !!config.aiFilter,
      mode,
      signature,
      manage,
    });
    datasets += book.datasets;
    liveDatasets += book.live;
    book.symbols.forEach((symbol) => symbolsSeen.add(symbol));

    const candidates = [...book.trades].sort((a, b) => a.at - b.at);
    const open = [];
    const day = { key: null, start: balance, stopped: false };
    const tfStart = balance;
    let tfTrades = 0;
    let tfWins = 0;
    let tfPnl = 0;

    for (const trade of candidates) {
      if (balance <= 0) break;

      for (let k = open.length - 1; k >= 0; k -= 1) {
        if (open[k].exit_at <= trade.at) open.splice(k, 1);
      }
      resetDay(day, trade.at, balance);
      if (!accountAllows(open, trade, day)) continue;

      const basis = config.compound ? balance : startBalance;
      const units = (basis * RISK_PCT) / 100 / trade.risk;
      const spreadCost = config.spread ? trade.atr * SPREAD_ATR : 0;
      const pnl = (trade.diff - spreadCost) * units;

      balance = Math.max(balance + pnl, 0);
      if (day.start > 0 && balance <= day.start * (1 - MAX_DAILY_LOSS_PCT / 100)) day.stopped = true;
      if (day.start > 0 && balance >= day.start * (1 + DAILY_TARGET_PCT / 100)) day.done = true;
      if (pnl > 0) {
        wins += 1;
        gain += pnl;
        tfWins += 1;
      } else {
        loss += Math.abs(pnl);
      }
      if (balance > peak) peak = balance;
      const drawdown = peak > 0 ? ((peak - balance) / peak) * 100 : 0;
      if (drawdown > maxDD) maxDD = drawdown;

      open.push({ symbol: trade.symbol, exit_at: trade.exit_at, market: trade.market });
      tfTrades += 1;
      tfPnl += pnl;

      curve.push({ t: trade.exit_at, balance: Number(balance.toFixed(2)) });

      const pair = pairs.get(trade.symbol) ?? { symbol: trade.symbol, name: trade.name, trades: 0, pnl: 0 };
      pair.trades += 1;
      pair.pnl += pnl;
      pairs.set(trade.symbol, pair);

      const srow = setupRows.get(trade.setup) ?? {
        n: trade.setup,
        name: trade.setup_name,
        trades: 0,
        wins: 0,
        pnl: 0,
        timeframes: new Set(),
      };
      srow.trades += 1;
      if (pnl > 0) srow.wins += 1;
      srow.pnl += pnl;
      srow.timeframes.add(timeframe);
      setupRows.set(trade.setup, srow);

      executed.push({ ...trade, pnl: Number(pnl.toFixed(2)) });
    }

    tfRows.push({
      timeframe,
      bars: book.bars,
      trades: tfTrades,
      win_rate: tfTrades ? Number(((tfWins / tfTrades) * 100).toFixed(1)) : 0,
      pnl: Number(tfPnl.toFixed(2)),
      return_pct: tfStart > 0 ? Number(((tfPnl / tfStart) * 100).toFixed(2)) : 0,
    });
  }

  const count = executed.length;
  const netPnl = balance - startBalance;
  const best = executed.reduce((acc, item) => (!acc || item.pnl > acc.pnl ? item : acc), null);
  const worst = executed.reduce((acc, item) => (!acc || item.pnl < acc.pnl ? item : acc), null);

  const bestTimeframe = tfRows.reduce((acc, row) => (!acc || row.return_pct > acc.return_pct ? row : acc), null);
  const setupList = [...setupRows.values()]
    .sort((a, b) => b.pnl - a.pnl)
    .slice(0, 8)
    .map((row) => ({
      n: row.n,
      name: row.name,
      trades: row.trades,
      win_rate: Number(((row.wins / row.trades) * 100).toFixed(1)),
      pnl: Number(row.pnl.toFixed(2)),
      timeframes: row.timeframes.size,
    }));

  return {
    ran_at: new Date().toISOString(),
    period: config.period,
    period_label: period.label,
    timeframe_label: timeframes.map((tf) => TF_SHORT[tf] ?? tf).join(" · "),
    timeframes: tfRows,
    setups: setupList,
    setups_tested: setups.length,
    removed_setups: Math.max(STRATEGIES.length - setups.length, 0),
    targets_only: mode === "optimized" && removeNegatives,
    mode,
    optimized: mode === "optimized" && (config.optimized ?? []).length > 0,
    start_balance: startBalance,
    final_balance: Number(balance.toFixed(2)),
    net_pnl: Number(netPnl.toFixed(2)),
    return_pct: Number(((netPnl / startBalance) * 100).toFixed(2)),
    trades: count,
    wins,
    win_rate: count ? Number(((wins / count) * 100).toFixed(1)) : 0,
    profit_factor: loss > 0 ? Number((gain / loss).toFixed(2)) : gain > 0 ? 9.99 : 0,
    max_dd: Number(maxDD.toFixed(1)),
    best_timeframe: bestTimeframe ? bestTimeframe.timeframe : null,
    best: best ? { symbol: best.symbol, pnl: best.pnl } : null,
    worst: worst ? { symbol: worst.symbol, pnl: worst.pnl } : null,
    curve: sampleCurve(
      curve.length ? [{ t: curve[0].t, balance: Number(startBalance.toFixed(2)) }, ...curve] : [],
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
      timeframe: trade.timeframe,
    })),
    live_share: datasets ? Math.round((liveDatasets / datasets) * 100) : 0,
    symbols: symbolsSeen.size,
    datasets,
    duration_ms: Date.now() - started,
    settings: {
      spread: !!config.spread,
      compound: !!config.compound,
      ai_filter: !!config.aiFilter,
      risk_pct: RISK_PCT,
      max_open: MAX_OPEN,
      max_risk_pct: MAX_RISK_PCT,
      max_daily_loss_pct: MAX_DAILY_LOSS_PCT,
      daily_target_pct: DAILY_TARGET_PCT,
      min_votes: MIN_VOTES,
      manage: manageKey,
    },
  };
}

function simulateVariant(trades, variant, config) {
  const startBalance = config.balance;
  let balance = startBalance;
  let peak = startBalance;
  let maxDD = 0;
  let wins = 0;
  let gain = 0;
  let loss = 0;
  let count = 0;
  const open = [];
  const day = { key: null, start: startBalance, stopped: false };

  for (const trade of trades) {
    if (balance <= 0) break;
    const exit = trade.variants[variant];

    for (let k = open.length - 1; k >= 0; k -= 1) {
      if (open[k].exit_at <= trade.at) open.splice(k, 1);
    }
    resetDay(day, trade.at, balance);
    if (!accountAllows(open, trade, day)) continue;

    const basis = config.compound ? balance : startBalance;
    const units = (basis * RISK_PCT) / 100 / trade.risk;
    const spreadCost = config.spread ? trade.atr * SPREAD_ATR : 0;
    const pnl = (exit.diff - spreadCost) * units;

    balance = Math.max(balance + pnl, 0);
    if (day.start > 0 && balance <= day.start * (1 - MAX_DAILY_LOSS_PCT / 100)) day.stopped = true;
    if (day.start > 0 && balance >= day.start * (1 + DAILY_TARGET_PCT / 100)) day.done = true;
    if (pnl > 0) {
      wins += 1;
      gain += pnl;
    } else {
      loss += Math.abs(pnl);
    }
    if (balance > peak) peak = balance;
    const drawdown = peak > 0 ? ((peak - balance) / peak) * 100 : 0;
    if (drawdown > maxDD) maxDD = drawdown;

    open.push({ symbol: trade.symbol, exit_at: exit.exit_at, market: trade.market });
    count += 1;
  }

  return {
    variant,
    trades: count,
    final_balance: Number(balance.toFixed(2)),
    net_pnl: Number((balance - startBalance).toFixed(2)),
    return_pct: startBalance > 0 ? Number((((balance - startBalance) / startBalance) * 100).toFixed(2)) : 0,
    win_rate: count ? Number(((wins / count) * 100).toFixed(1)) : 0,
    max_dd: Number(maxDD.toFixed(1)),
    profit_factor: loss > 0 ? Number((gain / loss).toFixed(2)) : gain > 0 ? 9.99 : 0,
  };
}

/** Corre a mesma simulação com e sem TP1 e break even e diz qual rende mais. */
export async function compareManage(config) {
  const started = Date.now();
  const timeframes = (config.timeframes?.length ? config.timeframes : LIVE_TIMEFRAMES).filter((tf) =>
    LIVE_TIMEFRAMES.includes(tf),
  );
  const mode = config.mode === "all" ? "all" : "optimized";
  const setups = setupUniverse(mode === "optimized" ? config.optimized : null, {
    removeNegatives: !!config.removeNegatives,
    useTargets: mode === "optimized",
  });
  const signature = `${mode}|${config.removeNegatives ? "neg" : "all"}|${config.runId ?? ""}`;

  const all = [];
  let datasets = 0;
  for (const timeframe of timeframes) {
    const book = await timeframeBook({
      period: config.period,
      timeframe,
      setups,
      aiFilter: !!config.aiFilter,
      mode,
      signature,
      variants: true,
    });
    datasets += book.datasets;
    all.push(...book.trades);
  }
  all.sort((a, b) => a.at - b.at);

  const rows = MANAGE_VARIANTS.map((variant) => simulateVariant(all, variant, config));
  const best = rows.reduce((acc, row) => (!acc || row.net_pnl > acc.net_pnl ? row : acc), null);

  return {
    rows,
    best: best?.variant ?? null,
    trades: all.length,
    setups_tested: setups.length,
    timeframes: timeframes.length,
    datasets,
    start_balance: config.balance,
    duration_ms: Date.now() - started,
  };
}