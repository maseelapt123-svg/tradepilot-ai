import { createFileRoute } from "@tanstack/react-router";
import { MARKETS } from "@/lib/markets";
import { STRATEGIES } from "@/lib/strategies";
import { buildContext, confluenceFor, signalFor } from "@/lib/optimizer-rules.server";
import { MIN_STOP_PCT } from "@/lib/plan-scan.server";

// Bench temporário: histórico mais longo, três partes (escolha, validação, teste cego)
// e filtros de entrada comparados lado a lado.
const DEEP = {
  "1m": { interval: "1m", range: "7d", hours: 0 },
  "3m": { interval: "1m", range: "7d", aggregate: 3, hours: 0 },
  "5m": { interval: "5m", range: "60d", hours: 0 },
  "15m": { interval: "15m", range: "60d", hours: 0 },
  "30m": { interval: "30m", range: "60d", hours: 0 },
  "1h": { interval: "60m", range: "2y", hours: 1 },
  "2h": { interval: "60m", range: "2y", aggregate: 2, hours: 2 },
  "4h": { interval: "60m", range: "2y", aggregate: 4, hours: 4 },
  "6h": { interval: "60m", range: "2y", aggregate: 6, hours: 6 },
  "1d": { interval: "1d", range: "10y", hours: -1 },
  "1w": { interval: "1wk", range: "max", hours: -1 },
};
const SPREAD_PCT = { forex: 0.00012, metais: 0.0002, indices: 0.00015, cripto: 0.0004, acoes: 0.0004 };
const yahooCache = (globalThis.__deepYahoo ??= new Map());
const dataCache = (globalThis.__deepCache ??= new Map());
const errors = [];

async function getJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json" } });
    if (!res.ok) throw new Error(`http ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function aggregate(candles, factor) {
  const out = [];
  for (let i = 0; i + factor <= candles.length; i += factor) {
    const chunk = candles.slice(i, i + factor);
    out.push({
      t: chunk[0].t,
      o: chunk[0].o,
      h: Math.max(...chunk.map((c) => c.h)),
      l: Math.min(...chunk.map((c) => c.l)),
      c: chunk[chunk.length - 1].c,
      v: chunk.reduce((sum, c) => sum + (c.v || 0), 0),
    });
  }
  return out;
}

function yahoo(asset, interval, range) {
  const key = `${asset.yahoo}|${interval}|${range}`;
  if (!yahooCache.has(key)) {
    const pending = getJson(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(asset.yahoo)}?interval=${interval}&range=${range}&includePrePost=false`,
    ).then((json) => {
      const result = json?.chart?.result?.[0];
      const q = result?.indicators?.quote?.[0] ?? {};
      const out = [];
      (result?.timestamp ?? []).forEach((stamp, i) => {
        const o = q.open?.[i];
        const h = q.high?.[i];
        const l = q.low?.[i];
        const c = q.close?.[i];
        if ([o, h, l, c].some((v) => v == null || Number.isNaN(v))) return;
        out.push({ t: stamp * 1000, o, h, l, c, v: q.volume?.[i] || 0 });
      });
      return out;
    });
    pending.catch(() => yahooCache.delete(key));
    yahooCache.set(key, pending);
  }
  return yahooCache.get(key);
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (cursor < items.length) {
        const index = cursor;
        cursor += 1;
        out[index] = await fn(items[index]).catch((error) => {
          errors.push(`${items[index].asset.symbol} ${String(error?.message ?? error).slice(0, 30)}`);
          return null;
        });
      }
    }),
  );
  return out;
}

