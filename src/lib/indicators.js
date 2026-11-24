export const TIMEFRAMES = ["5m", "15m", "30m", "1h", "4h", "1d", "1w"];

export const TIMEFRAME_LABELS = {
  "5m": "5M",
  "15m": "15M",
  "30m": "30M",
  "1h": "1H",
  "4h": "4H",
  "1d": "1D",
  "1w": "1S",
};

export function lastCandle(candles) {
  return candles[candles.length - 1];
}

export function closeList(candles) {
  return candles.map((c) => c.c);
}

export function ema(values, period) {
  if (!values.length) return [];
  const k = 2 / (period + 1);
  const out = [values[0]];
  let prev = values[0];
  for (let i = 1; i < values.length; i += 1) {
    prev = values[i] * k + prev * (1 - k);
    out.push(prev);
  }
  return out;
}

export function emaLast(values, period) {
  const series = ema(values, period);
  return series[series.length - 1];
}

export function sma(values, period) {
  const slice = values.slice(-period);
  return slice.reduce((sum, v) => sum + v, 0) / (slice.length || 1);
}

export function rsi(values, period = 14) {
  if (values.length < period + 1) return 50;
  let gains = 0;
  let losses = 0;
  for (let i = values.length - period; i < values.length; i += 1) {
    const diff = values[i] - values[i - 1];
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }
  const avgGain = gains / period;
  const avgLoss = losses / period;
  if (!avgLoss) return 100;
  return 100 - 100 / (1 + avgGain / avgLoss);
}

export function atr(candles, period = 14) {
  if (candles.length < 2) return 0;
  const ranges = [];
  for (let i = 1; i < candles.length; i += 1) {
    const c = candles[i];
    const p = candles[i - 1];
    ranges.push(Math.max(c.h - c.l, Math.abs(c.h - p.c), Math.abs(c.l - p.c)));
  }
  const slice = ranges.slice(-period);
  return slice.reduce((sum, v) => sum + v, 0) / (slice.length || 1);
}

export function vwap(candles) {
  let priceVolume = 0;
  let volume = 0;
  candles.forEach((c) => {
    const typical = (c.h + c.l + c.c) / 3;
    const v = c.v || 1;
    priceVolume += typical * v;
    volume += v;
  });
  return volume ? priceVolume / volume : lastCandle(candles).c;
}

function clusterLevels(prices) {
  const groups = [];
  [...prices]
    .sort((a, b) => a - b)
    .forEach((price) => {
      const group = groups[groups.length - 1];
      if (group && Math.abs(price - group.price) / group.price < 0.0035) {
        group.price = (group.price * group.touches + price) / (group.touches + 1);
        group.touches += 1;
      } else {
        groups.push({ price, touches: 1 });
      }
    });
  return groups;
}

export function swingLevels(candles, maxEach = 2) {
  const highs = [];
  const lows = [];
  for (let i = 2; i < candles.length - 2; i += 1) {
    const c = candles[i];
    if (c.h > candles[i - 1].h && c.h > candles[i - 2].h && c.h > candles[i + 1].h && c.h > candles[i + 2].h) highs.push(c.h);
    if (c.l < candles[i - 1].l && c.l < candles[i - 2].l && c.l < candles[i + 1].l && c.l < candles[i + 2].l) lows.push(c.l);
  }
  const price = lastCandle(candles).c;
  const groups = clusterLevels([...highs, ...lows]);
  const resistances = groups
    .filter((g) => g.price > price * 1.0005)
    .sort((a, b) => a.price - b.price)
    .slice(0, maxEach)
    .map((g) => ({ price: g.price, touches: g.touches }));
  const supports = groups
    .filter((g) => g.price < price * 0.9995)
    .sort((a, b) => b.price - a.price)
    .slice(0, maxEach)
    .map((g) => ({ price: g.price, touches: g.touches }));
  return { supports, resistances };
}

