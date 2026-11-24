import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireUser } from "@/lib/auth-middleware";
import { MARKETS, getMarket } from "@/lib/markets";
import { loadCandles, loadQuotes, loadQuoteMap, loadSignalBundle, mapLimit } from "@/lib/market-data.server";
import { detectPatterns, trendOf } from "@/lib/indicators";
import { runOptimizer } from "@/lib/optimizer.server";
import { decodeResults } from "@/lib/optimizer-format";
import { buildSetupPatch, persistOptimizerRun } from "@/lib/optimizer-shared";
import { runRobotCycle } from "@/lib/robot-cycle.server";
import {
  MAX_RISK_PCT,
  STARTING_BALANCE,
  ensurePortfolio,
  ensureRobots,
  loadPortfolioView,
  sizeByRisk,
} from "@/lib/portfolio.server";

const TIMEFRAME = z.enum(["1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "6h", "1d", "1w"]);

function dayKey() {
  return new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Lisbon" });
}

function signalSnapshot(bundles) {
  return bundles
    .filter(Boolean)
    .map(
      (b) =>
        `${b.asset.symbol} (${b.asset.name}): preço ${b.signal.price} | viés ${b.signal.direction} | 12C ${b.signal.twelve}/12 | Sniper ${b.signal.sniper}/20 | estrutura diária ${b.signal.structure.daily} | RSI ${b.signal.rsi.toFixed(0)}`,
    )
    .join("\n");
}

export const getQuotes = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async () => loadQuotes());

export const getAssetBundle = createServerFn({ method: "GET" })
  .validator(z.object({ symbol: z.string().min(1).max(16), timeframe: TIMEFRAME.optional() }))
  .middleware([requireUser])
  .handler(async ({ data }) => {
    const asset = getMarket(data.symbol);
    if (!asset) throw Object.assign(new Error("Ativo desconhecido"), { status: 404 });
    return loadSignalBundle(asset, data.timeframe ?? "1h");
  });

export const getSignalFeed = createServerFn({ method: "GET" })
  .validator(z.object({ market: z.string().max(12).optional(), timeframe: TIMEFRAME.optional() }))
  .middleware([requireUser])
  .handler(async ({ data }) => {
    const market = data?.market && data.market !== "all" ? data.market : null;
    const timeframe = data?.timeframe ?? "1h";
    const assets = MARKETS.filter((asset) => !market || asset.market === market);
    const bundles = await mapLimit(assets, 6, (asset) => loadSignalBundle(asset, timeframe).catch(() => null));
    const found = bundles.filter(Boolean);
    return {
      signals: found.map((b) => b.signal).sort((a, b) => b.sniper - a.sniper),
      live: found.length > 0 && found.every((b) => b.live),
    };
  });

export const getDailyBriefing = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const sdk = context.getBase44();
    const key = dayKey();
    const cached = await sdk.entities.DailyBriefing.filter({ day_key: key });
    if (cached.length) return cached[0];

    const briefingUniverse = ["EURUSD", "GBPUSD", "USDJPY", "XAUUSD", "XAGUSD", "US500", "US100", "GER40", "BTCUSD", "ETHUSD"]
      .map((symbol) => getMarket(symbol))
      .filter(Boolean);
    const bundles = await Promise.all(
      briefingUniverse.map((asset) => loadSignalBundle(asset, "1h").catch(() => null)),
    );

    const result = await sdk.asServiceRole.integrations.Core.InvokeLLM({
      prompt: `És um analista de mercados sénior. Com base no snapshot técnico abaixo (Forex, cripto, índices e ações), escreve o resumo diário de abertura para um trader português.

Snapshot:
${signalSnapshot(bundles)}

Regras:
- Português de Portugal, tom profissional e direto, sem promessas de lucro.
- summary: 3 a 4 frases corridas sobre o que está a acontecer e onde estão as oportunidades e os riscos.
- bias: "comprador", "vendedor" ou "neutro" para o dia.
- highlights: 3 etiquetas curtas, cada uma no formato "ATIVO ↑" ou "ATIVO ↓".`,
      response_json_schema: {
        type: "object",
        properties: {
          summary: { type: "string" },
          bias: { type: "string", enum: ["comprador", "vendedor", "neutro"] },
          highlights: { type: "array", items: { type: "string" } },
        },
        required: ["summary", "bias", "highlights"],
      },
    });

    return sdk.entities.DailyBriefing.create({ day_key: key, ...result });
  });

