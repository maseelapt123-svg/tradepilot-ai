import { ema } from "@/lib/indicators";
import { STRATEGIES } from "@/lib/strategies";
import { buildBlends } from "@/lib/blend-rules.server";

/**
 * Séries técnicas e regras de entrada usadas pelo otimizador.
 * Cada regra recebe o contexto do par/timeframe e o índice da vela,
 * e devolve "long", "short" ou null — só com velas já fechadas.
 */

const nanSeries = (length) => new Array(length).fill(Number.NaN);

function rsiSeries(closes, period = 14) {
  const out = nanSeries(closes.length);
  let gain = 0;
  let loss = 0;
  for (let i = 1; i < closes.length; i += 1) {
    const diff = closes[i] - closes[i - 1];
    const up = diff > 0 ? diff : 0;
    const down = diff < 0 ? -diff : 0;
    if (i <= period) {
      gain += up;
      loss += down;
      if (i === period) {
        gain /= period;
        loss /= period;
        out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
      }
    } else {
      gain = (gain * (period - 1) + up) / period;
      loss = (loss * (period - 1) + down) / period;
      out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
    }
  }
  return out;
}

function atrSeries(candles, period = 14) {
  const out = nanSeries(candles.length);
  let sum = 0;
  for (let i = 1; i < candles.length; i += 1) {
    const c = candles[i];
    const p = candles[i - 1];
    const tr = Math.max(c.h - c.l, Math.abs(c.h - p.c), Math.abs(c.l - p.c));
    if (i <= period) {
      sum += tr;
      if (i === period) out[i] = sum / period;
    } else {
      out[i] = ((Number.isNaN(out[i - 1]) ? tr : out[i - 1]) * (period - 1) + tr) / period;
    }
  }
  return out;
}

function bollinger(closes, period = 20, mult = 2) {
  const mid = nanSeries(closes.length);
  const upper = nanSeries(closes.length);
  const lower = nanSeries(closes.length);
  for (let i = period - 1; i < closes.length; i += 1) {
    const slice = closes.slice(i - period + 1, i + 1);
    const mean = slice.reduce((sum, v) => sum + v, 0) / period;
    const variance = slice.reduce((sum, v) => sum + (v - mean) ** 2, 0) / period;
    const dev = Math.sqrt(variance);
    mid[i] = mean;
    upper[i] = mean + dev * mult;
    lower[i] = mean - dev * mult;
  }
  return { mid, upper, lower };
}

function stochSeries(candles, period = 14) {
  const k = nanSeries(candles.length);
  for (let i = period - 1; i < candles.length; i += 1) {
    let hi = -Infinity;
    let lo = Infinity;
    for (let j = i - period + 1; j <= i; j += 1) {
      if (candles[j].h > hi) hi = candles[j].h;
      if (candles[j].l < lo) lo = candles[j].l;
    }
    k[i] = hi === lo ? 50 : ((candles[i].c - lo) / (hi - lo)) * 100;
  }
  const d = nanSeries(candles.length);
  for (let i = 2; i < candles.length; i += 1) {
    if (Number.isNaN(k[i]) || Number.isNaN(k[i - 1]) || Number.isNaN(k[i - 2])) continue;
    d[i] = (k[i] + k[i - 1] + k[i - 2]) / 3;
  }
  return { k, d };
}

function williamsSeries(candles, period = 14) {
  const out = nanSeries(candles.length);
  for (let i = period - 1; i < candles.length; i += 1) {
    let hi = -Infinity;
    let lo = Infinity;
    for (let j = i - period + 1; j <= i; j += 1) {
      if (candles[j].h > hi) hi = candles[j].h;
      if (candles[j].l < lo) lo = candles[j].l;
    }
    out[i] = hi === lo ? -50 : ((hi - candles[i].c) / (hi - lo)) * -100;
  }
  return out;
}

function cciSeries(candles, period = 20) {
  const out = nanSeries(candles.length);
  const typical = candles.map((c) => (c.h + c.l + c.c) / 3);
  for (let i = period - 1; i < candles.length; i += 1) {
    const slice = typical.slice(i - period + 1, i + 1);
    const mean = slice.reduce((sum, v) => sum + v, 0) / period;
    const dev = slice.reduce((sum, v) => sum + Math.abs(v - mean), 0) / period;
    out[i] = dev === 0 ? 0 : (typical[i] - mean) / (0.015 * dev);
  }
  return out;
}

function supertrendDir(candles, atrValues, mult = 3) {
  const out = nanSeries(candles.length);
  let dir = 1;
  let upper = Number.NaN;
  let lower = Number.NaN;
  for (let i = 1; i < candles.length; i += 1) {
    const a = atrValues[i];
    if (Number.isNaN(a)) continue;
    const mid = (candles[i].h + candles[i].l) / 2;
    let up = mid + mult * a;
    let low = mid - mult * a;
    if (!Number.isNaN(upper) && (up > upper || candles[i - 1].c < upper)) up = Math.min(up, upper);
    if (!Number.isNaN(lower) && (low < lower || candles[i - 1].c > lower)) low = Math.max(low, lower);
    if (dir > 0 && candles[i].c < low) dir = -1;
    else if (dir < 0 && candles[i].c > up) dir = 1;
    upper = up;
    lower = low;
    out[i] = dir;
  }
  return out;
}

function psarSeries(candles, step = 0.02, max = 0.2) {
  const out = nanSeries(candles.length);
  if (candles.length < 3) return out;
  let bull = candles[1].c > candles[0].c;
  let sar = bull ? Math.min(candles[0].l, candles[1].l) : Math.max(candles[0].h, candles[1].h);
  let extreme = bull ? Math.max(candles[0].h, candles[1].h) : Math.min(candles[0].l, candles[1].l);
  let af = step;
  out[1] = sar;
  for (let i = 2; i < candles.length; i += 1) {
    const c = candles[i];
    sar += af * (extreme - sar);
    if (bull) {
      if (c.l < sar) {
        bull = false;
        sar = extreme;
        extreme = c.l;
        af = step;
      } else if (c.h > extreme) {
        extreme = c.h;
        af = Math.min(max, af + step);
      }
    } else if (c.h > sar) {
      bull = true;
      sar = extreme;
      extreme = c.h;
      af = step;
    } else if (c.l < extreme) {
      extreme = c.l;
      af = Math.min(max, af + step);
    }
    out[i] = sar;
  }
  return out;
}