// Filtros de entrada: cada um diz se a vela do sinal serve.
const FILTERS = {
  trend: (c, i, L) => (L ? c.closes[i] > c.e200[i] && c.e50[i] > c.e200[i] : c.closes[i] < c.e200[i] && c.e50[i] < c.e200[i]),
  slope: (c, i, L) => (L ? c.e200[i] > c.e200[i - 20] : c.e200[i] < c.e200[i - 20]),
  st: (c, i, L) => (L ? c.supertrend[i] > 0 : c.supertrend[i] < 0),
  adx: (c, i) => c.adx[i] > 20,
  adx25: (c, i) => c.adx[i] > 25,
  noext: (c, i, L) => {
    const run = c.closes[i - 1] - c.closes[i - 4];
    const atr = c.atrValues[i] || 0;
    return !((L ? run > 0 : run < 0) && Math.abs(run) > atr * 1.5);
  },
  near: (c, i) => Math.abs(c.closes[i] - c.e20[i]) <= (c.atrValues[i] || 0) * 1.5,
  vol: (c, i) => (c.sma20Volume[i] > 0 ? (c.vols[i] || 0) >= c.sma20Volume[i] : c.highs[i] - c.lows[i] >= (c.atrValues[i] || 0)),
  atrhi: (c, i) => c.atrValues[i] >= c.atrValues[i - 20],
  atrlo: (c, i) => c.atrValues[i] < c.atrValues[i - 20],
  sess: (c, i) => c.entryHours[i] < 0 || (c.entryHours[i] >= 7 && c.entryHours[i] < 21),
  rsi: (c, i, L) => (L ? c.rsi[i] < 68 && c.rsi[i] > 45 : c.rsi[i] > 32 && c.rsi[i] < 55),
  mom: (c, i, L) => (L ? c.closes[i] > c.closes[i - 5] : c.closes[i] < c.closes[i - 5]),
  body: (c, i, L) => (L ? c.closes[i] > c.opens[i] : c.closes[i] < c.opens[i]),
  vwap: (c, i, L) => (L ? c.closes[i] > c.vwap[i] : c.closes[i] < c.vwap[i]),
  long: (c, i, L) => L,
  short: (c, i, L) => !L,
};
const FILTER_NAMES = Object.keys(FILTERS);

function maskOf(name) {
  if (name === "none") return 0;
  return name.split("+").reduce((mask, part) => mask | (1 << FILTER_NAMES.indexOf(part)), 0);
}

async function loadSet(tf, markets, cap) {
  const key = `${tf}|${markets.join(",")}|${cap}`;
  if (dataCache.has(key)) return dataCache.get(key);
  const cfg = DEEP[tf];
  const tasks = MARKETS.filter((a) => markets.includes(a.market)).map((asset) => ({ asset }));
  const loaded = await mapLimit(tasks, 6, async ({ asset }) => {
    const raw = await yahoo(asset, cfg.interval, cfg.range);
    const candles = (cfg.aggregate ? aggregate(raw, cfg.aggregate) : raw).slice(-cap);
    if (!candles || candles.length < 200) throw new Error(`thin ${candles?.length}`);
    const n = candles.length;
    const ctx = buildContext(candles);
    ctx.entryHours = candles.map((c) => (cfg.hours < 0 ? -1 : (new Date(c.t).getUTCHours() + cfg.hours) % 24));
    // Sinais de todas as estratégias, com as confirmações, os filtros e o ATR da vela.
    const signals = new Map();
    const memo = new Map();
    for (const strategy of STRATEGIES) {
      const out = [];
      for (let i = 30; i < n; i += 1) {
        const dir = signalFor(strategy.n, ctx, i);
        if (!dir) continue;
        let votes = memo.get(i);
        if (!votes) {
          votes = confluenceFor(ctx, i);
          memo.set(i, votes);
        }
        const long = dir === "long";
        const count = long ? votes.bull : votes.bear;
        if (count < 10) continue;
        let mask = 0;
        FILTER_NAMES.forEach((name, bit) => {
          if (FILTERS[name](ctx, i, long)) mask |= 1 << bit;
        });
        out.push([i, long, count, mask, ctx.atrValues[i] > 0 ? ctx.atrValues[i] : candles[i].c * 0.005]);
      }
      signals.set(strategy.n, out);
    }
    return {
      symbol: asset.symbol,
      market: asset.market,
      tf,
      n,
      hi: Float64Array.from(candles, (c) => c.h),
      lo: Float64Array.from(candles, (c) => c.l),
      cl: Float64Array.from(candles, (c) => c.c),
      span: (candles[n - 1].t - candles[0].t) / 86_400_000,
      signals,
    };
  });
  const datasets = loaded.filter(Boolean);
  dataCache.set(key, datasets);
  return datasets;
}

