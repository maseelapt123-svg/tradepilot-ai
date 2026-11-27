import { MARKETS } from "@/lib/markets";
import { OPTIMIZER, STRATEGIES, inOptimizer } from "@/lib/strategies";
import { buildContext, confluenceFor, signalFor } from "@/lib/optimizer-rules.server";
import { MIN_STOP_PCT } from "@/lib/plan-scan.server";

// Experiência: entrada no fecho da vela do sinal contra entrada só no reteste.
// Teste cego em quatro janelas seguidas: 37,5% escolhe, 12,5% valida, 12,5% mede.
const WARMUP = 30;
const MAX_HOLD = 1500;
const MIN_IS = 24;
const MIN_VAL = 10;
const CAP = 4000;
const SEGS = 8;
const FOLDS = [0, 1, 2, 3];
const SPREAD_PCT = { forex: 0.00012, metais: 0.0002, indices: 0.00015, cripto: 0.0004, acoes: 0.0004 };
const CONFIGS = OPTIMIZER.stopAtr.flatMap((stopAtr) => OPTIMIZER.rr.map((rr) => ({ stopAtr, rr })));
const BUCKET = { "1m": "curto", "3m": "curto", "5m": "curto", "6h": "longo", "1d": "longo", "1w": "longo" };
const YAHOO = {
  "1m": ["1m", "7d", 1],
  "3m": ["1m", "7d", 3],
  "5m": ["5m", "60d", 1],
  "15m": ["15m", "60d", 1],
  "30m": ["30m", "60d", 1],
  "1h": ["60m", "730d", 1],
  "2h": ["60m", "730d", 2],
  "4h": ["60m", "730d", 4],
  "6h": ["60m", "730d", 6],
  "1d": ["1d", "10y", 1],
  "1w": ["1wk", "10y", 1],
};

const pull = (x) => (d, i, long, atr) => (long ? d.c[i] - atr * x : d.c[i] + atr * x);
const mid = (d, i, long) => {
  const m = (d.h[i] + d.l[i]) / 2;
  return long ? Math.min(m, d.c[i]) : Math.max(m, d.c[i]);
};
const open = (d, i, long) => (long ? Math.min(d.o[i], d.c[i]) : Math.max(d.o[i], d.c[i]));
const broken = (n) => (d, i, long) => {
  let level = long ? -Infinity : Infinity;
  for (let k = Math.max(0, i - n); k < i; k += 1) level = long ? Math.max(level, d.h[k]) : Math.min(level, d.l[k]);
  return (long ? d.c[i] > level : d.c[i] < level) ? level : null;
};

export const MODES = {
  close: {},
  atr25: { level: pull(0.25), window: 6, stop: "keep" },
  atr50: { level: pull(0.5), window: 6, stop: "keep" },
  atr100: { level: pull(1), window: 6, stop: "keep" },
  atr50s: { level: pull(0.5), window: 6, stop: "shift" },
  atr100s: { level: pull(1), window: 6, stop: "shift" },
  atr50w3: { level: pull(0.5), window: 3, stop: "keep" },
  atr50w12: { level: pull(0.5), window: 12, stop: "keep" },
  atr50w24: { level: pull(0.5), window: 24, stop: "keep" },
  atr50c: { level: pull(0.5), window: 6, stop: "keep", confirm: true },
  mid: { level: mid, window: 6, stop: "keep" },
  mids: { level: mid, window: 6, stop: "shift" },
  midc: { level: mid, window: 6, stop: "keep", confirm: true },
  open: { level: open, window: 6, stop: "keep" },
  opens: { level: open, window: 6, stop: "shift" },
  openc: { level: open, window: 6, stop: "keep", confirm: true },
  brk10: { level: broken(10), window: 12, stop: "keep" },
  brk20: { level: broken(20), window: 12, stop: "keep" },
  brk20s: { level: broken(20), window: 12, stop: "shift" },
  brk20c: { level: broken(20), window: 12, stop: "keep", confirm: true },
};

async function mapLimit(items, limit, fn) {
  const output = new Array(items.length);
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (cursor < items.length) {
        const index = cursor;
        cursor += 1;
        output[index] = await fn(items[index]);
      }
    }),
  );
  return output;
}

