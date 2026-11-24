import { MARKETS } from "@/lib/markets";
import { OPTIMIZER, STRATEGIES } from "@/lib/strategies";
import { loadCandles } from "@/lib/market-data.server";
import { buildContext, signalFor } from "@/lib/optimizer-rules.server";
import { patternsAt } from "@/lib/indicators";

/**
 * Otimizador: testa todas as estratégias do catálogo em cada par e timeframe, com
 * as grelhas de stop (× ATR) e R:R, e guarda a melhor combinação de cada setup,
 * mais os pares e timeframes onde essa combinação deu lucro. Risco fixo de 1% do
 * capital por trade, como nos robôs.
 *
 * Depois de escolher a configuração, cada trade dessa configuração é relido para
 * saber que padrões de vela havia na entrada e em que condições o mercado estava.
 * Os padrões que dão lucro passam a ser preferidos pelos robôs, os que dão perdas
 * ficam de fora, e as condições das entradas perdedoras ficam no registo como o
 * "porquê" de cada perda.
 */

const TIMEFRAMES = OPTIMIZER.timeframes;
const RISK_PCT = 1;
const MIN_TRADES = 8;
const MIN_PAIR_TRADES = 4;
// Amostra mínima para se acreditar num padrão ou numa condição de mercado.
const MIN_PATTERN_TRADES = 8;
const MIN_REASON_TRADES = 10;
const MAX_HOLD = 50;
const WARMUP = 30;
const CONCURRENCY = 12;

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

// Um "bucket" por (setup, config): estatísticas globais e uma linha por série
// (par × timeframe), para depois se escolher onde a setup dá lucro.
function emptyBucket() {
  return { trades: 0, wins: 0, netR: 0, rows: new Map(), bySymbol: new Map() };
}

function pushTrade(bucket, index, symbol, r) {
  const value = Number.isFinite(r) ? Math.max(Math.min(r, 20), -1.05) : 0;
  bucket.trades += 1;
  if (value > 0) bucket.wins += 1;
  bucket.netR += value;

  const row = bucket.rows.get(index) ?? { trades: 0, wins: 0, netR: 0 };
  row.trades += 1;
  if (value > 0) row.wins += 1;
  row.netR += value;
  bucket.rows.set(index, row);

  const symbolRow = bucket.bySymbol.get(symbol) ?? { trades: 0, netR: 0 };
  symbolRow.trades += 1;
  symbolRow.netR += value;
  bucket.bySymbol.set(symbol, symbolRow);
}

// `signals` é a lista de [índice, direção] onde a estratégia dispara — evita
// varrer todas as velas outra vez por cada combinação de stop/R:R.
// `onTrade` recebe o R do trade e o contexto da entrada (índice, direção, saída).
function simulate(candles, atrValues, signals, config, onTrade) {
  let cursor = 0;
  while (cursor < signals.length) {
    const [i, direction] = signals[cursor];
    const entry = candles[i].c;
    const atr = Number.isNaN(atrValues[i]) || !atrValues[i] ? entry * 0.005 : atrValues[i];
    const risk = atr * config.stopAtr;
    if (!(risk > 0)) {
      cursor += 1;
      continue;
    }
    const stop = direction === "long" ? entry - risk : entry + risk;
    const target = direction === "long" ? entry + risk * config.rr : entry - risk * config.rr;

    let exitPrice = null;
    let exitIndex = Math.min(candles.length - 1, i + MAX_HOLD);
    let exitKind = "tempo";
    for (let k = i + 1; k < candles.length && k <= i + MAX_HOLD; k += 1) {
      const bar = candles[k];
      if (direction === "long") {
        if (bar.l <= stop) {
          exitPrice = stop;
          exitIndex = k;
          exitKind = "stop";
          break;
        }
        if (bar.h >= target) {
          exitPrice = target;
          exitIndex = k;
          exitKind = "alvo";
          break;
        }
      } else {
        if (bar.h >= stop) {
          exitPrice = stop;
          exitIndex = k;
          exitKind = "stop";
          break;
        }
        if (bar.l <= target) {
          exitPrice = target;
          exitIndex = k;
          exitKind = "alvo";
          break;
        }
      }
    }
    if (exitPrice == null) exitPrice = candles[exitIndex].c;

    const r = direction === "long" ? (exitPrice - entry) / risk : (entry - exitPrice) / risk;
    onTrade(r, { index: i, direction, exitIndex, exitKind });
    cursor += 1;
    while (cursor < signals.length && signals[cursor][0] <= exitIndex) cursor += 1;
  }
}

