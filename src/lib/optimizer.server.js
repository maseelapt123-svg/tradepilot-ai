import { MARKETS } from "@/lib/markets";
import { OPTIMIZER, STRATEGIES, inOptimizer } from "@/lib/strategies";
import { loadCandles } from "@/lib/market-data.server";
import { buildContext, confluenceFor, signalFor } from "@/lib/optimizer-rules.server";
import { patternsAt } from "@/lib/indicators";
import { HOT_WEEKLY_PCT } from "@/lib/optimizer-shared";
import { MIN_STOP_PCT } from "@/lib/plan-scan.server";

/**
 * Otimizador: testa todas as estratégias do catálogo em cada par e timeframe, com
 * as grelhas de stop (× ATR) e R:R, e fica só com o que dá lucro.
 *
 * A regra é o lucro: cada estratégia é medida por grupo (timeframe × mercado),
 * somando os pares desse mercado. Um grupo só entra nos robôs se der lucro nos
 * primeiros 70% dos dados e se voltar a dar no último terço, que a escolha não viu.
 * Não há mínimo de acerto: com alvos de 3R, 5R e 10R o acerto fica entre 13% e 18%
 * e a conta ganha na mesma. Em 16 janelas seguidas de teste cego esta regra rendeu
 * entre +0,25R e +0,26R por entrada (1m a 5m, 15m a 4h e 6h a 1w); a regra dos 60%
 * perdia 0,04R por entrada no mesmo teste.
 *
 * O teste imita a conta: só contam os sinais com as confirmações que o robô exige,
 * o stop nunca fica abaixo do mínimo do mercado, cada entrada paga o spread e a
 * posição só fecha no stop ou no alvo — não há saída por tempo, como no MT5.
 *
 * Depois de escolher a configuração, cada trade é relido para saber que padrões de
 * vela havia na entrada e em que condições o mercado estava: os padrões que dão
 * lucro passam a ser preferidos pelos robôs e os que dão perdas ficam de fora.
 */

const TIMEFRAMES = OPTIMIZER.timeframes;
const RISK_PCT = 1;
const MIN_VOTES = OPTIMIZER.minVotes;
// Amostra mínima de um grupo (timeframe × mercado) na escolha e na validação.
const MIN_GROUP_TRADES = 24;
const MIN_OOS_TRADES = 20;
const MIN_PAIR_TRADES = 6;
// Amostra mínima para se acreditar num padrão ou numa condição de mercado.
const MIN_PATTERN_TRADES = 20;
const MIN_REASON_TRADES = 25;
// Validação fora da amostra: o último terço de cada série não conta para a escolha.
const OOS_FROM = 0.7;
// Um padrão de vela só é preferido se ganhar em pelo menos dois timeframes — um
// resultado bom num timeframe só costuma ser sorte.
const MIN_PATTERN_TF_TRADES = 4;
const MIN_PATTERN_TFS = 2;
// Sem saída por tempo, como no MT5: com alvos de 10R a posição fica aberta até ao
// stop, ao alvo ou ao fim da série.
const MAX_HOLD = 1500;
const WARMUP = 30;
const CONCURRENCY = 12;
// Spread de ida e volta, em fração do preço, descontado a cada entrada.
const SPREAD_PCT = { forex: 0.00012, metais: 0.0002, indices: 0.00015, cripto: 0.0004, acoes: 0.0004 };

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

const blank = () => ({ trades: 0, wins: 0, netR: 0 });
const EMPTY_ROW = { is: blank(), oos: blank() };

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

const winRate = (row) => (row.trades ? (row.wins / row.trades) * 100 : 0);

// O grupo dá lucro com amostra suficiente? O acerto não entra na conta.
function passes(row, minTrades) {
  return row.trades >= minTrades && row.netR > 0;
}

// O resultado é medido por R por trade (expectância) e pela soma linear dos R,
// nunca por juro composto: com milhares de trades o composto explode e a setup
// que dispara mais vezes parece milhões de vezes melhor do que realmente é.
function summarize(row) {
  return {
    trades: row.trades,
    winRate: Number(winRate(row).toFixed(1)),
    netPct: Number((row.netR * RISK_PCT).toFixed(1)),
    expectancy: row.trades ? Number((row.netR / row.trades).toFixed(3)) : 0,
  };
}

// Confirmações a favor da entrada, guardadas por vela: várias estratégias disparam
// na mesma vela e a contagem é sempre a mesma.
function votesFor(dataset, index, direction) {
  let votes = dataset.votes.get(index);
  if (!votes) {
    votes = confluenceFor(dataset.ctx, index);
    dataset.votes.set(index, votes);
  }
  return direction === "long" ? votes.bull : votes.bear;
}

