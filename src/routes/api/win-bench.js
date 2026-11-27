import { createFileRoute } from "@tanstack/react-router";
import { MARKETS } from "@/lib/markets";
import { STRATEGIES, OPTIMIZER } from "@/lib/strategies";
import { loadCandles, mapLimit } from "@/lib/market-data.server";
import { buildContext, confluenceFor, signalFor } from "@/lib/optimizer-rules.server";
import { MIN_STOP_PCT } from "@/lib/plan-scan.server";

// Bancada temporária: imita a escolha do otimizador nos primeiros 75% de cada série
// (escolha dos alvos + validação) e mede o resultado nos últimos 25%, que nada viu.
const SPREAD_PCT = { forex: 0.00012, metais: 0.0002, indices: 0.00015, cripto: 0.0004, acoes: 0.0004 };
const MAX_HOLD = 50;
const SKIP = new Set([28, 29, 38]);

function run(candles, atrValues, signals, cfg, market, useCost, cb) {
  let cursor = 0;
  while (cursor < signals.length) {
    const [i, dir] = signals[cursor];
    const entry = candles[i].c;
    const atr = atrValues[i] > 0 ? atrValues[i] : entry * 0.005;
    const risk = Math.max(atr * cfg.stop, entry * (MIN_STOP_PCT[market] ?? 0.0015));
    const long = dir === "long";
    const stop = long ? entry - risk : entry + risk;
    const target = long ? entry + risk * cfg.rr : entry - risk * cfg.rr;
    let exit = null;
    let exitIndex = Math.min(candles.length - 1, i + MAX_HOLD);
    for (let k = i + 1; k < candles.length && k <= i + MAX_HOLD; k += 1) {
      const bar = candles[k];
      if (long ? bar.l <= stop : bar.h >= stop) {
        exit = stop;
        exitIndex = k;
        break;
      }
      if (long ? bar.h >= target : bar.l <= target) {
        exit = target;
        exitIndex = k;
        break;
      }
    }
    if (exit == null) exit = candles[exitIndex].c;
    let r = (long ? exit - entry : entry - exit) / risk;
    if (useCost) r -= (entry * (SPREAD_PCT[market] ?? 0.0002)) / risk;
    cb(r, i);
    cursor += 1;
    while (cursor < signals.length && signals[cursor][0] <= exitIndex) cursor += 1;
  }
}

const blank = () => ({ t: 0, w: 0, r: 0 });
const add = (row, r) => {
  row.t += 1;
  if (r > 0) row.w += 1;
  row.r += r;
};
const merge = (into, row) => {
  into.t += row.t;
  into.w += row.w;
  into.r += row.r;
};
const pct = (row) => (row.t ? (row.w / row.t) * 100 : 0);
const fmt = (row) => `${row.t}t ${pct(row).toFixed(1)}% ${row.t ? (row.r / row.t).toFixed(3) : 0}R net ${row.r.toFixed(0)}`;

