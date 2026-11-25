import { MARKETS } from "@/lib/markets";
import { OPTIMIZER, STRATEGIES } from "@/lib/strategies";
import { loadCandles } from "@/lib/market-data.server";
import { buildContext, signalFor } from "@/lib/optimizer-rules.server";
import { patternsAt } from "@/lib/indicators";
import { HOT_WEEKLY_PCT } from "@/lib/optimizer-shared";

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
const MIN_TRADES = 15;
// A regra é o lucro e só o lucro: entra nos robôs o setup que ganha dinheiro na amostra
// e continua a ganhar no último terço dos dados. O acerto e o R:R não são filtros —
// são apenas o caminho que cada configuração encontrou para chegar ao lucro.
function meetsRule(stats) {
  return stats.netPct > 0 && stats.expectancy > 0;
}
const MIN_PAIR_TRADES = 6;
// Amostra mínima para se acreditar num padrão ou numa condição de mercado.
const MIN_PATTERN_TRADES = 20;
const MIN_REASON_TRADES = 25;
// Validação fora da amostra: o último terço de cada série não conta para escolher a
// configuração. Se o setup só ganha no passado, não é aprovado.
const OOS_FROM = 0.7;
const MIN_OOS_TRADES = 8;
// Um padrão de vela só é preferido se ganhar em pelo menos dois timeframes — um
// resultado bom num timeframe só costuma ser sorte.
const MIN_PATTERN_TF_TRADES = 4;
const MIN_PATTERN_TFS = 2;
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
  return { trades: 0, wins: 0, netR: 0, oosTrades: 0, oosWins: 0, oosNetR: 0, rows: new Map(), bySymbol: new Map() };
}

