import { MARKETS } from "@/lib/markets";
import { buildSignal } from "@/lib/signals";

const TTL = 90_000;
const TICK_TTL = 30_000;
const cache = new Map();

// As fontes de preços bloqueiam rajadas: com o catálogo alargado, os pedidos
// fazem-se em pequenos grupos em vez de dezenas ao mesmo tempo.
export async function mapLimit(items, limit, fn) {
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

function withCache(key, fn, ttl = TTL) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.value;
  const value = fn();
  cache.set(key, { at: Date.now(), value });
  value.catch(() => cache.delete(key));
  return value;
}

const TF_CONFIG = {
  "1m": { interval: "1m", range: "1d", binance: "1m", bucket: 60_000 },
  "3m": { interval: "1m", range: "1d", binance: "3m", aggregate: 3, bucket: 180_000 },
  "5m": { interval: "5m", range: "5d", binance: "5m", bucket: 300_000 },
  "15m": { interval: "15m", range: "5d", binance: "15m", bucket: 900_000 },
  "30m": { interval: "30m", range: "1mo", binance: "30m", bucket: 1_800_000 },
  "1h": { interval: "60m", range: "1mo", binance: "1h", bucket: 3_600_000 },
  "2h": { interval: "60m", range: "3mo", binance: "2h", aggregate: 2, bucket: 7_200_000 },
  "4h": { interval: "60m", range: "3mo", binance: "4h", aggregate: 4, bucket: 14_400_000 },
  "6h": { interval: "60m", range: "6mo", binance: "6h", aggregate: 6, bucket: 21_600_000 },
  "1d": { interval: "1d", range: "1y", binance: "1d", bucket: 86_400_000 },
  "1w": { interval: "1wk", range: "5y", binance: "1w", bucket: 604_800_000 },
};

const HTF_MAP = {
  "1m": ["5m", "1h"],
  "3m": ["15m", "1h"],
  "5m": ["15m", "1h"],
  "15m": ["1h", "4h"],
  "30m": ["4h", "1d"],
  "1h": ["4h", "1d"],
  "2h": ["4h", "1d"],
  "4h": ["1d", "1d"],
  "6h": ["1d", "1d"],
  "1d": ["1d", "1d"],
  "1w": ["1w", "1w"],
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
  const volatility =
    {
      "1m": 0.0004,
      "3m": 0.0007,
      "5m": 0.0009,
      "15m": 0.0016,
      "30m": 0.0026,
      "1h": 0.0035,
      "2h": 0.005,
      "4h": 0.007,
      "6h": 0.009,
      "1d": 0.013,
      "1w": 0.028,
    }[timeframe] ?? 0.0035;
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
      // 2h e 4h (e 1h) partilham o mesmo pedido de 60m: uma só ida à fonte.
      const raw = await withCache(`yc:${asset.symbol}:${cfg.interval}:${cfg.range}`, () =>
        yahooCandles(asset, cfg.interval, cfg.range),
      );
      return { candles: cfg.aggregate ? aggregate(raw, cfg.aggregate) : raw, live: true };
    } catch {
      return { candles: simulateCandles(asset, timeframe), live: false };
    }
  });
}

async function binanceTickers() {
  const symbols = MARKETS.filter((asset) => asset.binance).map((asset) => asset.binance);
  if (!symbols.length) return new Map();
  const url = `https://api.binance.com/api/v3/ticker/24hr?symbols=${encodeURIComponent(JSON.stringify(symbols))}`;
  const rows = await safeFetch(url);
  const map = new Map();
  for (const row of rows ?? []) {
    const price = Number(row.lastPrice);
    const change = Number(row.priceChangePercent);
    if (Number.isFinite(price) && price > 0) map.set(row.symbol, { price, change });
  }
  return map;
}

async function yahooTick(asset) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(asset.yahoo)}?interval=1m&range=1d&includePrePost=false`;
  const json = await safeFetch(url);
  const result = json?.chart?.result?.[0];
  const meta = result?.meta;
  if (!meta) throw new Error("yahoo tick empty");
  const closes = (result.indicators?.quote?.[0]?.close ?? []).filter(
    (value) => typeof value === "number" && Number.isFinite(value),
  );
  const price = Number(meta.regularMarketPrice ?? closes[closes.length - 1]);
  const prev = Number(meta.chartPreviousClose ?? meta.previousClose ?? closes[0]);
  if (!Number.isFinite(price) || price <= 0) throw new Error("yahoo tick thin");
  return {
    price,
    change: Number.isFinite(prev) && prev > 0 ? ((price - prev) / prev) * 100 : 0,
    spark: closes.slice(-40),
  };
}

// Cotações ao vivo: tick a cada ~15 s (Binance em bloco para cripto, Yahoo 1m para o resto).
// Se uma fonte falhar nesse instante, usa o último fecho diário e marca-se como não-live.
export function loadQuotes() {
  return withCache(
    "quotes:live",
    async () => {
      const [binanceMap, yahooList] = await Promise.all([
        binanceTickers().catch(() => new Map()),
        mapLimit(MARKETS.filter((asset) => !asset.binance), 6, async (asset) => [
          asset.symbol,
          await yahooTick(asset).catch(() => null),
        ]),
      ]);
      const yahooMap = new Map(yahooList);

      const quotes = await mapLimit(MARKETS, 6, async (asset) => {
        const { candles, live: candlesLive } = await loadCandles(asset, "1d");
        const last = candles[candles.length - 1];
        const prev = candles[candles.length - 2] ?? last;
        const dayChange = prev.c ? ((last.c - prev.c) / prev.c) * 100 : 0;
        const tick = asset.binance ? binanceMap.get(asset.binance) : yahooMap.get(asset.symbol);
        const price = tick?.price ?? last.c;
        const change = tick ? tick.change : dayChange;
        return {
          symbol: asset.symbol,
          name: asset.name,
          market: asset.market,
          digits: asset.digits,
          price,
          change: Number(change.toFixed(2)),
          spark: tick?.spark?.length > 4 ? tick.spark : candles.slice(-30).map((c) => Number(c.c.toFixed(6))),
          live: Boolean(tick) || candlesLive,
        };
      });

      return {
        quotes,
        live: quotes.every((quote) => quote.live),
        partial: quotes.some((quote) => !quote.live),
        updated_at: Date.now(),
      };
    },
    TICK_TTL,
  );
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