async function getJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15",
        Accept: "application/json",
      },
    });
    if (!res.ok) throw new Error(`http ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function binanceDeep(symbol, interval) {
  const out = [];
  let end = null;
  while (out.length < CAP) {
    const rows = await getJson(
      `https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=${interval}&limit=1000${end ? `&endTime=${end}` : ""}`,
    );
    if (!Array.isArray(rows) || !rows.length) break;
    out.unshift(...rows.map((row) => ({ t: row[0], o: +row[1], h: +row[2], l: +row[3], c: +row[4], v: +row[5] })));
    end = rows[0][0] - 1;
    if (rows.length < 1000) break;
  }
  return out.slice(-CAP);
}

function yahooDeep(asset, interval, range) {
  const store = (globalThis.__retestYahoo ??= new Map());
  const key = `${asset.yahoo}|${interval}`;
  if (!store.has(key)) {
    const job = getJson(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(asset.yahoo)}?interval=${interval}&range=${range}&includePrePost=false`,
    ).then((json) => {
      const result = json?.chart?.result?.[0];
      const quote = result?.indicators?.quote?.[0] ?? {};
      const stamps = result?.timestamp ?? [];
      const candles = [];
      for (let i = 0; i < stamps.length; i += 1) {
        const o = quote.open?.[i];
        const h = quote.high?.[i];
        const l = quote.low?.[i];
        const c = quote.close?.[i];
        if ([o, h, l, c].some((v) => v == null || Number.isNaN(v))) continue;
        candles.push({ t: stamps[i] * 1000, o, h, l, c, v: quote.volume?.[i] || 0 });
      }
      return candles;
    });
    job.catch(() => store.delete(key));
    store.set(key, job);
  }
  return store.get(key);
}

function aggregate(candles, factor) {
  if (factor === 1) return candles;
  const out = [];
  for (let i = 0; i + factor <= candles.length; i += factor) {
    let h = -Infinity;
    let l = Infinity;
    let v = 0;
    for (let k = i; k < i + factor; k += 1) {
      h = Math.max(h, candles[k].h);
      l = Math.min(l, candles[k].l);
      v += candles[k].v || 0;
    }
    out.push({ t: candles[i].t, o: candles[i].o, h, l, c: candles[i + factor - 1].c, v });
  }
  return out;
}

async function deepCandles(asset, timeframe) {
  if (asset.binance && !globalThis.__binanceDown) {
    try {
      return await binanceDeep(asset.binance, timeframe);
    } catch {
      globalThis.__binanceDown = true;
    }
  }
  const [interval, range, factor] = YAHOO[timeframe];
  return aggregate(await yahooDeep(asset, interval, range), factor).slice(-CAP);
}

async function loadAll(timeframes, budgetMs) {
  const started = Date.now();
  const cache = (globalThis.__retestDeep ??= new Map());
  const pairs = MARKETS.flatMap((asset) =>
    timeframes.filter((tf) => inOptimizer(asset.market, tf)).map((timeframe) => ({ asset, timeframe })),
  );
  let pending = 0;
  let failed = 0;
  const loaded = await mapLimit(pairs, 8, async ({ asset, timeframe }) => {
    const key = `${asset.symbol}|${timeframe}`;
    if (cache.has(key)) return cache.get(key);
    if (Date.now() - started > budgetMs) {
      pending += 1;
      return null;
    }
    try {
      const candles = await deepCandles(asset, timeframe);
      if (!candles || candles.length < 200) {
        cache.set(key, null);
        return null;
      }
      const ctx = buildContext(candles);
      const votes = new Map();
      const signals = STRATEGIES.map((strategy) => {
        const list = [];
        for (let i = WARMUP; i < candles.length; i += 1) {
          const direction = signalFor(strategy.n, ctx, i);
          if (!direction) continue;
          let vote = votes.get(i);
          if (!vote) {
            vote = confluenceFor(ctx, i);
            votes.set(i, vote);
          }
          if ((direction === "long" ? vote.bull : vote.bear) >= OPTIMIZER.minVotes) list.push([i, direction]);
        }
        return list;
      });
      const item = {
        asset,
        timeframe,
        n: candles.length,
        o: Float64Array.from(candles, (bar) => bar.o),
        h: Float64Array.from(candles, (bar) => bar.h),
        l: Float64Array.from(candles, (bar) => bar.l),
        c: Float64Array.from(candles, (bar) => bar.c),
        atr: Float64Array.from(ctx.atrValues, (value) => value || 0),
        signals,
      };
      cache.set(key, item);
      return item;
    } catch (error) {
      failed += 1;
      globalThis.__retestError = `${key}: ${error?.message ?? error}`;
      return null;
    }
  });
  return { data: loaded.filter(Boolean), pending, failed };
}