export function trendOf(candles) {
  const closes = closeList(candles);
  if (closes.length < 55) return "range";
  const e20 = emaLast(closes, 20);
  const e50 = emaLast(closes, 50);
  const price = closes[closes.length - 1];
  if (e20 > e50 && price > e20) return "up";
  if (e20 < e50 && price < e20) return "down";
  return "range";
}

export function detectPatterns(candles) {
  if (candles.length < 3) return [];
  return patternsAt(candles, candles.length - 1);
}

/** Padrões de vela na vela `index` — as mesmas etiquetas que os robôs recebem. */
export function patternsAt(candles, index) {
  if (index < 2 || index >= candles.length) return [];
  const out = [];
  const a = candles[index - 2];
  const b = candles[index - 1];
  const c = candles[index];
  const body = (k) => Math.abs(k.c - k.o);
  const range = (k) => Math.max(k.h - k.l, 1e-9);

  if (b.c < b.o && c.c > c.o && c.c > b.o && c.o < b.c) out.push({ key: "bull_engulf", label: "Engolfo de alta", dir: "bull" });
  if (b.c > b.o && c.c < c.o && c.c < b.o && c.o > b.c) out.push({ key: "bear_engulf", label: "Engolfo de baixa", dir: "bear" });

  const lowerWick = Math.min(c.o, c.c) - c.l;
  const upperWick = c.h - Math.max(c.o, c.c);
  if (lowerWick > body(c) * 2 && lowerWick > range(c) * 0.45) out.push({ key: "hammer", label: "Martelo", dir: "bull" });
  if (upperWick > body(c) * 2 && upperWick > range(c) * 0.45) out.push({ key: "shooting", label: "Estrela cadente", dir: "bear" });
  if (body(c) < range(c) * 0.12) out.push({ key: "doji", label: "Doji", dir: "neutral" });
  if (c.h < b.h && c.l > b.l) out.push({ key: "inside", label: "Inside bar", dir: "neutral" });
  if (c.l > a.h) out.push({ key: "fvg_bull", label: "FVG de alta", dir: "bull" });
  if (c.h < a.l) out.push({ key: "fvg_bear", label: "FVG de baixa", dir: "bear" });
  return out;
}

export function orderBlocks(candles, lookback = 60) {
  const start = Math.max(1, candles.length - lookback);
  const blocks = [];
  for (let i = start; i < candles.length - 1; i += 1) {
    const c = candles[i];
    const next = candles[i + 1];
    const cBody = Math.abs(c.c - c.o);
    const nBody = Math.abs(next.c - next.o);
    if (c.c < c.o && next.c > next.o && next.c > c.h && nBody > cBody * 0.6) {
      blocks.push({ type: "bull", low: c.l, high: c.h, time: c.t });
    }
    if (c.c > c.o && next.c < next.o && next.c < c.l && nBody > cBody * 0.6) {
      blocks.push({ type: "bear", low: c.l, high: c.h, time: c.t });
    }
  }
  return blocks.slice(-3).reverse();
}

export function liquidityZones(candles, lookback = 90) {
  const slice = candles.slice(-lookback);
  const tolerance = 0.0009;
  const highs = [];
  const lows = [];
  slice.forEach((c) => {
    const hi = highs.find((h) => Math.abs(h.price - c.h) / c.h < tolerance);
    if (hi) hi.touches += 1;
    else highs.push({ price: c.h, touches: 1 });
    const lo = lows.find((l) => Math.abs(l.price - c.l) / c.l < tolerance);
    if (lo) lo.touches += 1;
    else lows.push({ price: c.l, touches: 1 });
  });
  const price = lastCandle(candles).c;
  return {
    above: highs
      .filter((h) => h.touches > 1 && h.price > price)
      .sort((a, b) => a.price - b.price)
      .slice(0, 2),
    below: lows
      .filter((l) => l.touches > 1 && l.price < price)
      .sort((a, b) => b.price - a.price)
      .slice(0, 2),
  };
}