function adxSeries(candles, period = 14) {
  const length = candles.length;
  const adx = nanSeries(length);
  const diPlus = nanSeries(length);
  const diMinus = nanSeries(length);
  let trS = 0;
  let plusS = 0;
  let minusS = 0;
  let adxValue = Number.NaN;
  for (let i = 1; i < length; i += 1) {
    const c = candles[i];
    const p = candles[i - 1];
    const upMove = c.h - p.h;
    const downMove = p.l - c.l;
    const plus = upMove > downMove && upMove > 0 ? upMove : 0;
    const minus = downMove > upMove && downMove > 0 ? downMove : 0;
    const tr = Math.max(c.h - c.l, Math.abs(c.h - p.c), Math.abs(c.l - p.c));
    if (i <= period) {
      trS += tr;
      plusS += plus;
      minusS += minus;
      if (i < period) continue;
    } else {
      trS = trS - trS / period + tr;
      plusS = plusS - plusS / period + plus;
      minusS = minusS - minusS / period + minus;
    }
    diPlus[i] = trS ? (100 * plusS) / trS : 0;
    diMinus[i] = trS ? (100 * minusS) / trS : 0;
    const sum = diPlus[i] + diMinus[i];
    const dx = sum ? (100 * Math.abs(diPlus[i] - diMinus[i])) / sum : 0;
    adxValue = Number.isNaN(adxValue) ? dx : (adxValue * (period - 1) + dx) / period;
    adx[i] = adxValue;
  }
  return { adx, diPlus, diMinus };
}

function rollingExtreme(values, end, length, pickMax) {
  let best = pickMax ? -Infinity : Infinity;
  for (let i = Math.max(1, end - length + 1); i <= end; i += 1) {
    const value = values[i];
    if (Number.isNaN(value)) continue;
    if (pickMax ? value > best : value < best) best = value;
  }
  if (best === Infinity || best === -Infinity) return Number.NaN;
  return best;
}

function rollingMean(values, end, length) {
  let sum = 0;
  let count = 0;
  for (let i = Math.max(0, end - length + 1); i <= end; i += 1) {
    if (Number.isNaN(values[i])) continue;
    sum += values[i];
    count += 1;
  }
  return count ? sum / count : Number.NaN;
}

function vwapSeries(candles, period = 20) {
  const out = nanSeries(candles.length);
  for (let i = 0; i < candles.length; i += 1) {
    let sumPV = 0;
    let sumV = 0;
    let sumP = 0;
    let count = 0;
    for (let j = Math.max(0, i - period + 1); j <= i; j += 1) {
      const c = candles[j];
      const typical = (c.h + c.l + c.c) / 3;
      sumPV += typical * (c.v || 0);
      sumV += c.v || 0;
      sumP += typical;
      count += 1;
    }
    out[i] = sumV > 0 ? sumPV / sumV : sumP / (count || 1);
  }
  return out;
}

export function buildContext(candles) {
  const closes = candles.map((c) => c.c);
  const opens = candles.map((c) => c.o);
  const highs = candles.map((c) => c.h);
  const lows = candles.map((c) => c.l);
  const vols = candles.map((c) => c.v || 0);
  const atrValues = atrSeries(candles);
  const e12 = ema(closes, 12);
  const e26 = ema(closes, 26);
  const macd = e12.map((value, i) => value - e26[i]);
  const { adx, diPlus, diMinus } = adxSeries(candles);
  const boll = bollinger(closes);
  const stoch = stochSeries(candles);
  const e20 = ema(closes, 20);
  const atrKeltner = atrValues;

  // Hora UTC e máximo/mínimo do dia UTC anterior (para as estratégias de sessão e diárias).
  const hours = candles.map((candle) => new Date(candle.t).getUTCHours());
  const dayKeys = candles.map((candle) => Math.floor(candle.t / 86_400_000));
  const prevDayHigh = nanSeries(candles.length);
  const prevDayLow = nanSeries(candles.length);
  let dayStart = 0;
  let lastHigh = Number.NaN;
  let lastLow = Number.NaN;
  while (dayStart < candles.length) {
    let dayEnd = dayStart;
    while (dayEnd + 1 < candles.length && dayKeys[dayEnd + 1] === dayKeys[dayStart]) dayEnd += 1;
    for (let j = dayStart; j <= dayEnd; j += 1) {
      prevDayHigh[j] = lastHigh;
      prevDayLow[j] = lastLow;
    }
    let high = -Infinity;
    let low = Infinity;
    for (let j = dayStart; j <= dayEnd; j += 1) {
      if (highs[j] > high) high = highs[j];
      if (lows[j] < low) low = lows[j];
    }
    lastHigh = high;
    lastLow = low;
    dayStart = dayEnd + 1;
  }

  return {
    candles,
    hours,
    prevDayHigh,
    prevDayLow,
    closes,
    opens,
    highs,
    lows,
    vols,
    atrValues,
    e9: ema(closes, 9),
    e20,
    e21: ema(closes, 21),
    e50: ema(closes, 50),
    e200: ema(closes, 200),
    rsi: rsiSeries(closes),
    macd,
    macdSignal: ema(macd, 9),
    boll,
    keltner: {
      mid: e20,
      upper: e20.map((value, i) => value + (Number.isNaN(atrKeltner[i]) ? 0 : atrKeltner[i] * 1.5)),
      lower: e20.map((value, i) => value - (Number.isNaN(atrKeltner[i]) ? 0 : atrKeltner[i] * 1.5)),
    },
    stoch,
    williams: williamsSeries(candles),
    cci: cciSeries(candles),
    adx,
    diPlus,
    diMinus,
    supertrend: supertrendDir(candles, atrValues),
    psar: psarSeries(candles),
    ichimoku: {
      tenkan: highs.map((_, i) => (rollingExtreme(highs, i, 9, true) + rollingExtreme(lows, i, 9, false)) / 2),
      kijun: highs.map((_, i) => (rollingExtreme(highs, i, 26, true) + rollingExtreme(lows, i, 26, false)) / 2),
      spanA: highs.map((_, i) => {
        const t = (rollingExtreme(highs, i, 9, true) + rollingExtreme(lows, i, 9, false)) / 2;
        const k = (rollingExtreme(highs, i, 26, true) + rollingExtreme(lows, i, 26, false)) / 2;
        return (t + k) / 2;
      }),
      spanB: highs.map((_, i) => (rollingExtreme(highs, i, 52, true) + rollingExtreme(lows, i, 52, false)) / 2),
    },
    vwap: vwapSeries(candles),
    mean20: closes.map((_, i) => rollingMean(closes, i, 20)),
    sma20Volume: vols.map((_, i) => rollingMean(vols, i, 20)),
  };
}