export const getAssetInsight = createServerFn({ method: "POST" })
  .validator(z.object({ symbol: z.string().min(1).max(16) }))
  .middleware([requireUser])
  .handler(async ({ data, context }) => {
    const sdk = context.getBase44();
    const asset = getMarket(data.symbol);
    if (!asset) throw Object.assign(new Error("Ativo desconhecido"), { status: 404 });

    const key = dayKey();
    const cached = await sdk.entities.AIAnalysis.filter({ symbol: asset.symbol, day_key: key });
    if (cached.length) return cached[0];

    const bundle = await loadSignalBundle(asset, "1h");
    const s = bundle.signal;

    const result = await sdk.asServiceRole.integrations.Core.InvokeLLM({
      prompt: `És um analista de mercado. Analisa ${asset.name} (${asset.symbol}) com base nos dados técnicos atuais.

Preço: ${s.price}
Direção do sinal: ${s.direction}
Confirmações 12C: ${s.twelve}/12 · Sniper 20: ${s.sniper}/20
Estrutura: intraday ${s.structure.entry}, timeframe maior ${s.structure.htf}, diário ${s.structure.daily}
RSI: ${s.rsi.toFixed(1)} · VWAP: ${s.vwap.toFixed(asset.digits)} · ATR: ${s.atr.toFixed(asset.digits)}
Suportes: ${s.levels.supports.map((l) => l.price.toFixed(asset.digits)).join(", ") || "sem suporte próximo"}
Resistências: ${s.levels.resistances.map((l) => l.price.toFixed(asset.digits)).join(", ") || "sem resistência próxima"}
Padrões: ${s.patterns.map((p) => p.label).join(", ") || "nenhum"}
Order blocks: ${s.orderBlocks.map((b) => `${b.type.toUpperCase()} ${b.low.toFixed(asset.digits)}-${b.high.toFixed(asset.digits)}`).join(" | ") || "nenhum"}
Zonas de liquidez: acima ${s.liquidity.above.map((l) => l.price.toFixed(asset.digits)).join(", ") || "—"} · abaixo ${s.liquidity.below.map((l) => l.price.toFixed(asset.digits)).join(", ") || "—"}
Stop sugerido: ${s.stop_loss ? s.stop_loss.toFixed(asset.digits) : "—"} · Alvo: ${s.take_profit ? s.take_profit.toFixed(asset.digits) : "—"}

Escreve em português de Portugal:
- summary: 3 frases com leitura do ativo, cenário provável e o que invalida a ideia.
- bias: "comprador", "vendedor" ou "neutro".
- levels: 2 a 3 frases curtas com os níveis a vigiar.
- risk: uma frase sobre o principal risco.
Sem prometer resultados e sem conselhos fiscais.`,
      response_json_schema: {
        type: "object",
        properties: {
          summary: { type: "string" },
          bias: { type: "string", enum: ["comprador", "vendedor", "neutro"] },
          levels: { type: "array", items: { type: "string" } },
          risk: { type: "string" },
        },
        required: ["summary", "bias", "levels", "risk"],
      },
    });

    return sdk.entities.AIAnalysis.create({
      symbol: asset.symbol,
      timeframe: "1h",
      day_key: key,
      ...result,
    });
  });

export const getPortfolio = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const sdk = context.getBase44();
    const [view, robots, runs] = await Promise.all([
      loadPortfolioView(sdk),
      ensureRobots(sdk),
      sdk.entities.RobotRun.list({ sort: "-ran_at", limit: 8 }).then((page) => page.items ?? []),
    ]);
    return { ...view, robots, runs };
  });