// Devolve os trades da série inteira como [índice, R, índice, R, ...].
function simulate(ds, signals, cfg, pull, hold) {
  const { hi, lo, cl, n } = ds;
  const floorPct = MIN_STOP_PCT[ds.market] ?? 0.0015;
  const costPct = SPREAD_PCT[ds.market] ?? 0.0002;
  const out = [];
  let cursor = 0;
  while (cursor < signals.length) {
    const [i, long, , , atr] = signals[cursor];
    let entry = cl[i];
    let at = i;
    if (pull > 0) {
      const limit = long ? entry - atr * pull : entry + atr * pull;
      at = -1;
      for (let k = i + 1; k <= i + 3 && k < n; k += 1) {
        if (long ? lo[k] <= limit : hi[k] >= limit) {
          at = k;
          break;
        }
      }
      if (at < 0) {
        cursor += 1;
        continue;
      }
      entry = limit;
    }
    const risk = Math.max(atr * cfg.stopAtr, entry * floorPct);
    const stop = long ? entry - risk : entry + risk;
    const target = long ? entry + risk * cfg.rr : entry - risk * cfg.rr;
    let exit = null;
    let exitIndex = Math.min(n - 1, at + hold);
    for (let k = pull > 0 ? at : at + 1; k < n && k <= at + hold; k += 1) {
      if (long ? lo[k] <= stop : hi[k] >= stop) {
        exit = stop;
        exitIndex = k;
        break;
      }
      if (k > at && (long ? hi[k] >= target : lo[k] <= target)) {
        exit = target;
        exitIndex = k;
        break;
      }
    }
    if (exit == null) exit = cl[exitIndex];
    const r = (long ? exit - entry : entry - exit) / risk - (entry * costPct) / risk;
    out.push(i, Math.max(Math.min(r, 20), -1.5));
    cursor += 1;
    while (cursor < signals.length && signals[cursor][0] <= exitIndex) cursor += 1;
  }
  return out;
}

const list = (value, fallback) => (value ? String(value).split(",") : fallback);
const newTotal = () => ({ t: 0, w: 0, r: 0, sel: 0, groups: 0, mk: {}, tf: {}, pick: {}, st: {} });

function addGroup(total, key, g, label, n) {
  total.groups += 1;
  total.t += g[6];
  total.w += g[7];
  total.r += g[8];
  const [tf, market] = key.split("|");
  for (const [bucket, name] of [[total.mk, market], [total.tf, tf], [total.st, n]]) {
    const item = bucket[name] ?? [0, 0, 0];
    item[0] += g[6];
    item[1] += g[7];
    item[2] += g[8];
    bucket[name] = item;
  }
  if (label) total.pick[label] = (total.pick[label] ?? 0) + 1;
}

const fmt = (bucket) =>
  Object.entries(bucket)
    .map(([name, v]) => `${name.slice(0, 2)}${v[0] ? Math.round((v[1] / v[0]) * 100) : 0}/${v[2].toFixed(0)}`)
    .join(" ");
const line = (label, total, multiTf) =>
  `${label} | ${total.sel}e ${total.groups}g | ${total.t}t ${total.t ? ((total.w / total.t) * 100).toFixed(1) : 0}% ${total.t ? (total.r / total.t).toFixed(3) : 0}R ${total.r.toFixed(0)} | ${fmt(total.mk)}${multiTf ? ` | ${fmt(total.tf)}` : ""}`;