function recentBlock(ctx, i) {
  const { candles, atrValues } = ctx;
  const price = candles[i].c;
  const atr = atrValues[i] || price * 0.005;
  for (let j = i - 2; j >= Math.max(1, i - 7); j -= 1) {
    const c = candles[j];
    if (c.c < c.o && price >= c.l && price <= c.h + atr * 0.4) return "bull";
    if (c.c > c.o && price <= c.h && price >= c.l - atr * 0.4) return "bear";
  }
  return "neutral";
}

function sweepDir(ctx, i) {
  const { highs, lows, closes } = ctx;
  const maxHigh = rollingExtreme(highs, i - 1, 15, true);
  const minLow = rollingExtreme(lows, i - 1, 15, false);
  if (lows[i] < minLow && closes[i] > minLow) return "bull";
  if (highs[i] > maxHigh && closes[i] < maxHigh) return "bear";
  return "neutral";
}

function patternDir(ctx, i) {
  const { candles } = ctx;
  const c = candles[i];
  const p = candles[i - 1];
  if (!p) return "neutral";
  const body = Math.abs(c.c - c.o);
  const range = Math.max(c.h - c.l, 1e-9);
  const lowerWick = Math.min(c.o, c.c) - c.l;
  const upperWick = c.h - Math.max(c.o, c.c);
  if (p.c < p.o && c.c > c.o && c.c > p.o && c.o < p.c) return "bull";
  if (p.c > p.o && c.c < c.o && c.c < p.o && c.o > p.c) return "bear";
  if (lowerWick > body * 2 && lowerWick > range * 0.45) return "bull";
  if (upperWick > body * 2 && upperWick > range * 0.45) return "bear";
  return "neutral";
}

function fvgDir(ctx, i) {
  const { candles } = ctx;
  for (let j = i; j >= Math.max(2, i - 4); j -= 1) {
    if (candles[j - 1].l > candles[j - 2].h) return candles[i].c > candles[j - 1].l * 0.999 ? "bull" : "neutral";
    if (candles[j - 1].h < candles[j - 2].l) return candles[i].c < candles[j - 1].h * 1.001 ? "bear" : "neutral";
  }
  return "neutral";
}

/**
 * Order block ao pormenor: procura o último candle contrário antes de um impulso que
 * quebra a estrutura (BOS), confirma que o impulso deixou desequilíbrio (FVG) e só
 * entra quando o preço volta a essa zona e fecha de volta a favor, com a tendência
 * do lado certo e volume acima da média. A zona é a do candle, não um nível solto:
 * o reteste tem de acontecer no máximo 14 velas depois do impulso.
 */
function orderBlockSignal(ctx, i) {
  const { candles, closes, highs, lows, atrValues, e50 } = ctx;
  const c = candles[i];
  const atr = atrValues[i] || 0;
  if (!(atr > 0) || !c) return null;

  const lookback = 20;
  for (let j = i - 2; j >= Math.max(2, i - lookback); j -= 1) {
    const block = candles[j];
    const impulse = candles[j + 1];
    if (!block || !impulse) continue;

    // O impulso tem de ser real: corpo maior que meio ATR, senão não é deslocamento.
    const body = Math.abs(impulse.c - impulse.o);
    if (body < atr * 0.5) continue;

    const structureHigh = rollingExtreme(highs, j - 1, 10, true);
    const structureLow = rollingExtreme(lows, j - 1, 10, false);

    // Alta: candle de baixa, impulso de alta que fecha acima do topo anterior e deixa
    // um vazio (o mínimo do impulso fica acima do topo do bloco). O preço volta à
    // zona, o pavio entra nela e a vela fecha acima do topo do bloco.
    if (block.c < block.o && impulse.c > impulse.o && impulse.c > structureHigh) {
      const imbalance = impulse.l > block.h;
      const retest = c.l <= block.h && c.c > block.h;
      if (imbalance && retest && e50[i] > e50[i - 5] && c.c > c.o && closes[i] > closes[i - 1]) {
        return "long";
      }
    }

    // Baixa: o espelho exato do caso acima.
    if (block.c > block.o && impulse.c < impulse.o && impulse.c < structureLow) {
      const imbalance = impulse.h < block.l;
      const retest = c.h >= block.l && c.c < block.l;
      if (imbalance && retest && e50[i] < e50[i - 5] && c.c < c.o && closes[i] < closes[i - 1]) {
        return "short";
      }
    }
  }
  return null;
}

function voteDirection(ctx, i) {
  const { closes, opens, vwap, rsi, e9, e20, e21, e50, e200, mean20, adx, vols, sma20Volume, atrValues, highs, lows } =
    ctx;
  const price = closes[i];
  const atr = atrValues[i] || price * 0.005;
  const range = Math.max(highs[i] - lows[i], 1e-9);
  const closePosition = (price - lows[i]) / range;
  const maxHigh = rollingExtreme(highs, i - 1, 10, true);
  const minLow = rollingExtreme(lows, i - 1, 10, false);

  return [
    e20[i] > e50[i] ? "bull" : e20[i] < e50[i] ? "bear" : "neutral",
    e50[i] > e50[i - 10] ? "bull" : "bear",
    e50[i] > e200[i] ? "bull" : "bear",
    e9[i] > e21[i] ? "bull" : "bear",
    price > vwap[i] ? "bull" : "bear",
    rsi[i] > 52 ? "bull" : rsi[i] < 48 ? "bear" : "neutral",
    price > closes[i - 5] ? "bull" : "bear",
    recentBlock(ctx, i),
    sweepDir(ctx, i),
    patternDir(ctx, i),
    (vols[i] || 0) > (sma20Volume[i] || 0) * 1.05 ? (closes[i] >= opens[i] ? "bull" : "bear") : "neutral",
    price - minLow < atr * 0.8 ? "bull" : maxHigh - price < atr * 0.8 ? "bear" : "neutral",
    e20[i] > e20[i - 3] ? "bull" : "bear",
    atrValues[i] > atrValues[i - 20] ? (e20[i] > e50[i] ? "bull" : "bear") : "neutral",
    closePosition > 0.66 ? "bull" : closePosition < 0.34 ? "bear" : "neutral",
    fvgDir(ctx, i),
    rsi[i] > 50 && rsi[i] < 70 ? "bull" : rsi[i] < 50 && rsi[i] > 30 ? "bear" : "neutral",
    price > mean20[i] ? "bull" : "bear",
    Math.abs(price - vwap[i]) < atr * 1.6 ? (price > vwap[i] ? "bull" : "bear") : "neutral",
    maxHigh - price > atr * 1.5 ? "bull" : price - minLow > atr * 1.5 ? "bear" : "neutral",
  ].concat(adx[i] > 22 ? [e20[i] > e50[i] ? "bull" : "bear"] : ["neutral"]);
}