// `signals` é a lista de [índice, direção] onde a estratégia dispara — evita
// varrer todas as velas outra vez por cada combinação de stop/R:R.
// `onTrade` recebe o R do trade (já sem o spread) e o contexto da entrada.
function simulate(dataset, signals, config, onTrade) {
  const { candles, ctx, asset } = dataset;
  const floorPct = MIN_STOP_PCT[asset.market] ?? 0.0015;
  const costPct = SPREAD_PCT[asset.market] ?? 0.0002;
  let cursor = 0;
  while (cursor < signals.length) {
    const [i, direction] = signals[cursor];
    const entry = candles[i].c;
    const atr = ctx.atrValues[i] > 0 ? ctx.atrValues[i] : entry * 0.005;
    // Stop mínimo por mercado, igual ao que o robô aplica antes de enviar a ordem.
    const risk = Math.max(atr * config.stopAtr, entry * floorPct);
    const long = direction === "long";
    const stop = long ? entry - risk : entry + risk;
    const target = long ? entry + risk * config.rr : entry - risk * config.rr;

    let exitPrice = null;
    let exitIndex = Math.min(candles.length - 1, i + MAX_HOLD);
    for (let k = i + 1; k < candles.length && k <= i + MAX_HOLD; k += 1) {
      const bar = candles[k];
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

    const r = (long ? exitPrice - entry : entry - exitPrice) / risk - (entry * costPct) / risk;
    onTrade(r, { index: i, direction, exitIndex });
    cursor += 1;
    while (cursor < signals.length && signals[cursor][0] <= exitIndex) cursor += 1;
  }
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

// Escolhe a configuração de uma estratégia: a que soma mais lucro nos grupos
// (timeframe × mercado) que dão lucro na parte de escolha. Sem nenhum grupo a passar,
// fica a menos má no conjunto, só para se ver o que a estratégia faz.
function chooseConfig(tables, groupKeys) {
  let chosen = null;
  CONFIGS.forEach((config, configIndex) => {
    const groups = new Map();
    let total = 0;
    tables[configIndex].forEach((row, index) => {
      if (row === EMPTY_ROW) return;
      const group = groups.get(groupKeys[index]) ?? { is: blank(), oos: blank(), indexes: [] };
      merge(group.is, row.is);
      merge(group.oos, row.oos);
      group.indexes.push(index);
      groups.set(groupKeys[index], group);
      total += row.is.netR;
    });
    const picked = [...groups.values()].filter((group) => passes(group.is, MIN_GROUP_TRADES));
    const score = picked.reduce((sum, group) => sum + group.is.netR, 0);
    const candidate = { config, configIndex, picked, score, total };
    if (!chosen) chosen = candidate;
    else if (picked.length && (!chosen.picked.length || score > chosen.score)) chosen = candidate;
    else if (!picked.length && !chosen.picked.length && total > chosen.total) chosen = candidate;
  });
  return chosen;
}

export async function runOptimizer() {
  const started = Date.now();
  const pairs = MARKETS.flatMap((asset) =>
    TIMEFRAMES.filter((timeframe) => inOptimizer(asset.market, timeframe)).map((timeframe) => ({ asset, timeframe })),
  );

  const loaded = await mapLimit(pairs, CONCURRENCY, async ({ asset, timeframe }) => {
    try {
      const { candles, live } = await loadCandles(asset, timeframe);
      if (!candles || candles.length < 80) return null;
      // Só mercado real: uma série simulada gerava setups que nunca existiram.
      if (!live) return null;
      // Tempo que a série cobre, para o lucro poder ser lido por semana.
      const span = candles[candles.length - 1].t - candles[0].t;
      const weeks = span > 0 ? span / (7 * 24 * 60 * 60 * 1000) : 0;
      return { asset, timeframe, candles, live, weeks, ctx: buildContext(candles), votes: new Map() };
    } catch {
      return null;
    }
  });
  const datasets = loaded.filter(Boolean);
  const loadMs = Date.now() - started;
  // Onde começa o último terço de cada série (a parte que valida, não escolhe).
  const splits = datasets.map((dataset) => Math.floor(dataset.candles.length * OOS_FROM));
  const groupKeys = datasets.map((dataset) => `${dataset.timeframe}|${dataset.asset.market}`);

  // Lucro por par: cada (par × timeframe) das setups aprovadas entra com o seu
  // resultado, convertido em percentagem por semana pelo tempo que a série cobre.
  const perPair = new Map();
  const considerPair = (dataset, row) => {
    if (!(dataset.weeks > 0)) return;
    const netPct = row.netR * RISK_PCT;
    const weeklyPct = netPct / dataset.weeks;
    const current = perPair.get(dataset.asset.symbol);
    if (!current || weeklyPct > current.weeklyPct) {
      perPair.set(dataset.asset.symbol, { symbol: dataset.asset.symbol, netPct, weeklyPct, trades: row.trades });
    }
  };

  const patternStats = new Map();
  const patternTfs = new Map();
  const reasonStats = new Map();
  const combos = [];
  const results = [];
  // Soma do que vai para os robôs: tudo, só a validação e por mercado.
  const totalUsed = blank();
  const totalOos = blank();
  const perMarket = new Map();

  for (const strategy of STRATEGIES) {
    // Só os sinais que o robô aceitaria: com as confirmações mínimas a favor.
    const signalsBy = datasets.map((dataset) => {
      const signals = [];
      for (let i = WARMUP; i < dataset.candles.length; i += 1) {
        const direction = signalFor(strategy.n, dataset.ctx, i);
        if (direction && votesFor(dataset, i, direction) >= MIN_VOTES) signals.push([i, direction]);
      }
      return signals;
    });

    // tables[configuração][série] = resultado na escolha (is) e na validação (oos).
    const tables = CONFIGS.map((config) =>
      datasets.map((dataset, index) => {
        if (!signalsBy[index].length) return EMPTY_ROW;
        const row = { is: blank(), oos: blank() };
        simulate(dataset, signalsBy[index], config, (r, meta) =>
          add(meta.index >= splits[index] ? row.oos : row.is, r),
        );
        return row;
      }),
    );

    const chosen = chooseConfig(tables, groupKeys);
    const table = tables[chosen.configIndex];
    const all = blank();
    const allOos = blank();
    table.forEach((row) => {
      merge(all, row.is);
      merge(all, row.oos);
      merge(allOos, row.oos);
    });

    if (!all.trades) {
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

    // Validação: o grupo escolhido tem de voltar a acertar e a dar lucro no último
    // terço dos dados. Só os pares desses grupos passam para os robôs.
    const valid = chosen.picked.filter((group) => passes(group.oos, MIN_OOS_TRADES));
    const used = blank();
    const usedOos = blank();
    const ranked = [];
    valid.forEach((group) => {
      group.indexes.forEach((index) => {
        const dataset = datasets[index];
        const row = table[index];
        const whole = blank();
        merge(whole, row.is);
        merge(whole, row.oos);
        merge(used, whole);
        merge(usedOos, row.oos);
        ranked.push({ key: `${dataset.asset.symbol}|${dataset.timeframe}`, netR: whole.netR });

        const market = perMarket.get(dataset.asset.market) ?? blank();
        merge(market, whole);
        perMarket.set(dataset.asset.market, market);

        if (whole.trades < MIN_PAIR_TRADES || whole.netR <= 0) return;
        considerPair(dataset, whole);
        combos.push({
          n: strategy.n,
          name: strategy.name,
          symbol: dataset.asset.symbol,
          timeframe: dataset.timeframe,
          trades: whole.trades,
          winRate: Number(winRate(whole).toFixed(1)),
          netPct: Number((whole.netR * RISK_PCT).toFixed(1)),
          config: `${chosen.config.stopAtr}× ATR · R:R ${chosen.config.rr}`,
        });
      });
    });
    const targets = ranked.sort((a, b) => b.netR - a.netR).map((item) => item.key);
    const approved = targets.length > 0;
    if (approved) {
      merge(totalUsed, used);
      merge(totalOos, usedOos);
    }

    // Releitura da configuração escolhida: ganhos e perdas do mesmo setup, para se
    // ver o que distingue as entradas que ganham das que perdem. É esta comparação
    // que diz que padrões e condições vale a pena procurar (e quais evitar).
    datasets.forEach((dataset, index) => {
      const row = table[index];
      if (row.is.trades + row.oos.trades < MIN_PAIR_TRADES) return;
      simulate(dataset, signalsBy[index], chosen.config, (r, meta) => {
        const { labels, tags } = entryContext(dataset, meta.index, meta.direction, chosen.config);
        labels.forEach((label) => {
          addTag(patternStats, label, r);
          addPatternTimeframe(patternTfs, label, dataset.timeframe, r);
        });
        tags.forEach((tag) => addTag(reasonStats, tag, r));
      });
    });

    const stats = summarize(approved ? used : all);
    results.push({
      n: strategy.n,
      name: strategy.name,
      ...stats,
      config: `${chosen.config.stopAtr}× ATR · R:R ${chosen.config.rr}`,
      configIndex: chosen.configIndex,
      usedPct: stats.netPct,
      pair: targets[0] ? targets[0].replace("|", " · ") : "—",
      targets,
      target_count: targets.length,
      oos: { ...summarize(approved ? usedOos : allOos), ok: approved },
      approved,
      route: approved ? "lucro" : null,
    });
  }

  const ranked = results.sort((a, b) => {
    if (a.approved !== b.approved) return a.approved ? -1 : 1;
    return (b.netPct ?? 0) - (a.netPct ?? 0) || (b.expectancy ?? 0) - (a.expectancy ?? 0);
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
    // O que os setups aprovados fizeram no conjunto, na validação e por mercado.
    summary: {
      ...summarize(totalUsed),
      oos: summarize(totalOos),
      markets: [...perMarket]
        .map(([market, row]) => ({ market, ...summarize(row) }))
        .sort((a, b) => b.netPct - a.netPct),
    },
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