const blank = () => ({ trades: 0, wins: 0, netR: 0 });
function add(row, r) {
  const value = Number.isFinite(r) ? Math.max(Math.min(r, 20), -1.5) : 0;
  row.trades += 1;
  if (value > 0) row.wins += 1;
  row.netR += value;
}
function merge(into, row) {
  into.trades += row.trades;
  into.wins += row.wins;
  into.netR += row.netR;
}
const brief = (row) => ({
  trades: row.trades,
  win: row.trades ? Number(((row.wins / row.trades) * 100).toFixed(1)) : 0,
  netR: Number(row.netR.toFixed(0)),
  exp: row.trades ? Number((row.netR / row.trades).toFixed(3)) : 0,
});

function simulate(d, signals, config, mode, onTrade, count) {
  const { h, l, c, atr, n } = d;
  const floorPct = MIN_STOP_PCT[d.asset.market] ?? 0.0015;
  const costPct = SPREAD_PCT[d.asset.market] ?? 0.0002;
  let cursor = 0;
  while (cursor < signals.length) {
    const i = signals[cursor][0];
    const long = signals[cursor][1] === "long";
    const close = c[i];
    const a = atr[i] > 0 ? atr[i] : close * 0.005;
    const baseRisk = Math.max(a * config.stopAtr, close * floorPct);
    let entry = close;
    let risk = baseRisk;
    let fillBar = i;
    let stoppedAtFill = false;
    count.attempts += 1;

    if (mode.level) {
      const level = mode.level(d, i, long, a);
      const baseStop = long ? close - baseRisk : close + baseRisk;
      let found = -1;
      if (level != null && (long ? level > baseStop : level < baseStop)) {
        const end = Math.min(n - 1, i + mode.window);
        for (let k = i + 1; k <= end; k += 1) {
          if (!(long ? l[k] <= level : h[k] >= level)) continue;
          if (mode.confirm) {
            if (long ? l[k] <= baseStop : h[k] >= baseStop) break;
            if (long ? c[k] > level : c[k] < level) {
              found = k;
              break;
            }
            continue;
          }
          found = k;
          break;
        }
      }
      if (found < 0) {
        cursor += 1;
        continue;
      }
      fillBar = found;
      entry = mode.confirm ? c[found] : level;
      risk = mode.stop === "shift" ? baseRisk : Math.max(Math.abs(entry - baseStop), entry * floorPct);
      const stopAt = long ? entry - risk : entry + risk;
      if (!mode.confirm && (long ? l[found] <= stopAt : h[found] >= stopAt)) stoppedAtFill = true;
    }
    count.fills += 1;

    const stop = long ? entry - risk : entry + risk;
    const target = long ? entry + risk * config.rr : entry - risk * config.rr;
    let exitPrice = null;
    let exitIndex = fillBar;
    if (stoppedAtFill) exitPrice = stop;
    else {
      exitIndex = Math.min(n - 1, fillBar + MAX_HOLD);
      for (let k = fillBar + 1; k < n && k <= fillBar + MAX_HOLD; k += 1) {
        if (long ? l[k] <= stop : h[k] >= stop) {
          exitPrice = stop;
          exitIndex = k;
          break;
        }
        if (long ? h[k] >= target : l[k] <= target) {
          exitPrice = target;
          exitIndex = k;
          break;
        }
      }
      if (exitPrice == null) exitPrice = c[exitIndex];
    }

    onTrade((long ? exitPrice - entry : entry - exitPrice) / risk - (entry * costPct) / risk, i);
    cursor += 1;
    while (cursor < signals.length && signals[cursor][0] <= exitIndex) cursor += 1;
  }
}