// O resultado é medido por R por trade (expectância) e pela soma linear dos R,
// nunca por juro composto: com milhares de trades o composto explode e a setup
// que dispara mais vezes parece milhões de vezes melhor do que realmente é.
function summarize(bucket) {
  const { trades } = bucket;
  return {
    trades,
    winRate: trades ? Number(((bucket.wins / trades) * 100).toFixed(1)) : 0,
    netPct: Number((bucket.netR * RISK_PCT).toFixed(1)),
    expectancy: trades ? Number((bucket.netR / trades).toFixed(3)) : 0,
  };
}

function bestPair(bucket) {
  let best = null;
  bucket.bySymbol.forEach((row, symbol) => {
    if (!best || row.netR > best.netR) best = { symbol, netR: row.netR };
  });
  return best?.symbol ?? "—";
}

// O que a configuração realmente rende: só as séries onde deu lucro são usadas
// pelos robôs e pelo simulador, por isso o lucro é composto apenas sobre elas.
function usedProfit(bucket, datasets) {
  let netR = 0;
  let trades = 0;
  let used = 0;
  bucket.rows.forEach((row, index) => {
    const dataset = datasets[index];
    if (!dataset || row.trades < MIN_PAIR_TRADES) return;
    if (row.netR <= 0) return;
    netR += row.netR;
    trades += row.trades;
    used += 1;
  });
  return {
    netPct: Number((netR * RISK_PCT).toFixed(1)),
    expectancy: trades ? netR / trades : 0,
    targets: used,
  };
}

// Todos os pares · timeframes onde a configuração escolhida deu lucro, do mais
// lucrativo para o menos. Guardados em texto curto ("EURUSD|1h") e comprimidos
// no registo (ver optimizer-format.js).
function profitableTargets(bucket, datasets) {
  const found = [];
  bucket.rows.forEach((row, index) => {
    const dataset = datasets[index];
    if (!dataset || row.trades < MIN_PAIR_TRADES) return;
    if (row.netR <= 0) return;
    found.push({ key: `${dataset.asset.symbol}|${dataset.timeframe}`, netR: row.netR });
  });
  found.sort((a, b) => b.netR - a.netR);
  return found.map((item) => item.key);
}

// Condições de mercado na entrada que costumam explicar uma perda: entrar contra
// a tendência, comprar em extremo de RSI, com volatilidade a contrair, sem volume,
// longe da VWAP, contra o momentum, com stop demasiado apertado ou na sessão morta.
function marketTags(ctx, index, direction, config, timeframe) {
  const tags = [];
  const long = direction === "long";
  const price = ctx.closes[index];
  const atr = ctx.atrValues[index] || 0;
  const rsi = ctx.rsi[index];

  if (Number.isFinite(ctx.e200[index]) && (long ? price < ctx.e200[index] : price > ctx.e200[index])) {
    tags.push("Contra a EMA200");
  }
  if (Number.isFinite(ctx.e50[index]) && (long ? price < ctx.e50[index] : price > ctx.e50[index])) {
    tags.push("Contra a EMA50");
  }
  if (Number.isFinite(rsi) && (long ? rsi > 70 : rsi < 30)) tags.push("RSI em extremo contra");
  if (atr > 0 && ctx.atrValues[index - 20] > 0 && atr < ctx.atrValues[index - 20] * 0.8) {
    tags.push("Volatilidade a contrair");
  }
  if (ctx.sma20Volume[index] > 0 && (ctx.vols[index] || 0) < ctx.sma20Volume[index] * 0.7) {
    tags.push("Volume abaixo da média");
  }
  if (atr > 0 && Number.isFinite(ctx.vwap[index]) && Math.abs(price - ctx.vwap[index]) > atr * 2) {
    tags.push("Entrada longe da VWAP");
  }
  if (ctx.closes[index - 5] > 0 && (long ? price < ctx.closes[index - 5] : price > ctx.closes[index - 5])) {
    tags.push("Contra o momentum de 5 velas");
  }
  if (config.stopAtr <= 1.5) tags.push("Stop apertado (1–1,5× ATR)");
  if (timeframe !== "1d" && timeframe !== "1w" && ctx.hours[index] < 7) {
    tags.push("Sessão asiática (pouca liquidez)");
  }
  return tags;
}