export const Route = createFileRoute("/api/deep-bench")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const started = Date.now();
        errors.length = 0;
        const q = new URL(request.url).searchParams;
        const tfs = list(q.get("tfs"), ["1h"]);
        const markets = list(q.get("markets"), ["forex", "metais", "indices", "cripto", "acoes"]);
        const filters = list(q.get("filters"), ["none"]);
        const pulls = list(q.get("pulls"), ["0"]).map(Number);
        const votesList = list(q.get("votes"), ["12"]).map(Number);
        const stops = list(q.get("stops"), ["1", "2", "3"]).map(Number);
        const rrs = list(q.get("rrs"), ["0.75", "1", "1.5"]).map(Number);
        const minWin = Number(q.get("win") ?? 60) / 100;
        const minExp = Number(q.get("exp") ?? 0);
        const cap = Number(q.get("cap") ?? 3000);
        const hold = Number(q.get("hold") ?? 400);
        const minTrain = Number(q.get("mt") ?? 24);
        const minVal = Number(q.get("mv") ?? 10);
        const only = q.get("n") ? new Set(list(q.get("n")).map(Number)) : null;
        const skip = new Set(list(q.get("skip"), []).map(Number));
        const show = q.get("show");
        const W = Number(q.get("w") ?? 600);
        const S = Number(q.get("s") ?? 150);
        const share = Number(q.get("share") ?? 0.7);
        const level = q.get("level") ?? "tfm";
        const rawIndex = Number(q.get("raw") ?? 4);

        const sets = [];
        for (const tf of tfs) sets.push(...(await loadSet(tf, markets, cap)));
        const datasets = sets;
        const loadMs = Date.now() - started;

        const configs = stops.flatMap((stopAtr) => rrs.map((rr) => ({ stopAtr, rr })));
        const variants = filters.flatMap((filter) =>
          pulls.flatMap((pull) => votesList.map((votes) => ({ pull, votes, mask: maskOf(filter), label: `${filter}${pull ? ` p${pull}` : ""}${votesList.length > 1 ? ` v${votes}` : ""}` }))),
        );
        const strategies = STRATEGIES.filter((s) => (!only || only.has(s.n)) && !skip.has(s.n));
        const okTrain = (g) => g[0] >= minTrain && g[1] / g[0] >= minWin && g[2] / g[0] > minExp;
        const okVal = (g) => share >= 1 || (g[3] >= minVal && g[4] / g[3] >= minWin && g[5] / g[3] > minExp);
        const multiTf = tfs.length > 1;
        const folds = Math.max(Math.floor((cap - W) / S), 1);
        const keyOf = (ds) => (level === "pair" ? `${ds.tf}|${ds.market}|${ds.symbol}` : `${ds.tf}|${ds.market}`);
        const rows = [];

        variants.forEach((variant) => {
          const total = newTotal();
          const raw = newTotal();
          const perFold = new Float64Array(folds);
          const active = new Set();
          for (const strategy of strategies) {
            const signals = datasets.map((ds) =>
              ds.signals.get(strategy.n).filter((s) => s[2] >= variant.votes && (s[3] & variant.mask) === variant.mask),
            );
            // Trades da série inteira, por configuração e por série.
            const book = configs.map((cfg) =>
              datasets.map((ds, di) => (signals[di].length ? simulate(ds, signals[di], cfg, variant.pull, hold) : null)),
            );
            for (let f = 0; f < folds; f += 1) {
              let best = null;
              configs.forEach((cfg, ci) => {
                const groups = new Map();
                datasets.forEach((ds, di) => {
                  const trades = book[ci][di];
                  if (!trades) return;
                  const start = ds.n - (folds - f) * S - W;
                  const split = start + Math.floor(W * share);
                  const end = start + W;
                  const blindEnd = end + S;
                  const key = keyOf(ds);
                  let row = groups.get(key);
                  for (let j = 0; j < trades.length; j += 2) {
                    const index = trades[j];
                    if (index < start) continue;
                    if (index >= blindEnd) break;
                    if (!row) {
                      row = new Float64Array(9);
                      groups.set(key, row);
                    }
                    const seg = index < split ? 0 : index < end ? 3 : 6;
                    row[seg] += 1;
                    if (trades[j + 1] > 0) row[seg + 1] += 1;
                    row[seg + 2] += trades[j + 1];
                  }
                });
                if (ci === rawIndex) groups.forEach((g, key) => addGroup(raw, key, g, null, strategy.n));
                const ok = [...groups].filter(([, g]) => okTrain(g) && okVal(g));
                const score = ok.reduce((sum, [, g]) => sum + g[2] + g[5], 0);
                if (ok.length && (!best || score > best.score)) best = { ok, score };
              });
              if (!best) continue;
              active.add(strategy.n);
              best.ok.forEach(([key, g]) => {
                addGroup(total, key, g, null, strategy.n);
                perFold[f] += g[8];
              });
            }
          }
          total.sel = active.size;
          let text = line(variant.label, total, multiTf);
          text += ` | folds ${[...perFold].map((v) => v.toFixed(0)).join(",")}`;
          if (show === "st") text += ` | ${fmt(total.st)}`;
          if (show === "raw" || show === "rawst") text += ` | RAW ${raw.t}t ${((raw.w / (raw.t || 1)) * 100).toFixed(1)}% ${(raw.r / (raw.t || 1)).toFixed(3)}R ${fmt(raw.mk)}`;
          if (show === "rawst") {
            const ranked = Object.entries(raw.st).sort((x, y) => y[1][2] / (y[1][0] || 1) - x[1][2] / (x[1][0] || 1));
            const cell = ([n, v]) => `${n}:${v[0]}t/${Math.round((v[1] / (v[0] || 1)) * 100)}%/${((v[2] / (v[0] || 1)) * 100).toFixed(0)}`;
            text += ` | TOP ${ranked.slice(0, 14).map(cell).join(" ")} | BOT ${ranked.slice(-6).map(cell).join(" ")}`;
          }
          rows.push({ text, r: total.r });
        });
        rows.sort((x, y) => y.r - x.r);

        return Response.json({
          ms: Date.now() - started,
          loadMs,
          datasets: datasets.length,
          candles: datasets.reduce((sum, ds) => sum + ds.n, 0),
          days: Math.round(datasets.reduce((sum, ds) => sum + ds.span, 0) / (datasets.length || 1)),
          errors: errors.slice(0, 12).join(", "),
          rows: rows.map((row) => row.text),
        });
      },
    },
  },
});