function runMode(data, mode) {
  const groupKeys = data.map((d) => `${d.timeframe}|${d.asset.market}`);
  const blind = blank();
  const val = blank();
  const folds = FOLDS.map(blank);
  const buckets = { curto: blank(), medio: blank(), longo: blank() };
  const markets = {};
  const raw = blank();
  const count = { attempts: 0, fills: 0 };
  let groups = 0;

  STRATEGIES.forEach((strategy, s) => {
    const perConfig = CONFIGS.map((config) => {
      const byGroup = new Map();
      data.forEach((d, index) => {
        const list = d.signals[s];
        if (!list.length) return;
        let group = byGroup.get(groupKeys[index]);
        if (!group) {
          group = { tf: d.timeframe, market: d.asset.market, segs: Array.from({ length: SEGS }, blank) };
          byGroup.set(groupKeys[index], group);
        }
        simulate(
          d,
          list,
          config,
          mode,
          (r, i) => {
            add(group.segs[Math.min(SEGS - 1, Math.floor((i / d.n) * SEGS))], r);
            add(raw, r);
          },
          count,
        );
      });
      return [...byGroup.values()];
    });

    FOLDS.forEach((fold) => {
      let chosen = null;
      perConfig.forEach((list) => {
        const picked = [];
        let score = 0;
        list.forEach((group) => {
          const is = blank();
          merge(is, group.segs[fold]);
          merge(is, group.segs[fold + 1]);
          merge(is, group.segs[fold + 2]);
          if (is.trades >= MIN_IS && is.netR > 0) {
            picked.push(group);
            score += is.netR;
          }
        });
        if (picked.length && (!chosen || score > chosen.score)) chosen = { picked, score };
      });
      if (!chosen) return;
      chosen.picked.forEach((group) => {
        const check = group.segs[fold + 3];
        if (check.trades < MIN_VAL || check.netR <= 0) return;
        const test = group.segs[fold + 4];
        groups += 1;
        merge(val, check);
        merge(blind, test);
        merge(folds[fold], test);
        merge(buckets[BUCKET[group.tf] ?? "medio"], test);
        merge((markets[group.market] ??= blank()), test);
      });
    });
  });

  return {
    fill: count.attempts ? Number(((count.fills / count.attempts) * 100).toFixed(0)) : 0,
    groups,
    raw: brief(raw),
    val: brief(val),
    blind: brief(blind),
    folds: folds.map((row) => `${row.trades}:${row.trades ? (row.netR / row.trades).toFixed(2) : 0}`).join(" "),
    curto: brief(buckets.curto),
    medio: brief(buckets.medio),
    longo: brief(buckets.longo),
    markets: Object.fromEntries(Object.entries(markets).map(([key, row]) => [key, brief(row)])),
  };
}

export async function runRetestBench({ modes, timeframes, budgetMs = 60000 }) {
  const started = Date.now();
  const { data, pending, failed } = await loadAll(
    timeframes?.length ? timeframes : OPTIMIZER.timeframes,
    budgetMs,
  );
  const loadMs = Date.now() - started;
  const out = {};
  if (!pending) {
    for (const key of modes) {
      if (!MODES[key]) continue;
      const t = Date.now();
      const r = runMode(data, MODES[key]);
      const line = (row) => `${row.trades}t ${row.win}% ${row.netR}R ${row.exp}`;
      out[key] = [
        `fill ${r.fill}% grupos ${r.groups} raw ${r.raw.exp}`,
        `cego ${line(r.blind)}`,
        `janelas ${r.folds}`,
        `curto ${line(r.curto)} | medio ${line(r.medio)} | longo ${line(r.longo)}`,
        Object.entries(r.markets)
          .map(([market, row]) => `${market} ${line(row)}`)
          .join(" | "),
        `${Date.now() - t}ms`,
      ].join(" || ");
    }
  }
  return {
    datasets: data.length,
    pending,
    failed,
    error: globalThis.__retestError ?? null,
    candles: data.reduce((sum, d) => sum + d.n, 0),
    signals: data.reduce((sum, d) => sum + d.signals.reduce((acc, list) => acc + list.length, 0), 0),
    load_ms: loadMs,
    wall_ms: Date.now() - started,
    modes: out,
  };
}