export const Route = createFileRoute("/api/win-bench")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const started = Date.now();
        const url = new URL(request.url);
        const q = (key, fallback) => url.searchParams.get(key) ?? fallback;
        const list = (key, fallback) => q(key, fallback).split(",");
        const tfs = list("tf", OPTIMIZER.timeframes.join(","));
        const stops = list("stops", "0.75,1,1.5,2,2.5,3,3.5").map(Number);
        const rrs = list("rrs", "0.5,0.75,1,1.25,1.5,2").map(Number);
        const minVotes = Number(q("votes", 0));
        const useCost = q("cost", "1") !== "0";
        const minWin = Number(q("win", 60));
        const valWin = Number(q("vwin", 58));
        const minCell = Number(q("mint", 4));
        const minGroup = Number(q("ming", 20));
        const minVal = Number(q("minv", 8));
        const perTf = q("pertf", "1") !== "0";
        const cut = Number(q("cut", 0.75));
        const byMk = q("bymk", "0") !== "0";
        const trend = q("trend", "0") !== "0";
        const byMarketVal = new Map();
        const configs = stops.flatMap((stop) => rrs.map((rr) => ({ stop, rr })));

        const pairs = MARKETS.flatMap((asset) => tfs.map((timeframe) => ({ asset, timeframe })));
        const loaded = await mapLimit(pairs, 12, async ({ asset, timeframe }) => {
          try {
            const { candles, live } = await loadCandles(asset, timeframe);
            if (!live || !candles || candles.length < 80) return null;
            const s2 = Math.floor(candles.length * cut);
            return { asset, timeframe, candles, ctx: buildContext(candles), s1: Math.floor(s2 * 0.7), s2 };
          } catch {
            return null;
          }
        });
        const datasets = loaded.filter(Boolean);
        const tfIndexes = new Map();
        datasets.forEach((dataset, index) => {
          const group = tfIndexes.get(dataset.timeframe) ?? [];
          group.push(index);
          tfIndexes.set(dataset.timeframe, group);
        });
        const groups = perTf ? [...tfIndexes] : [["todos", datasets.map((_, index) => index)]];

        const total = { a: blank(), b: blank(), c: blank(), entries: 0, cells: 0 };
        const raw = { c: blank(), entries: 0 };
        const byTf = new Map();
        const byMarket = new Map();
        const byStrategy = [];

        for (const strategy of STRATEGIES) {
          if (SKIP.has(strategy.n)) continue;
          const signalsBy = datasets.map((dataset) => {
            const signals = [];
            for (let i = 30; i < dataset.candles.length; i += 1) {
              const direction = signalFor(strategy.n, dataset.ctx, i);
              if (!direction) continue;
              if (trend) {
                const { e50, e200, adx } = dataset.ctx;
                if (!(adx[i] > 20) || (direction === "long" ? e50[i] <= e200[i] : e50[i] >= e200[i])) continue;
              }
              if (minVotes > 0) {
                const { bull, bear } = confluenceFor(dataset.ctx, i);
                if ((direction === "long" ? bull : bear) < minVotes) continue;
              }
              signals.push([i, direction]);
            }
            return signals;
          });

          // stats[config][dataset] = { a, b, c }
          const stats = configs.map((cfg) =>
            datasets.map((dataset, index) => {
              const cell = { a: blank(), b: blank(), c: blank() };
              run(dataset.candles, dataset.ctx.atrValues, signalsBy[index], cfg, dataset.asset.market, useCost, (r, i) => {
                add(i >= dataset.s2 ? cell.c : i >= dataset.s1 ? cell.b : cell.a, r);
              });
              return cell;
            }),
          );

          const sum = { n: strategy.n, name: strategy.name, a: blank(), b: blank(), c: blank(), entries: 0, cfgs: [] };
          for (const [tf, indexes] of groups) {
            let best = null;
            configs.forEach((cfg, ci) => {
              const a = blank();
              const cells = [];
              indexes.forEach((index) => {
                const cell = stats[ci][index];
                if (cell.a.t >= minCell && pct(cell.a) >= minWin && cell.a.r > 0) {
                  merge(a, cell.a);
                  cells.push(index);
                }
              });
              if (a.t >= minGroup && (!best || a.r > best.a.r)) best = { cfg, ci, a, cells };
            });
            if (!best) continue;

            // Validação por timeframe (com pertf=0 o grupo é dividido aqui por timeframe).
            const parts = new Map();
            best.cells.forEach((index) => {
              const key = byMk ? `${datasets[index].timeframe}|${datasets[index].asset.market}` : datasets[index].timeframe;
              const part = parts.get(key) ?? { a: blank(), b: blank(), c: blank(), cells: [] };
              const cell = stats[best.ci][index];
              merge(part.a, cell.a);
              merge(part.b, cell.b);
              merge(part.c, cell.c);
              part.cells.push(index);
              parts.set(key, part);
            });
            parts.forEach((part, key) => {
              raw.entries += 1;
              merge(raw.c, part.c);
              if (part.b.t < minVal || pct(part.b) < valWin || part.b.r <= 0) return;
              merge(sum.a, part.a);
              merge(sum.b, part.b);
              merge(sum.c, part.c);
              sum.entries += 1;
              sum.cfgs.push(`${key}:${best.cfg.stop}×/${best.cfg.rr}`);
              total.cells += part.cells.length;
              const tfKey = key.split("|")[0];
              const tfRow = byTf.get(tfKey) ?? blank();
              merge(tfRow, part.c);
              byTf.set(tfKey, tfRow);
              part.cells.forEach((index) => {
                const market = datasets[index].asset.market;
                const mkRow = byMarket.get(market) ?? blank();
                merge(mkRow, stats[best.ci][index].c);
                byMarket.set(market, mkRow);
                const valRow = byMarketVal.get(market) ?? blank();
                merge(valRow, stats[best.ci][index].b);
                byMarketVal.set(market, valRow);
              });
            });
          }
          if (sum.entries) {
            merge(total.a, sum.a);
            merge(total.b, sum.b);
            merge(total.c, sum.c);
            total.entries += sum.entries;
            byStrategy.push(sum);
          }
        }

        byStrategy.sort((x, y) => y.a.r + y.b.r - (x.a.r + x.b.r));
        return Response.json({
          ms: Date.now() - started,
          datasets: datasets.length,
          params: { minVotes, useCost, minWin, valWin, minCell, minGroup, perTf, cut, configs: configs.length },
          semValidacao: `${raw.entries} entradas · teste ${fmt(raw.c)}`,
          total: {
            entradas: total.entries,
            alvos: total.cells,
            escolha: fmt(total.a),
            validacao: fmt(total.b),
            teste: fmt(total.c),
          },
          byTf: [...byTf].map(([tf, row]) => `${tf}: ${fmt(row)}`),
          byMarket: [...byMarket].map(([market, row]) => `${market}: val ${fmt(byMarketVal.get(market))} | teste ${fmt(row)}`),
          top: byStrategy
            .slice(0, Number(q("top", 12)))
            .map((row) => `${row.n} ${row.name} [${row.entries}] esc+val ${fmt({ t: row.a.t + row.b.t, w: row.a.w + row.b.w, r: row.a.r + row.b.r })} | teste ${fmt(row.c)}`),
        });
      },
    },
  },
});