// O que havia na entrada: os padrões de vela (as mesmas etiquetas que os robôs
// recebem) e as condições de mercado. Só contam os padrões a favor da direção da
// entrada ou sem direção própria (doji, inside bar) — um padrão contrário não diz
// nada sobre o acerto daquele lado.
function entryContext(dataset, index, direction, config) {
  const labels = patternsAt(dataset.candles, index)
    .filter((pattern) => pattern.dir === direction || pattern.dir === "neutral")
    .map((pattern) => pattern.label);
  const tags = marketTags(dataset.ctx, index, direction, config, dataset.timeframe);
  if (!labels.length) tags.push("Sem padrão de vela a favor");
  return { labels, tags };
}

function addTag(map, label, r) {
  const item = map.get(label) ?? { trades: 0, wins: 0, netR: 0 };
  item.trades += 1;
  if (r > 0) item.wins += 1;
  item.netR += r;
  map.set(label, item);
}

function tagRows(map, min) {
  return [...map]
    .filter(([, item]) => item.trades >= min)
    .map(([label, item]) => ({
      label,
      trades: item.trades,
      winRate: Number(((item.wins / item.trades) * 100).toFixed(1)),
      netPct: Number((item.netR * RISK_PCT).toFixed(1)),
      expectancy: Number((item.netR / item.trades).toFixed(3)),
    }));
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
  const loadMs = Date.now() - started;

  const patternStats = new Map();
  const reasonStats = new Map();
  const combos = [];
  const results = [];

  for (const strategy of STRATEGIES) {
    const buckets = CONFIGS.map(() => emptyBucket());
    const signalsByDataset = [];

    datasets.forEach((dataset, index) => {
      const { candles, ctx, asset } = dataset;
      const signals = [];
      for (let i = WARMUP; i < candles.length; i += 1) {
        const direction = signalFor(strategy.n, ctx, i);
        if (direction) signals.push([i, direction]);
      }
      signalsByDataset[index] = signals;
      CONFIGS.forEach((config, configIndex) => {
        simulate(candles, ctx.atrValues, signals, config, (r) =>
          pushTrade(buckets[configIndex], index, asset.symbol, r),
        );
      });
    });

    let chosen = null;
    CONFIGS.forEach((config, configIndex) => {
      const bucket = buckets[configIndex];
      if (!bucket || !bucket.trades) return;
      const stats = summarize(bucket);
      const profit = usedProfit(bucket, datasets);
      const candidate = { config, configIndex, stats, profit, trades: bucket.trades, bucket };
      if (!chosen) {
        chosen = candidate;
        return;
      }
      const chosenValid = chosen.trades >= MIN_TRADES;
      const candidateValid = bucket.trades >= MIN_TRADES;
      if (candidateValid && !chosenValid) chosen = candidate;
      else if (candidateValid === chosenValid && profit.expectancy > chosen.profit.expectancy) chosen = candidate;
      else if (!candidateValid && !chosenValid && bucket.trades > chosen.trades) chosen = candidate;
    });

    if (!chosen) {
      results.push({
        n: strategy.n,
        name: strategy.name,
        trades: 0,
        winRate: 0,
        netPct: 0,
        config: "sem amostra",
        configIndex: -1,
        pair: "—",
        targets: [],
        target_count: 0,
        approved: false,
      });
      continue;
    }

    // Releitura da configuração escolhida: ganhos e perdas do mesmo setup, para se
    // ver o que distingue as entradas que ganham das que perdem. É esta comparação
    // que diz que padrões e condições vale a pena procurar (e quais evitar).
    datasets.forEach((dataset, index) => {
      const signals = signalsByDataset[index];
      const row = chosen.bucket.rows.get(index);
      if (!signals || !signals.length || !row || row.trades < MIN_PAIR_TRADES) return;
      simulate(dataset.candles, dataset.ctx.atrValues, signals, chosen.config, (r, meta) => {
        const { labels, tags } = entryContext(dataset, meta.index, meta.direction, chosen.config);
        labels.forEach((label) => addTag(patternStats, label, r));
        tags.forEach((tag) => addTag(reasonStats, tag, r));
      });
    });
    signalsByDataset.length = 0;

    const targets = profitableTargets(chosen.bucket, datasets);
    chosen.bucket.rows.forEach((row, index) => {
      const dataset = datasets[index];
      if (!dataset || row.trades < MIN_PAIR_TRADES) return;
      if (row.netR <= 0) return;
      combos.push({
        n: strategy.n,
        name: strategy.name,
        symbol: dataset.asset.symbol,
        timeframe: dataset.timeframe,
        trades: row.trades,
        winRate: Number(((row.wins / row.trades) * 100).toFixed(1)),
        netPct: Number((row.netR * RISK_PCT).toFixed(1)),
        config: `${chosen.config.stopAtr}× ATR · R:R ${chosen.config.rr}`,
      });
    });

    results.push({
      n: strategy.n,
      name: strategy.name,
      ...chosen.stats,
      config: `${chosen.config.stopAtr}× ATR · R:R ${chosen.config.rr}`,
      configIndex: chosen.configIndex,
      usedPct: chosen.profit.netPct,
      pair: targets[0] ? targets[0].replace("|", " · ") : bestPair(chosen.bucket),
      targets,
      target_count: targets.length,
      approved:
        chosen.trades >= MIN_TRADES &&
        chosen.stats.netPct > 0 &&
        ((chosen.stats.winRate > 55 && chosen.stats.netPct >= 6) || chosen.stats.netPct > 25),
    });
  }

  const ranked = results.sort((a, b) => {
    if (a.approved !== b.approved) return a.approved ? -1 : 1;
    return (b.expectancy ?? 0) - (a.expectancy ?? 0) || (b.netPct ?? 0) - (a.netPct ?? 0);
  });

  const patterns = tagRows(patternStats, MIN_PATTERN_TRADES)
    .filter((row) => row.netPct > 0)
    .sort((a, b) => b.expectancy - a.expectancy)
    .slice(0, 8);
  const weakPatterns = tagRows(patternStats, MIN_PATTERN_TRADES)
    .filter((row) => row.netPct < 0)
    .sort((a, b) => a.netPct - b.netPct)
    .slice(0, 8);
  const reasons = tagRows(reasonStats, MIN_REASON_TRADES)
    .filter((row) => row.netPct < 0)
    .sort((a, b) => a.netPct - b.netPct)
    .slice(0, 8);

  const approvedList = ranked.filter((item) => item.approved);
  const top = approvedList[0] ?? ranked[0];
  combos.sort((a, b) => b.netPct - a.netPct);
  const topCombos = combos.slice(0, 12);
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
    symbols: [...new Set(datasets.map((dataset) => dataset.asset.symbol))],
    timeframes: TIMEFRAMES,
    combos: topCombos,
    combos_total: combos.length,
    best_combo: topCombos[0] ?? null,
    patterns,
    weakPatterns,
    reasons,
    duration_ms: Date.now() - started,
    load_ms: loadMs,
    results: ranked,
  };
}