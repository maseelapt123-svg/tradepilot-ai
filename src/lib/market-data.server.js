import { MARKETS } from "@/lib/markets";
import { buildSignal } from "@/lib/signals";

const TTL = 90_000;
const cache = new Map();

function withCache(key, fn) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.value;
  const value = fn();
  cache.set(key, { at: Date.now(), value });
  value.catch(() => cache.delete(key));
  return value;
}

const TF_CONFIG = {
  "15m": { interval: "15m", range: "5d", binance: "15m", bucket: 900_000 },
  "1h": { interval: "60m", range: "1mo", binance: "1h", bucket: 3_600_000 },
  "4h": { interval: "60m", range: "3mo", binance: "4h", aggregate: 4, bucket: 14_400_000 },
  "1d": { interval: "1d", range: "1y", binance: "1d", bucket: 86_400_000 },
};

const HTF_MAP = {
  "15m": ["1h", "4h"],
  "1h": ["4h", "1d"],
  "4h": ["1d", "1d"],
  "1d": ["1d", "1d"],
};

function aggregate(candles, factor) {
  const out = [];
  for (let i = 0; i < candles.length; i += factor) {
    const chunk = candles.slice(i, i + factor);
    if (!chunk.length) break;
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

async function safeFetch(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15",
        Accept: "application/json",
      },
    });
    if (!res.ok) throw new Error(`http ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function yahooCandles(asset, interval, range) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(asset.yahoo)}?interval=${interval}&range=${range}&includePrePost=false`;
  const json = await safeFetch(url);
  const result = json?.chart?.result?.[0];
  if (!result) throw new Error("yahoo empty");
  const quote = result.indicators?.quote?.[0] ?? {};
  const stamps = result.timestamp ?? [];
  const candles = [];
  for (let i = 0; i < stamps.length; i += 1) {
    const o = quote.open?.[i];
    const h = quote.high?.[i];
    const l = quote.low?.[i];
    const c = quote.close?.[i];
    if ([o, h, l, c].some((v) => v == null || Number.isNaN(v))) continue;
    candles.push({ t: stamps[i] * 1000, o, h, l, c, v: quote.volume?.[i] || 0 });
  }
  if (candles.length < 30) throw new Error("yahoo thin");
  return candles;
}

async function binanceCandles(asset, interval) {
  const url = `https://api.binance.com/api/v3/klines?symbol=${asset.binance}&interval=${interval}&limit=240`;
  const rows = await safeFetch(url);
  if (!Array.isArray(rows) || rows.length < 30) throw new Error("binance thin");
  return rows.map((row) => ({
    t: row[0],
    o: Number(row[1]),
    h: Number(row[2]),
    l: Number(row[3]),
    c: Number(row[4]),
    v: Number(row[5]),
  }));
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function simulateCandles(asset, timeframe, count = 220) {
  const cfg = TF_CONFIG[timeframe] ?? TF_CONFIG["1h"];
  const seed = (asset.symbol + timeframe).split("").reduce((acc, ch) => acc + ch.charCodeAt(0) * 31, 7);
  const random = mulberry32(seed + Math.floor(Date.now() / 3_600_000));
  const volatility = { "15m": 0.0016, "1h": 0.0035, "4h": 0.007, "1d": 0.013 }[timeframe] ?? 0.0035;
  const target = asset.sample?.price ?? 100;
  const drift = (random() - 0.45) * volatility * 0.4;
  const now = Date.now();
  const candles = [];
  let price = target * (1 - drift * 6);

  for (let i = count - 1; i >= 0; i -= 1) {
    const open = price;
    const move = (random() - 0.5) * volatility * 2 + drift;
    const close = open * (1 + move);
    const wick = Math.abs(move) + volatility * (0.4 + random());
    candles.push({
      t: now - i * cfg.bucket,
      o: open,
      h: Math.max(open, close) * (1 + wick * 0.35),
      l: Math.min(open, close) * (1 - wick * 0.35),
      c: close,
      v: 800 + random() * 4000,
    });
    price = close;
  }

  const scale = target / candles[candles.length - 1].c;
  return candles.map((c) => ({
    ...c,
    o: c.o * scale,
    h: c.h * scale,
    l: c.l * scale,
    c: c.c * scale,
  }));
}

export function loadCandles(asset, timeframe = "1h") {
  return withCache(`c:${asset.symbol}:${timeframe}`, async () => {
    const cfg = TF_CONFIG[timeframe] ?? TF_CONFIG["1h"];
    if (asset.binance) {
      try {
        return { candles: await binanceCandles(asset, cfg.binance), live: true };
      } catch {
        /* cai para a fonte seguinte */
      }
    }
    try {
      const raw = await yahooCandles(asset, cfg.interval, cfg.range);
      return { candles: cfg.aggregate ? aggregate(raw, cfg.aggregate) : raw, live: true };
    } catch {
      return { candles: simulateCandles(asset, timeframe), live: false };
    }
  });
}

export async function loadQuotes() {
  const quotes = await Promise.all(
    MARKETS.map(async (asset) => {
      const { candles, live } = await loadCandles(asset, "1d");
      const last = candles[candles.length - 1];
      const prev = candles[candles.length - 2] ?? last;
      const change = prev.c ? ((last.c - prev.c) / prev.c) * 100 : 0;
      return {
        symbol: asset.symbol,
        name: asset.name,
        market: asset.market,
        digits: asset.digits,
        price: last.c,
        change: Number(change.toFixed(2)),
        spark: candles.slice(-30).map((c) => Number(c.c.toFixed(6))),
        live,
      };
    }),
  );

  return {
    quotes,
    live: quotes.every((q) => q.live),
    partial: quotes.some((q) => !q.live),
  };
}

export async function loadQuoteMap() {
  const { quotes } = await loadQuotes();
  return new Map(quotes.map((q) => [q.symbol, q]));
}

export async function loadSignalBundle(asset, timeframe = "1h") {
  const [htfTf, dailyTf] = HTF_MAP[timeframe] ?? HTF_MAP["1h"];
  const [entry, htf, daily] = await Promise.all([
    loadCandles(asset, timeframe),
    loadCandles(asset, htfTf),
    loadCandles(asset, dailyTf),
  ]);

  const signal = buildSignal(asset, {
    entry: entry.candles,
    htf: htf.candles,
    daily: daily.candles,
  });

  return {
    asset: { symbol: asset.symbol, name: asset.name, market: asset.market, digits: asset.digits },
    timeframe,
    candles: entry.candles.slice(-110),
    signal,
    live: entry.live && htf.live && daily.live,
  };
}