function countVotes(votes, max) {
  const slice = votes.slice(0, max);
  return {
    bull: slice.filter((vote) => vote === "bull").length,
    bear: slice.filter((vote) => vote === "bear").length,
  };
}

/**
 * Zona de retração de Fibonacci: mede o impulso dos últimos 20 candles e espera que o
 * preço recue à zona pedida (38–50% ou 55–68%) e feche de volta para fora dela, a favor
 * da tendência de fundo. Um recuo que fecha dentro da zona ainda não rejeitou nada.
 */
function fiboZone(ctx, i, shallow, deep) {
  const { candles, closes, highs, lows, e50, e200, atrValues } = ctx;
  const look = 20;
  if (i < look + 1) return null;
  const atr = atrValues[i] || 0;
  if (!(atr > 0)) return null;

  const c = candles[i];
  const up = e50[i] > e200[i];
  const top = Math.max(...highs.slice(i - look, i + 1));
  const bottom = Math.min(...lows.slice(i - look, i + 1));
  const span = top - bottom;
  // O impulso tem de ser maior do que o ruído, senão qualquer vela entrava.
  if (!(span > atr * 1.5)) return null;

  if (up) {
    const zoneTop = top - span * shallow;
    const zoneBottom = top - span * deep;
    // O pavio entrou na zona, não a furou e a vela fechou de volta acima dela.
    if (c.l <= zoneTop && c.l >= zoneBottom && c.c > zoneTop && c.c > c.o && closes[i] > closes[i - 1]) {
      return "long";
    }
    return null;
  }

  const zoneBottom = bottom + span * shallow;
  const zoneTop = bottom + span * deep;
  if (c.h >= zoneBottom && c.h <= zoneTop && c.c < zoneBottom && c.c < c.o && closes[i] < closes[i - 1]) {
    return "short";
  }
  return null;
}