export const openPositionFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      symbol: z.string().min(1).max(16),
      side: z.enum(["long", "short"]),
      size: z.number().positive().max(1_000_000).optional(),
      risk_percent: z.number().min(0.1).max(MAX_RISK_PCT).optional(),
      stop_loss: z.number().positive().optional(),
      take_profit: z.number().positive().optional(),
      robot: z.enum(["robo1", "robo2", "manual"]).optional(),
      strategy: z.string().max(40).optional(),
    }),
  )
  .middleware([requireUser])
  .handler(async ({ data, context }) => {
    const sdk = context.getBase44();
    const asset = getMarket(data.symbol);
    if (!asset) throw Object.assign(new Error("Ativo desconhecido"), { status: 404 });

    const quoteMap = await loadQuoteMap();
    const quote = quoteMap.get(asset.symbol);
    if (!quote) throw new Error("Sem cotação disponível");

    const view = await loadPortfolioView(sdk);
    const price = quote.price;
    const stopLoss = data.stop_loss ?? (data.side === "long" ? price * 0.988 : price * 1.012);
    const size =
      data.size ?? sizeByRisk(view.stats.equity, data.risk_percent ?? 1, price, stopLoss);

    const payload = {
      symbol: asset.symbol,
      name: asset.name,
      market: asset.market,
      side: data.side,
      size: Number(Number(size).toFixed(4)),
      entry_price: Number(price.toFixed(6)),
      stop_loss: Number(stopLoss.toFixed(6)),
      status: "open",
      robot: data.robot ?? "manual",
      strategy: data.strategy ?? "Manual",
      opened_at: new Date().toISOString(),
    };
    if (data.take_profit) payload.take_profit = Number(data.take_profit.toFixed(6));

    return sdk.entities.Position.create(payload);
  });

export const closePositionFn = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().min(1).max(64) }))
  .middleware([requireUser])
  .handler(async ({ data, context }) => {
    const sdk = context.getBase44();
    const position = await sdk.entities.Position.get(data.id);
    if (!position || position.status === "closed") return position;

    const quoteMap = await loadQuoteMap();
    const price = quoteMap.get(position.symbol)?.price ?? position.entry_price;
    const diff = position.side === "short" ? position.entry_price - price : price - position.entry_price;
    const pnl = diff * position.size;

    return sdk.entities.Position.update(data.id, {
      status: "closed",
      exit_price: Number(price.toFixed(6)),
      pnl: Number(pnl.toFixed(2)),
      pnl_pct: Number(((diff / position.entry_price) * 100).toFixed(2)),
      closed_at: new Date().toISOString(),
      closed_reason: "Fecho manual",
    });
  });

export const resetAccountFn = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const sdk = context.getBase44();
    const user = await sdk.auth.me();
    await sdk.entities.Position.deleteMany({ created_by_id: user.id });

    const rows = await sdk.entities.Portfolio.list();
    if (rows.length) {
      await Promise.all(
        rows.map((row) => sdk.entities.Portfolio.update(row.id, { starting_balance: STARTING_BALANCE })),
      );
    } else {
      await ensurePortfolio(sdk);
    }
    return loadPortfolioView(sdk);
  });

export const saveRobotFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      key: z.enum(["robo1", "robo2"]),
      risk_per_trade: z.number().min(0.1).max(MAX_RISK_PCT).optional(),
      max_positions: z.number().min(0).max(50).optional(),
      min_confirmations: z.number().min(1).max(20).optional(),
      entry_timeframe: z.enum(["auto", "5m", "15m", "30m", "1h", "4h"]).optional(),
      use_ai_filter: z.boolean().optional(),
      partial_tp: z.boolean().optional(),
      breakeven: z.boolean().optional(),
      remove_negatives: z.boolean().optional(),
      enabled: z.boolean().optional(),
      pairs: z.array(z.string().max(16)).max(60).optional(),
    }),
  )
  .middleware([requireUser])
  .handler(async ({ data, context }) => {
    const sdk = context.getBase44();
    const robots = await ensureRobots(sdk);
    const robot = robots.find((item) => item.key === data.key);
    const { key, ...patch } = data;
    return sdk.entities.Robot.update(robot.id, patch);
  });

export const runRobotCycleFn = createServerFn({ method: "POST" })
  .validator(z.object({ key: z.enum(["robo1", "robo2"]) }))
  .middleware([requireUser])
  .handler(async ({ data, context }) => runRobotCycle(context.getBase44(), data.key));