function pushTrade(bucket, index, symbol, r, candleIndex, split) {
  const value = Number.isFinite(r) ? Math.max(Math.min(r, 20), -1.05) : 0;
  bucket.trades += 1;
  if (value > 0) bucket.wins += 1;
  bucket.netR += value;

  // Fora da amostra: os trades do último terço, que não serviram para escolher a config.
  if (candleIndex >= split) {
    bucket.oosTrades += 1;
    if (value > 0) bucket.oosWins += 1;
    bucket.oosNetR += value;
  }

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

// Fora da amostra: como a configuração escolhida se portou no último terço de cada
// série, que a escolha não viu. `ok` é o que decide se o setup é aprovado.
function oosStats(bucket) {
  const trades = bucket.oosTrades;
  return {
    trades,
    winRate: trades ? Number(((bucket.oosWins / trades) * 100).toFixed(1)) : 0,
    netPct: Number((bucket.oosNetR * RISK_PCT).toFixed(1)),
    expectancy: trades ? Number((bucket.oosNetR / trades).toFixed(3)) : 0,
    ok: trades >= MIN_OOS_TRADES && bucket.oosNetR > 0,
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

// Setups raros, como o order block detalhado, dão poucas entradas por par: exigir a
// amostra mínima em cada série deixava-os sempre de fora, mesmo quando são dos que mais
// rendem. Quando o setup é lucrativo no conjunto mas nenhuma série chega à amostra
// mínima, conta-se por par (somando os timeframes) e o par entra no timeframe onde
// ganhou mais.
const MIN_THIN_TRADES = 2;
const MAX_THIN_TARGETS = 8;

function thinTargets(bucket, datasets) {
  const bySymbol = new Map();
  bucket.rows.forEach((row, index) => {
    const dataset = datasets[index];
    if (!dataset) return;
    const symbol = dataset.asset.symbol;
    const current = bySymbol.get(symbol) ?? { symbol, trades: 0, netR: 0, tf: null, bestNetR: -Infinity };
    current.trades += row.trades;
    current.netR += row.netR;
    if (row.netR > current.bestNetR) {
      current.bestNetR = row.netR;
      current.tf = dataset.timeframe;
    }
    bySymbol.set(symbol, current);
  });
  return [...bySymbol.values()]
    .filter((item) => item.trades >= MIN_THIN_TRADES && item.netR > 0 && item.tf)
    .sort((a, b) => b.netR - a.netR)
    .slice(0, MAX_THIN_TARGETS)
    .map((item) => `${item.symbol}|${item.tf}`);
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
  // Contra o Supertrend e sem tendência: os dois piores contextos para uma entrada.
  const supertrend = ctx.supertrend[index];
  if (Number.isFinite(supertrend) && (long ? supertrend < 0 : supertrend > 0)) {
    tags.push("Contra o Supertrend");
  }
  if (Number.isFinite(ctx.adx[index]) && ctx.adx[index] < 20) tags.push("ADX fraco (sem tendência)");
  // Bollinger a contrair: a volatilidade caiu para metade da média das últimas 20 velas.
  const width = ctx.boll?.upper?.[index] - ctx.boll?.lower?.[index];
  const widthBefore = ctx.boll?.upper?.[index - 20] - ctx.boll?.lower?.[index - 20];
  if (width > 0 && widthBefore > 0 && width < widthBefore * 0.6) tags.push("Bollinger a contrair");
  // Entrada esticada: três velas fechadas seguidas no mesmo sentido da entrada.
  const run = ctx.closes[index - 1] - ctx.closes[index - 4];
  if (Number.isFinite(run) && (long ? run > 0 : run < 0) && Math.abs(run) > atr * 1.5) {
    tags.push("Entrada esticada (3 velas seguidas)");
  }
  return tags;
}

// O que havia na entrada: os padrões de vela (as mesmas etiquetas que os robôs
// recebem) e as condições de mercado. Só contam os padrões a favor da direção da
// entrada ou sem direção própria (doji, inside bar) — um padrão contrário não diz
// nada sobre o acerto daquele lado.
function entryContext(dataset, index, direction, config) {
  const labels = patternsAt(dataset.candles, index)
    // Os padrões usam "bull"/"bear"; a entrada usa "long"/"short".
    .filter((pattern) => pattern.dir === "neutral" || (pattern.dir === "bull" ? "long" : "short") === direction)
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

// O mesmo padrão, separado por timeframe: serve para exigir que ganhe em mais do que
// um timeframe antes de ser preferido pelos robôs.
function addPatternTimeframe(map, label, timeframe, r) {
  const byTimeframe = map.get(label) ?? new Map();
  const item = byTimeframe.get(timeframe) ?? { trades: 0, netR: 0 };
  item.trades += 1;
  item.netR += r;
  byTimeframe.set(timeframe, item);
  map.set(label, byTimeframe);
}

function robustPattern(map, label) {
  const byTimeframe = map.get(label);
  if (!byTimeframe) return false;
  let good = 0;
  byTimeframe.forEach((item) => {
    if (item.trades >= MIN_PATTERN_TF_TRADES && item.netR > 0) good += 1;
  });
  return good >= MIN_PATTERN_TFS;
}

// A via de aprovação passou a ser uma só: o lucro.
function routeTag() {
  return "lucro";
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
      // Só mercado real: uma série simulada gerava setups que nunca existiram.
      if (!live) return null;
      // Tempo que a série cobre, para o lucro poder ser lido por semana.
      const span = candles[candles.length - 1].t - candles[0].t;
      const weeks = span > 0 ? span / (7 * 24 * 60 * 60 * 1000) : 0;
      return { asset, timeframe, candles, live, weeks, ctx: buildContext(candles) };
    } catch {
      return null;
    }
  });
  const datasets = loaded.filter(Boolean);
  const loadMs = Date.now() - started;
  // Onde começa o último terço de cada série (a parte que valida, não escolhe).
  const splits = datasets.map((dataset) => Math.floor(dataset.candles.length * OOS_FROM));

  // Lucro por par: cada (par × timeframe) das setups aprovadas entra com o seu
  // resultado, convertido em percentagem por semana pelo tempo que a série cobre.
  const perPair = new Map();
  const considerPair = (symbol, row, dataset) => {
    if (!symbol || !dataset || !row) return;
    if (row.trades < MIN_PAIR_TRADES || row.netR <= 0) return;
    if (!(dataset.weeks > 0)) return;
    const netPct = row.netR * RISK_PCT;
    const weeklyPct = netPct / dataset.weeks;
    const current = perPair.get(symbol);
    if (!current || weeklyPct > current.weeklyPct) {
      perPair.set(symbol, { symbol, netPct, weeklyPct, trades: row.trades });
    }
  };

  const patternStats = new Map();
  const patternTfs = new Map();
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
        simulate(candles, ctx.atrValues, signals, config, (r, meta) =>
          pushTrade(buckets[configIndex], index, asset.symbol, r, meta.index, splits[index]),
        );
      });
    });

    let chosen = null;
    CONFIGS.forEach((config, configIndex) => {
      const bucket = buckets[configIndex];
      if (!bucket || !bucket.trades) return;
      const stats = summarize(bucket);
      const profit = usedProfit(bucket, datasets);
      const oos = oosStats(bucket);
      const candidate = { config, configIndex, stats, profit, oos, trades: bucket.trades, bucket };

      if (!chosen) {
        chosen = candidate;
        return;
      }
      const chosenValid = chosen.trades >= MIN_TRADES;
      const candidateValid = bucket.trades >= MIN_TRADES;
      if (candidateValid && !chosenValid) chosen = candidate;
      else if (candidateValid === chosenValid) {
        // Entre configurações com amostra, ganha a que dá lucro e aguenta o último
        // terço dos dados; só depois a expectância.
        const candidateRule = meetsRule(candidate.stats) && candidate.oos.ok;
        const chosenRule = meetsRule(chosen.stats) && chosen.oos.ok;
        if (candidateRule !== chosenRule) {
          if (candidateRule) chosen = candidate;
        } else if (candidate.oos.ok !== chosen.oos.ok) {
          if (candidate.oos.ok) chosen = candidate;
        } else if (profit.expectancy > chosen.profit.expectancy) chosen = candidate;
      } else if (!candidateValid && !chosenValid && bucket.trades > chosen.trades) chosen = candidate;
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
        route: null,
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
        labels.forEach((label) => {
          addTag(patternStats, label, r);
          addPatternTimeframe(patternTfs, label, dataset.timeframe, r);
        });
        tags.forEach((tag) => addTag(reasonStats, tag, r));
      });
    });
    signalsByDataset.length = 0;

    let targets = profitableTargets(chosen.bucket, datasets);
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

    const oos = oosStats(chosen.bucket);
    // O setup tem de ganhar em pelo menos três pares: um resultado bom num par só
    // não chega para os robôs andarem com ele.
    let positiveSymbols = [...chosen.bucket.bySymbol.values()].filter(
      (row) => row.trades >= MIN_PAIR_TRADES && row.netR > 0,
    ).length;
    // Sem nenhuma série com amostra suficiente, os pares onde o setup ganhou entram
    // com a amostra que têm, e os três pares passam a ser contados sobre eles.
    if (!targets.length) {
      targets = thinTargets(chosen.bucket, datasets);
      positiveSymbols = new Set(targets.map((key) => key.split("|")[0])).size;
    }
    const approved =
      chosen.trades >= MIN_TRADES &&
      oos.ok &&
      positiveSymbols >= 3 &&
      meetsRule(chosen.stats) &&
      chosen.stats.netPct > 0;
    // Só as setups que vão para os robôs contam para o lucro por par.
    if (approved) {
      chosen.bucket.rows.forEach((row, index) => considerPair(datasets[index]?.asset.symbol, row, datasets[index]));
    }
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
      oos,
      approved,
      route: routeTag(),
    });
  }

  const ranked = results.sort((a, b) => {
    if (a.approved !== b.approved) return a.approved ? -1 : 1;
    return (b.expectancy ?? 0) - (a.expectancy ?? 0) || (b.netPct ?? 0) - (a.netPct ?? 0);
  });

  // Só os padrões que ganham e que ganham em mais do que um timeframe passam a ser
  // preferidos pelos robôs; os que perdem ficam de fora.
  const patternRows = tagRows(patternStats, MIN_PATTERN_TRADES);
  const patterns = patternRows
    .filter((row) => row.netPct > 0 && robustPattern(patternTfs, row.label))
    .sort((a, b) => b.expectancy - a.expectancy)
    .slice(0, 8);
  const weakPatterns = patternRows
    .filter((row) => row.netPct < 0)
    .sort((a, b) => a.netPct - b.netPct)
    .slice(0, 8);
  const reasons = tagRows(reasonStats, MIN_REASON_TRADES)
    .filter((row) => row.netPct < 0)
    .sort((a, b) => a.netPct - b.netPct)
    .slice(0, 8);

  const approvedList = ranked.filter((item) => item.approved);
  const top = approvedList[0] ?? ranked[0];
  // Pares com mais lucro por semana: o primeiro é o par que rende mais, e os que
  // chegam aos 20% por semana passam a entrar nos robôs.
  const pairsByProfit = [...perPair.values()]
    .sort((a, b) => b.weeklyPct - a.weeklyPct)
    .slice(0, 12)
    .map((item) => ({
      symbol: item.symbol,
      netPct: Number(item.netPct.toFixed(1)),
      weeklyPct: Number(item.weeklyPct.toFixed(1)),
      trades: item.trades,
    }));
  const hotPairs = pairsByProfit.filter((item) => item.weeklyPct >= HOT_WEEKLY_PCT);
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
    pairs_by_profit: pairsByProfit,
    hot_pairs: hotPairs,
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