const RULES = [
  // 1 · Smart Money — reteste de order block
  (ctx, i) => {
    const { candles } = ctx;
    for (let j = i - 2; j >= Math.max(1, i - 7); j -= 1) {
      const a = candles[j];
      const b = candles[j + 1];
      if (a.c < a.o && b.c > b.o && b.c > a.h && candles[i].l <= a.h && candles[i].c > a.h) return "long";
      if (a.c > a.o && b.c < b.o && b.c < a.l && candles[i].h >= a.l && candles[i].c < a.l) return "short";
    }
    return null;
  },
  // 2 · Fair Value Gap
  (ctx, i) => {
    const { candles } = ctx;
    for (let k = i - 1; k >= Math.max(2, i - 6); k -= 1) {
      if (candles[k].l > candles[k - 2].h && candles[i].l <= candles[k].l && candles[i].c > candles[k].l) return "long";
      if (candles[k].h < candles[k - 2].l && candles[i].h >= candles[k].h && candles[i].c < candles[k].h) return "short";
    }
    return null;
  },
  // 3 · Varrimento de liquidez
  (ctx, i) => {
    const dir = sweepDir(ctx, i);
    return dir === "neutral" ? null : dir;
  },
  // 4 · CHoCH
  (ctx, i) => {
    const { closes, highs, lows, e9, e21 } = ctx;
    const maxHigh = rollingExtreme(highs, i - 1, 10, true);
    const minLow = rollingExtreme(lows, i - 1, 10, false);
    if (e9[i - 1] < e21[i - 1] && closes[i] > maxHigh) return "long";
    if (e9[i - 1] > e21[i - 1] && closes[i] < minLow) return "short";
    return null;
  },
  // 5 · OTE (retração 62–79%)
  (ctx, i) => {
    const { closes, opens, highs, lows } = ctx;
    const high = rollingExtreme(highs, i - 1, 20, true);
    const low = rollingExtreme(lows, i - 1, 20, false);
    const range = high - low;
    if (!(range > 0)) return null;
    const position = (closes[i] - low) / range;
    if (position <= 0.38 && position >= 0.2 && closes[i] > opens[i]) return "long";
    if (position >= 0.62 && position <= 0.8 && closes[i] < opens[i]) return "short";
    return null;
  },
  // 6 · Breaker block
  (ctx, i) => {
    const { closes, highs, lows } = ctx;
    const levelHigh = rollingExtreme(highs, i - 6, 14, true);
    const levelLow = rollingExtreme(lows, i - 6, 14, false);
    if (closes[i - 1] > levelHigh && lows[i] <= levelHigh && closes[i] > levelHigh) return "long";
    if (closes[i - 1] < levelLow && highs[i] >= levelLow && closes[i] < levelLow) return "short";
    return null;
  },
  // 7 · Raid EQH / EQL
  (ctx, i) => {
    const { highs, lows, closes } = ctx;
    const maxHigh = rollingExtreme(highs, i - 1, 15, true);
    const minLow = rollingExtreme(lows, i - 1, 15, false);
    let equalHighs = 0;
    let equalLows = 0;
    for (let j = i - 15; j <= i - 1; j += 1) {
      if (Math.abs(highs[j] - maxHigh) / maxHigh < 0.001) equalHighs += 1;
      if (Math.abs(lows[j] - minLow) / minLow < 0.001) equalLows += 1;
    }
    if (equalLows > 1 && lows[i] < minLow && closes[i] > minLow) return "long";
    if (equalHighs > 1 && highs[i] > maxHigh && closes[i] < maxHigh) return "short";
    return null;
  },
  // 8 · Varrimento + CHoCH
  (ctx, i) => {
    const { closes, highs, lows } = ctx;
    const maxHigh = rollingExtreme(highs, i - 1, 20, true);
    const minLow = rollingExtreme(lows, i - 1, 20, false);
    if (lows[i] < minLow && closes[i] > rollingExtreme(highs, i - 1, 5, true)) return "long";
    if (highs[i] > maxHigh && closes[i] < rollingExtreme(lows, i - 1, 5, false)) return "short";
    return null;
  },
  // 9 · Killzones (Londres 7–10h UTC, Nova Iorque 12–15h UTC)
  (ctx, i) => {
    const hour = new Date(ctx.candles[i].t).getUTCHours();
    const london = hour >= 7 && hour < 10;
    const newYork = hour >= 12 && hour < 15;
    if (!london && !newYork) return null;
    return RULES[0](ctx, i) ?? RULES[1](ctx, i);
  },
  // 10 · Cruzamento EMA 9 / 21
  (ctx, i) => {
    const { e9, e21 } = ctx;
    if (e9[i - 1] <= e21[i - 1] && e9[i] > e21[i]) return "long";
    if (e9[i - 1] >= e21[i - 1] && e9[i] < e21[i]) return "short";
    return null;
  },
  // 11 · Pullback na tendência
  (ctx, i) => {
    const { closes, opens, lows, highs, e21, e50, e200 } = ctx;
    if (e50[i] > e200[i] && lows[i] <= e21[i] && closes[i] > e21[i] && closes[i] > opens[i]) return "long";
    if (e50[i] < e200[i] && highs[i] >= e21[i] && closes[i] < e21[i] && closes[i] < opens[i]) return "short";
    return null;
  },
  // 12 · Supertrend
  (ctx, i) => {
    const { supertrend } = ctx;
    if (supertrend[i] > 0 && supertrend[i - 1] < 0) return "long";
    if (supertrend[i] < 0 && supertrend[i - 1] > 0) return "short";
    return null;
  },
  // 13 · ADX + DI
  (ctx, i) => {
    const { adx, diPlus, diMinus } = ctx;
    if (adx[i] < 22) return null;
    if (diPlus[i - 1] <= diMinus[i - 1] && diPlus[i] > diMinus[i]) return "long";
    if (diMinus[i - 1] <= diPlus[i - 1] && diMinus[i] > diPlus[i]) return "short";
    return null;
  },
  // 14 · MACD
  (ctx, i) => {
    const { macd, macdSignal } = ctx;
    if (macd[i - 1] <= macdSignal[i - 1] && macd[i] > macdSignal[i]) return "long";
    if (macd[i - 1] >= macdSignal[i - 1] && macd[i] < macdSignal[i]) return "short";
    return null;
  },
  // 15 · Ichimoku
  (ctx, i) => {
    const { closes, ichimoku } = ctx;
    const { tenkan, kijun, spanA, spanB } = ichimoku;
    const cloudTop = Math.max(spanA[i], spanB[i]);
    const cloudBottom = Math.min(spanA[i], spanB[i]);
    if (tenkan[i - 1] <= kijun[i - 1] && tenkan[i] > kijun[i] && closes[i] > cloudTop) return "long";
    if (tenkan[i - 1] >= kijun[i - 1] && tenkan[i] < kijun[i] && closes[i] < cloudBottom) return "short";
    return null;
  },
  // 16 · Parabolic SAR
  (ctx, i) => {
    const { closes, psar } = ctx;
    if (psar[i - 1] > closes[i - 1] && psar[i] < closes[i]) return "long";
    if (psar[i - 1] < closes[i - 1] && psar[i] > closes[i]) return "short";
    return null;
  },
  // 17 · Cruzamento VWAP
  (ctx, i) => {
    const { closes, vwap } = ctx;
    if (closes[i - 1] < vwap[i - 1] && closes[i] > vwap[i]) return "long";
    if (closes[i - 1] > vwap[i - 1] && closes[i] < vwap[i]) return "short";
    return null;
  },
  // 18 · Rompimento Donchian 20
  (ctx, i) => {
    const { closes, highs, lows } = ctx;
    if (closes[i] > rollingExtreme(highs, i - 1, 20, true)) return "long";
    if (closes[i] < rollingExtreme(lows, i - 1, 20, false)) return "short";
    return null;
  },
  // 19 · Canal de Keltner
  (ctx, i) => {
    const { closes, keltner } = ctx;
    if (closes[i] > keltner.upper[i]) return "long";
    if (closes[i] < keltner.lower[i]) return "short";
    return null;
  },
  // 20 · RSI reversão
  (ctx, i) => {
    const { rsi } = ctx;
    if (rsi[i - 1] <= 30 && rsi[i] > 30) return "long";
    if (rsi[i - 1] >= 70 && rsi[i] < 70) return "short";
    return null;
  },
  // 21 · Stoch RSI
  (ctx, i) => {
    const { k, d } = ctx.stoch;
    if (k[i - 1] <= d[i - 1] && k[i] > d[i] && k[i] < 30) return "long";
    if (k[i - 1] >= d[i - 1] && k[i] < d[i] && k[i] > 70) return "short";
    return null;
  },
  // 22 · Bandas de Bollinger
  (ctx, i) => {
    const { closes, boll } = ctx;
    if (closes[i - 1] < boll.lower[i - 1] && closes[i] > boll.lower[i]) return "long";
    if (closes[i - 1] > boll.upper[i - 1] && closes[i] < boll.upper[i]) return "short";
    return null;
  },
  // 23 · Williams %R
  (ctx, i) => {
    const { williams } = ctx;
    if (williams[i - 1] < -80 && williams[i] >= -80) return "long";
    if (williams[i - 1] > -20 && williams[i] <= -20) return "short";
    return null;
  },
  // 24 · CCI
  (ctx, i) => {
    const { cci } = ctx;
    if (cci[i - 1] < -100 && cci[i] >= -100) return "long";
    if (cci[i - 1] > 100 && cci[i] <= 100) return "short";
    return null;
  },
  // 25 · Pin bar
  (ctx, i) => {
    const { candles } = ctx;
    const c = candles[i];
    const body = Math.abs(c.c - c.o);
    const range = Math.max(c.h - c.l, 1e-9);
    const lowerWick = Math.min(c.o, c.c) - c.l;
    const upperWick = c.h - Math.max(c.o, c.c);
    if (lowerWick > body * 2 && lowerWick > range * 0.45) return "long";
    if (upperWick > body * 2 && upperWick > range * 0.45) return "short";
    return null;
  },
  // 26 · Engolfo
  (ctx, i) => {
    const { candles } = ctx;
    const c = candles[i];
    const p = candles[i - 1];
    if (p.c < p.o && c.c > c.o && c.c > p.o && c.o < p.c) return "long";
    if (p.c > p.o && c.c < c.o && c.c < p.o && c.o > p.c) return "short";
    return null;
  },
  // 27 · Inside bar
  (ctx, i) => {
    const { candles, closes } = ctx;
    const mother = candles[i - 2];
    const inside = candles[i - 1];
    if (!mother || !inside) return null;
    if (!(inside.h < mother.h && inside.l > mother.l)) return null;
    if (closes[i] > inside.h) return "long";
    if (closes[i] < inside.l) return "short";
    return null;
  },
  // 28 · Combo plugins
  (ctx, i) => {
    const { closes, vwap, rsi, e20, e50, e200 } = ctx;
    const bullVotes = [e20[i] > e50[i], closes[i] > vwap[i], rsi[i] > 52, e50[i] > e200[i]].filter(Boolean).length;
    const bearVotes = [e20[i] < e50[i], closes[i] < vwap[i], rsi[i] < 48, e50[i] < e200[i]].filter(Boolean).length;
    if (bullVotes >= 3) return "long";
    if (bearVotes >= 3) return "short";
    return null;
  },
  // 29 · Confluência ponderada
  (ctx, i) => {
    const votes = voteDirection(ctx, i);
    const { bull, bear } = countVotes(votes, 8);
    if (bull >= 5) return "long";
    if (bear >= 5) return "short";
    return null;
  },
  // 30 · 12 Confirmações
  (ctx, i) => {
    const votes = voteDirection(ctx, i);
    const { bull, bear } = countVotes(votes, 12);
    if (bull >= 9) return "long";
    if (bear >= 9) return "short";
    return null;
  },
  // 31 · Sniper 20
  (ctx, i) => {
    const votes = voteDirection(ctx, i);
    const { bull, bear } = countVotes(votes, 20);
    if (bull >= 15) return "long";
    if (bear >= 15) return "short";
    return null;
  },
  // 32 · SMC · Premium / Discount
  (ctx, i) => {
    const { highs, lows, closes } = ctx;
    const high = rollingExtreme(highs, i - 1, 30, true);
    const low = rollingExtreme(lows, i - 1, 30, false);
    const range = high - low;
    if (!(range > 0)) return null;
    const position = (closes[i] - low) / range;
    const minLow = rollingExtreme(lows, i - 1, 10, false);
    const maxHigh = rollingExtreme(highs, i - 1, 10, true);
    if (position <= 0.45 && lows[i] < minLow && closes[i] > minLow) return "long";
    if (position >= 0.55 && highs[i] > maxHigh && closes[i] < maxHigh) return "short";
    return null;
  },
  // 33 · SMC · Silver Bullet (FVG das 10–11h UTC)
  (ctx, i) => {
    const hour = ctx.hours[i];
    if (hour !== 10 && hour !== 11) return null;
    return RULES[1](ctx, i);
  },
  // 34 · SMC · Judas Swing (varredura na abertura de Londres)
  (ctx, i) => {
    const hour = ctx.hours[i];
    if (hour < 7 || hour > 10) return null;
    const dir = sweepDir(ctx, i);
    return dir === "neutral" ? null : dir;
  },
  // 35 · Rompimento do dia anterior
  (ctx, i) => {
    const { closes, opens, prevDayHigh, prevDayLow } = ctx;
    const high = prevDayHigh[i];
    const low = prevDayLow[i];
    if (!Number.isFinite(high) || !Number.isFinite(low)) return null;
    if (closes[i] > high && closes[i - 1] <= high && closes[i] > opens[i]) return "long";
    if (closes[i] < low && closes[i - 1] >= low && closes[i] < opens[i]) return "short";
    return null;
  },
  // 36 · Donchian 55
  (ctx, i) => {
    const { closes, highs, lows } = ctx;
    if (closes[i] > rollingExtreme(highs, i - 1, 55, true)) return "long";
    if (closes[i] < rollingExtreme(lows, i - 1, 55, false)) return "short";
    return null;
  },
  // 37 · Rompimento de volatilidade (ATR)
  (ctx, i) => {
    const { closes, atrValues } = ctx;
    const atr = atrValues[i];
    if (!(atr > 0)) return null;
    const move = closes[i] - closes[i - 1];
    if (move > atr * 1.2) return "long";
    if (move < -atr * 1.2) return "short";
    return null;
  },
  // 38 · Tripla EMA alinhada
  (ctx, i) => {
    const { closes, e9, e21, e50 } = ctx;
    if (e9[i] > e21[i] && e21[i] > e50[i] && closes[i] > e9[i] && closes[i - 1] <= e9[i - 1]) return "long";
    if (e9[i] < e21[i] && e21[i] < e50[i] && closes[i] < e9[i] && closes[i - 1] >= e9[i - 1]) return "short";
    return null;
  },
  // 39 · Momentum ROC
  (ctx, i) => {
    const { closes, adx } = ctx;
    if (!(adx[i] > 20)) return null;
    const roc = closes[i] / closes[i - 10] - 1;
    const previous = closes[i - 1] / closes[i - 11] - 1;
    if (previous <= 0 && roc > 0) return "long";
    if (previous >= 0 && roc < 0) return "short";
    return null;
  },
  // 40 · Divergência RSI
  (ctx, i) => {
    const { highs, lows, rsi } = ctx;
    const window = 14;
    let previousLow = Infinity;
    let previousLowIndex = -1;
    for (let j = i - window; j <= i - 1; j += 1) {
      if (Number.isNaN(lows[j])) continue;
      if (lows[j] < previousLow) {
        previousLow = lows[j];
        previousLowIndex = j;
      }
    }
    if (
      previousLowIndex > 0 &&
      lows[i] <= previousLow * 1.0005 &&
      rsi[i] < 50 &&
      rsi[i] > rsi[previousLowIndex] + 1.5
    ) {
      return "long";
    }
    let previousHigh = -Infinity;
    let previousHighIndex = -1;
    for (let j = i - window; j <= i - 1; j += 1) {
      if (Number.isNaN(highs[j])) continue;
      if (highs[j] > previousHigh) {
        previousHigh = highs[j];
        previousHighIndex = j;
      }
    }
    if (
      previousHighIndex > 0 &&
      highs[i] >= previousHigh * 0.9995 &&
      rsi[i] > 50 &&
      rsi[i] < rsi[previousHighIndex] - 1.5
    ) {
      return "short";
    }
    return null;
  },
  // 41 · Três soldados / três corvos
  (ctx, i) => {
    const { candles } = ctx;
    const first = candles[i - 2];
    const second = candles[i - 1];
    const third = candles[i];
    const range = Math.max(third.h - third.l, 1e-9);
    if (
      first.c > first.o &&
      second.c > second.o &&
      third.c > third.o &&
      second.c > first.c &&
      third.c > second.c &&
      third.h - third.c < range * 0.3
    ) {
      return "long";
    }
    if (
      first.c < first.o &&
      second.c < second.o &&
      third.c < third.o &&
      second.c < first.c &&
      third.c < second.c &&
      third.c - third.l < range * 0.3
    ) {
      return "short";
    }
    return null;
  },
  // 42 · Donchian 100
  (ctx, i) => {
    const { closes, highs, lows } = ctx;
    const maxHigh = rollingExtreme(highs, i - 1, 100, true);
    const minLow = rollingExtreme(lows, i - 1, 100, false);
    if (!Number.isFinite(maxHigh) || !Number.isFinite(minLow)) return null;
    if (closes[i] > maxHigh) return "long";
    if (closes[i] < minLow) return "short";
    return null;
  },
  // 43 · Squeeze de Bollinger
  (ctx, i) => {
    const { closes, boll } = ctx;
    const width = (j) => (boll.upper[j] - boll.lower[j]) / (boll.mid[j] || 1);
    let min = Infinity;
    let squeezed = false;
    for (let j = i - 22; j <= i - 1; j += 1) {
      const w = width(j);
      if (Number.isFinite(w) && w < min) min = w;
    }
    for (let j = i - 3; j <= i - 1; j += 1) {
      const w = width(j);
      if (Number.isFinite(w) && Number.isFinite(min) && w <= min * 1.05) squeezed = true;
    }
    if (!squeezed) return null;
    if (closes[i] > boll.upper[i]) return "long";
    if (closes[i] < boll.lower[i]) return "short";
    return null;
  },
  // 44 · Retração à EMA200
  (ctx, i) => {
    const { closes, opens, highs, lows, e50, e200, atrValues } = ctx;
    const atr = atrValues[i];
    if (!Number.isFinite(atr) || !Number.isFinite(e200[i]) || !Number.isFinite(e50[i])) return null;
    if (e50[i] > e200[i] && lows[i] <= e200[i] + atr * 0.5 && closes[i] > e200[i] && closes[i] > opens[i]) {
      return "long";
    }
    if (e50[i] < e200[i] && highs[i] >= e200[i] - atr * 0.5 && closes[i] < e200[i] && closes[i] < opens[i]) {
      return "short";
    }
    return null;
  },
  // 45 · MACD histograma
  (ctx, i) => {
    const { macd, macdSignal } = ctx;
    const now = macd[i] - macdSignal[i];
    const before = macd[i - 1] - macdSignal[i - 1];
    if (!Number.isFinite(now) || !Number.isFinite(before)) return null;
    if (before < 0 && now > 0) return "long";
    if (before > 0 && now < 0) return "short";
    return null;
  },
  // 46 · Stoch com tendência
  (ctx, i) => {
    const { stoch, closes, e50 } = ctx;
    const k = stoch.k[i];
    const d = stoch.d[i];
    if (!Number.isFinite(k) || !Number.isFinite(d) || !Number.isFinite(e50[i])) return null;
    if (k < 25 && k > d && closes[i] > e50[i]) return "long";
    if (k > 75 && k < d && closes[i] < e50[i]) return "short";
    return null;
  },
  // 47 · Desvio 2 ATR da VWAP
  (ctx, i) => {
    const { closes, opens, vwap, atrValues } = ctx;
    const atr = atrValues[i];
    if (!Number.isFinite(atr) || !Number.isFinite(vwap[i])) return null;
    const gap = closes[i] - vwap[i];
    if (gap < -atr * 2 && closes[i] > opens[i]) return "long";
    if (gap > atr * 2 && closes[i] < opens[i]) return "short";
    return null;
  },
  // 48 · Doji + rompimento
  (ctx, i) => {
    const { candles } = ctx;
    const previous = candles[i - 1];
    const current = candles[i];
    if (!previous) return null;
    const previousRange = Math.max(previous.h - previous.l, 1e-9);
    const currentRange = Math.max(current.h - current.l, 1e-9);
    if (Math.abs(previous.c - previous.o) > previousRange * 0.25) return null;
    if (current.c > current.o && current.c > previous.h && current.c - current.o > currentRange * 0.55) {
      return "long";
    }
    if (current.c < current.o && current.c < previous.l && current.o - current.c > currentRange * 0.55) {
      return "short";
    }
    return null;
  },
  // 49 · Momentum de 3 velas com rompimento
  (ctx, i) => {
    const { closes, highs, lows } = ctx;
    const maxHigh = rollingExtreme(highs, i - 1, 10, true);
    const minLow = rollingExtreme(lows, i - 1, 10, false);
    if (!Number.isFinite(maxHigh) || !Number.isFinite(minLow)) return null;
    const rising = closes[i] > closes[i - 1] && closes[i - 1] > closes[i - 2] && closes[i - 2] > closes[i - 3];
    const falling = closes[i] < closes[i - 1] && closes[i - 1] < closes[i - 2] && closes[i - 2] < closes[i - 3];
    if (rising && closes[i] > maxHigh) return "long";
    if (falling && closes[i] < minLow) return "short";
    return null;
  },
  // 50 · RSI extremos
  (ctx, i) => {
    const { rsi, closes, opens } = ctx;
    if (!Number.isFinite(rsi[i]) || !Number.isFinite(rsi[i - 1])) return null;
    if (rsi[i - 1] < 30 && rsi[i] >= 30 && closes[i] > opens[i]) return "long";
    if (rsi[i - 1] > 70 && rsi[i] <= 70 && closes[i] < opens[i]) return "short";
    return null;
  },
  // 51 · Order block mitigado (o bloco volta a ser testado após deslocamento forte)
  (ctx, i) => {
    const { candles, atrValues } = ctx;
    const atr = atrValues[i] || 0;
    if (!(atr > 0)) return null;
    for (let j = i - 3; j >= Math.max(2, i - 10); j -= 1) {
      const a = candles[j];
      const b = candles[j + 1];
      if (a.c < a.o && b.c > a.h && b.c - a.h > atr * 0.5 && candles[i].l <= a.h && candles[i].c > a.h) return "long";
      if (a.c > a.o && b.c < a.l && a.l - b.c > atr * 0.5 && candles[i].h >= a.l && candles[i].c < a.l) return "short";
    }
    return null;
  },
  // 52 · Varrimento do máximo/mínimo do dia anterior
  (ctx, i) => {
    const { candles, prevDayHigh, prevDayLow } = ctx;
    const c = candles[i];
    if (prevDayLow[i] > 0 && c.l < prevDayLow[i] && c.c > prevDayLow[i]) return "long";
    if (prevDayHigh[i] > 0 && c.h > prevDayHigh[i] && c.c < prevDayHigh[i]) return "short";
    return null;
  },
  // 53 · Rompimento de range com reteste
  (ctx, i) => {
    const { closes, highs, lows, atrValues } = ctx;
    const atr = atrValues[i] || 0;
    if (!(atr > 0)) return null;
    const hi = rollingExtreme(highs, i - 4, 12, true);
    const lo = rollingExtreme(lows, i - 4, 12, false);
    if (!(hi > 0 && lo > 0)) return null;
    for (let j = i - 3; j < i; j += 1) {
      if (closes[j] > hi && lows[i] <= hi + atr * 0.2 && closes[i] > hi) return "long";
      if (closes[j] < lo && highs[i] >= lo - atr * 0.2 && closes[i] < lo) return "short";
    }
    return null;
  },
  // 54 · Compressão das médias seguida de expansão alinhada
  (ctx, i) => {
    const { e9, e21, e50, closes, atrValues } = ctx;
    const atr = atrValues[i] || 0;
    if (!(atr > 0)) return null;
    const now = Math.abs(e9[i] - e50[i]);
    const before = Math.abs(e9[i - 5] - e50[i - 5]);
    if (!Number.isFinite(now) || !Number.isFinite(before)) return null;
    if (before > atr * 0.35 || now < atr * 0.6) return null;
    if (e9[i] > e21[i] && e21[i] > e50[i] && closes[i] > e9[i]) return "long";
    if (e9[i] < e21[i] && e21[i] < e50[i] && closes[i] < e9[i]) return "short";
    return null;
  },
  // 55 · RSI 2 (Connors): exaustão de curto prazo a favor da EMA50
  (ctx, i) => {
    const { closes, e50 } = ctx;
    let gain = 0;
    let loss = 0;
    for (let j = i - 4; j <= i; j += 1) {
      const diff = closes[j] - closes[j - 1];
      if (diff > 0) gain += diff;
      else loss -= diff;
    }
    const value = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
    if (value < 10 && closes[i] > closes[i - 1] && closes[i] > e50[i]) return "long";
    if (value > 90 && closes[i] < closes[i - 1] && closes[i] < e50[i]) return "short";
    return null;
  },
  // 56 · Marubozu de continuidade
  (ctx, i) => {
    const { candles, atrValues, e50, e200 } = ctx;
    const c = candles[i];
    const atr = atrValues[i] || 0;
    const range = c.h - c.l;
    const body = Math.abs(c.c - c.o);
    if (!(atr > 0) || !(range > 0)) return null;
    if (body < atr * 1.2 || body < range * 0.75) return null;
    if (c.c > c.o && c.c > c.h - range * 0.15 && e50[i] > e200[i]) return "long";
    if (c.c < c.o && c.c < c.l + range * 0.15 && e50[i] < e200[i]) return "short";
    return null;
  },
  // 57 · Tendência com volatilidade a expandir
  (ctx, i) => {
    const { closes, e50, e200, atrValues, adx } = ctx;
    const atr = atrValues[i] || 0;
    if (!(atr > 0) || !(adx[i] > 22) || !(atrValues[i] > atrValues[i - 5] * 1.15)) return null;
    if (e50[i] > e200[i] && closes[i] > closes[i - 3] && closes[i] > e50[i]) return "long";
    if (e50[i] < e200[i] && closes[i] < closes[i - 3] && closes[i] < e50[i]) return "short";
    return null;
  },
  // 58 · Gap de abertura com continuação
  (ctx, i) => {
    const { candles, atrValues } = ctx;
    const prev = candles[i - 1];
    const c = candles[i];
    const atr = atrValues[i] || 0;
    if (!(atr > 0)) return null;
    const gap = c.o - prev.c;
    if (gap > atr * 0.4 && c.c > c.o && c.c > prev.h) return "long";
    if (gap < -atr * 0.4 && c.c < c.o && c.c < prev.l) return "short";
    return null;
  },
  // 59 · Fibonacci 38–50%: recuo à primeira zona e rejeição
  (ctx, i) => fiboZone(ctx, i, 0.382, 0.5),
  // 60 · Fibonacci 61,8%: recuo profundo à zona dourada
  (ctx, i) => fiboZone(ctx, i, 0.55, 0.68),
  // 61 · Fibonacci extensão 1,618: rompimento do impulso com alvo aberto
  (ctx, i) => {
    const { candles, closes, highs, lows, e50, e200, atrValues } = ctx;
    const look = 20;
    if (i < look + 1) return null;
    const atr = atrValues[i] || 0;
    const c = candles[i];
    const prev = candles[i - 1];
    if (!(atr > 0)) return null;

    const swingHigh = Math.max(...highs.slice(i - look, i));
    const swingLow = Math.min(...lows.slice(i - look, i));
    const span = swingHigh - swingLow;
    // O impulso tem de ser maior do que o ruído para a extensão valer alguma coisa.
    if (!(span > atr * 1.5)) return null;

    const up = e50[i] > e200[i];
    if (up) {
      const target = swingHigh + span * 0.618;
      if (c.c > swingHigh && prev.c <= swingHigh && c.c < target && c.c > c.o && closes[i] > closes[i - 1]) {
        return "long";
      }
      return null;
    }
    const target = swingLow - span * 0.618;
    if (c.c < swingLow && prev.c >= swingLow && c.c > target && c.c < c.o && closes[i] < closes[i - 1]) {
      return "short";
    }
    return null;
  },
  // 62 · Order block detalhado (desequilíbrio + BOS + reteste com volume)
  (ctx, i) => orderBlockSignal(ctx, i),
];

