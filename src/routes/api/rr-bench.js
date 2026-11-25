import { createFileRoute } from "@tanstack/react-router";
import { requireUserRoute } from "@/lib/auth-middleware";
import { MARKETS } from "@/lib/markets";
import { loadCandles, mapLimit } from "@/lib/market-data.server";
import { buildContext, confluenceFor, signalFor } from "@/lib/optimizer-rules.server";

/**
 * Bancada de teste dos alvos: para cada sinal de cada setup, mede quanto rendia
 * sair a 1R, 1,5R, 2R, 3R, 4R e 6R com o mesmo stop, e separa os sinais que passam
 * o filtro de confirmações dos restantes. Serve para escolher o alvo com números
 * reais em vez de opinião.
 */

const RRS = [1, 1.5, 2, 3, 4, 6];
const HOLD = { "5m": 60, "15m": 30, "1h": 18 };
const STOP_ATR = 1.5;
const WARMUP = 30;

function outcome(candles, i, long, entry, risk, rr, hold) {
  const target = long ? entry + risk * rr : entry - risk * rr;
  const stop = long ? entry - risk : entry + risk;
  const limit = Math.min(candles.length - 1, i + hold);
  let mfe = 0;
  for (let k = i + 1; k <= limit; k += 1) {
    const bar = candles[k];
    const favourable = long ? (bar.h - entry) / risk : (entry - bar.l) / risk;
    if (favourable > mfe) mfe = favourable;
    if (long ? bar.l <= stop : bar.h >= stop) return { r: -1, mfe };
    if (long ? bar.h >= target : bar.l <= target) return { r: rr, mfe };
  }
  const close = candles[limit].c;
  return { r: (long ? close - entry : entry - close) / risk, mfe };
}

function emptyRow() {
  return { n: 0, wins: 0, sumR: 0, mfe: 0, reached: 0 };
}

function add(row, r, mfe) {
  row.n += 1;
  row.sumR += r;
  row.mfe += mfe;
  if (r > 0) row.wins += 1;
  if (mfe >= 1.5) row.reached += 1;
}

function show(row) {
  return {
    n: row.n,
    win: row.n ? Math.round((100 * row.wins) / row.n) : 0,
    avgR: row.n ? Number((row.sumR / row.n).toFixed(3)) : 0,
    reach15: row.n ? Math.round((100 * row.reached) / row.n) : 0,
    avgMfe: row.n ? Number((row.mfe / row.n).toFixed(2)) : 0,
  };
}

export const Route = createFileRoute("/api/rr-bench")({
  server: {
    middleware: [requireUserRoute],
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const timeframe = url.searchParams.get("tf") ?? "1h";
        const limit = Math.min(Number(url.searchParams.get("n")) || 24, 40);
        const market = url.searchParams.get("market");
        const hold = HOLD[timeframe] ?? 24;
        const universe = market ? MARKETS.filter((asset) => asset.market === market) : MARKETS;
        const step = Math.max(1, Math.ceil(universe.length / limit));
        const assets = universe.filter((_, index) => index % step === 0);

        const loaded = await mapLimit(assets, 6, async (asset) => {
          try {
            const { candles, live } = await loadCandles(asset, timeframe);
            if (!candles || candles.length < 80) return null;
            return { asset, candles, live, ctx: buildContext(candles) };
          } catch {
            return null;
          }
        });

        const all = new Map();
        const strong = new Map();
        const byMarket = new Map();
        RRS.forEach((rr) => {
          all.set(rr, emptyRow());
          strong.set(rr, emptyRow());
        });
        let signals = 0;

        loaded.filter(Boolean).forEach(({ asset, candles, ctx }) => {
          const market = byMarket.get(asset.market) ?? { n: 0, sumR: new Map() };
          for (let i = WARMUP; i < candles.length - 2; i += 1) {
            const atr = ctx.atrValues[i];
            if (!(atr > 0)) continue;
            const entry = candles[i].c;
            const risk = atr * STOP_ATR;
            if (!(risk > 0)) continue;

            for (let n = 1; n <= 58; n += 1) {
              const direction = signalFor(n, ctx, i);
              if (!direction) continue;
              const long = direction === "long";
              const conf = confluenceFor(ctx, i);
              const passes = conf.direction === direction;
              signals += 1;
              for (const rr of RRS) {
                const { r, mfe } = outcome(candles, i, long, entry, risk, rr, hold);
                add(all.get(rr), r, mfe);
                if (passes) add(strong.get(rr), r, mfe);
                const row = market.sumR.get(rr) ?? emptyRow();
                add(row, r, mfe);
                market.sumR.set(rr, row);
              }
            }
          }
          market.n += 1;
          byMarket.set(asset.market, market);
        });

        const table = (map) =>
          Object.fromEntries(RRS.map((rr) => [String(rr), show(map.get(rr))]));

        return Response.json({
          timeframe,
          hold,
          symbols: loaded.filter(Boolean).length,
          signals,
          all: table(all),
          filtered: table(strong),
          markets: Object.fromEntries(
            [...byMarket.entries()].map(([market, row]) => [
              market,
              Object.fromEntries(RRS.map((rr) => [String(rr), show(row.sumR.get(rr) ?? emptyRow())])),
            ]),
          ),
        });
      },
    },
  },
});