export const scanPairsFn = createServerFn({ method: "POST" })
  .validator(z.object({ market: z.enum(["forex", "metais", "indices", "cripto", "acoes"]) }))
  .middleware([requireUser])
  .handler(async ({ data }) => {
    const assets = MARKETS.filter((asset) => asset.market === data.market);
    const bundles = await mapLimit(assets, 6, (asset) => loadSignalBundle(asset, "1h").catch(() => null));
    const results = bundles.filter(Boolean).map((b) => b.signal);
    return { results: results.sort((a, b) => b.sniper - a.sniper), count: results.length };
  });

// Scanner de padrões: lê as velas fechadas de cada ativo do mercado escolhido e
// devolve apenas os que têm padrão, com a direção de cada um.
export const scanPatternsFn = createServerFn({ method: "GET" })
  .validator(z.object({ market: z.string().max(12).optional(), timeframe: TIMEFRAME.optional() }))
  .middleware([requireUser])
  .handler(async ({ data }) => {
    const market = data?.market && data.market !== "all" ? data.market : null;
    const timeframe = data?.timeframe ?? "1h";
    const assets = MARKETS.filter((asset) => !market || asset.market === market);

    const rows = await mapLimit(assets, 6, async (asset) => {
      try {
        const { candles, live } = await loadCandles(asset, timeframe);
        if (!candles || candles.length < 5) return null;
        const patterns = detectPatterns(candles);
        if (!patterns.length) return null;
        return {
          symbol: asset.symbol,
          name: asset.name,
          market: asset.market,
          digits: asset.digits,
          price: candles[candles.length - 1].c,
          trend: trendOf(candles),
          patterns,
          directional: patterns.filter((pattern) => pattern.dir !== "neutral").length,
          live,
        };
      } catch {
        return null;
      }
    });

    const found = rows
      .filter(Boolean)
      .sort(
        (a, b) =>
          b.directional - a.directional ||
          b.patterns.length - a.patterns.length ||
          a.symbol.localeCompare(b.symbol),
      );
    return {
      rows: found,
      scanned: assets.length,
      live: found.length > 0 && found.every((row) => row.live),
    };
  });

function parseRun(row) {
  const parsed = { ...row, ...decodeResults(row.results_json) };
  const results = parsed.results ?? [];
  // Aprovadas: a via escolhida de cada setup mais as segundas vias que também passam a regra.
  const approvedMain = results.filter((item) => item.approved).length;
  const approvedAlt = results.filter((item) => item.alt?.approved).length;
  const approvedDistinct = approvedMain + results.filter((item) => !item.approved && item.alt?.approved).length;
  return { ...parsed, approved: approvedDistinct, approved_main: approvedMain, approved_alt: approvedAlt };
}

// O ecrã só precisa dos números: os alvos ficam guardados e são usados no servidor.
function withoutTargets(run) {
  return { ...run, results: (run.results ?? []).map(({ targets, ...row }) => row) };
}

export const optimizeAllSetupsFn = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const sdk = context.getBase44();
    const run = await runOptimizer();
    const saved = await persistOptimizerRun(sdk, run);
    return { ...withoutTargets(run), id: saved.id };
  });

export const applyBestSetupFn = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const sdk = context.getBase44();
    const rows = await sdk.entities.OptimizerRun.list("-created_date", 1);
    if (!rows.length) throw new Error("Corre o otimizador primeiro");

    const parsed = parseRun(rows[0]);
    const picked = buildSetupPatch(parsed.results ?? [], parsed);
    if (!picked) throw new Error("Sem setup para aplicar");

    const robots = await ensureRobots(sdk);
    await Promise.all(robots.map((robot) => sdk.entities.Robot.update(robot.id, picked.patch)));

    return {
      setup: picked.patch.setup,
      pairs: picked.patch.pairs.length,
      timeframe: picked.timeframe,
      timeframes: picked.timeframes,
      config: picked.patch.setup_config,
      patterns: picked.patterns,
      avoided: picked.avoided,
    };
  });

export const getLastOptimizerRunFn = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const rows = await context.getBase44().entities.OptimizerRun.list("-created_date", 1);
    return rows.length ? withoutTargets(parseRun(rows[0])) : null;
  });