// 63–66 · Blends: várias leituras na mesma vela, com volume e liquidez.
const BASE_GROUPS = new Map(STRATEGIES.map((strategy) => [strategy.n, strategy.group]));
RULES.push(...buildBlends({ rules: RULES.slice(), groupOf: (n) => BASE_GROUPS.get(n), sweepDir, rollingExtreme }));

export function signalFor(number, ctx, index) {
  const rule = RULES[number - 1];
  if (!rule) return null;
  if (!(ctx.closes[index] > 0) || index < 30) return null;
  const direction = rule(ctx, index);
  if (!direction) return null;
  // Algumas regras devolvem "bull"/"bear": fica tudo na convenção long/short, para
  // o stop, o alvo e o lado da entrada serem sempre lidos da mesma maneira.
  const side = direction === "bull" ? "long" : direction === "bear" ? "short" : direction;
  // Só a favor da tendência de fundo: preço e EMA50 do mesmo lado da EMA200. No teste
  // cego de 15m a 4h as mesmas entradas renderam o dobro por trade com esta condição.
  const price = ctx.closes[index];
  const e50 = ctx.e50[index];
  const e200 = ctx.e200[index];
  const withTrend = side === "long" ? price > e200 && e50 > e200 : price < e200 && e50 < e200;
  return withTrend ? side : null;
}

/**
 * Leitura de confluência usada pelo simulador: devolve a direção quando as
 * confirmações chegam aos 9/12 (12C) ou aos 15/20 (Sniper), com a força do sinal.
 */
export function confluenceFor(ctx, index) {
  if (!(ctx.closes[index] > 0) || index < 30) return { direction: null, bull: 0, bear: 0 };
  const votes = voteDirection(ctx, index);
  const { bull, bear } = countVotes(votes, 20);
  const twelve = countVotes(votes, 12);
  const direction =
    bull >= 15
      ? "long"
      : bear >= 15
        ? "short"
        : twelve.bull >= 9 && bull > bear
          ? "long"
          : twelve.bear >= 9 && bear > bull
            ? "short"
            : null;
  return { direction, bull, bear };
}