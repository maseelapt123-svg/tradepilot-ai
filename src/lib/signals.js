import {
  atr,
  closeList,
  detectPatterns,
  emaLast,
  lastCandle,
  liquidityZones,
  orderBlocks,
  rsi,
  sma,
  swingLevels,
  trendOf,
  vwap,
} from "@/lib/indicators";

/**
 * Motor de sinais: cada verificação devolve "bull", "bear" ou "neutral".
 * As 12 primeiras formam a estratégia 12 Confirmações, as 20 o Sniper 20.
 */
export function buildSignal(asset, tfs) {
  const { entry, htf, daily } = tfs;
  const price = lastCandle(entry).c;
  const closes = closeList(entry);
  const e20 = emaLast(closes, 20);
  const e50 = emaLast(closes, 50);
  const e20Prev = emaLast(closes.slice(0, -3), 20);
  const mean20 = sma(closes, 20);
  const vwapValue = vwap(entry.slice(-80));
  const rsiValue = rsi(closes, 14);
  const atrValue = atr(entry, 14) || price * 0.005;
  const atrPrev = atr(entry.slice(0, -20), 14) || atrValue;
  const levels = swingLevels(entry);
  const patterns = detectPatterns(entry);
  const blocks = orderBlocks(entry);
  const liquidity = liquidityZones(entry);
  const trendEntry = trendOf(entry);
  const trendHtf = trendOf(htf);
  const trendDaily = trendOf(daily);
  const last = lastCandle(entry);
  const avgVolume = entry.slice(-20).reduce((sum, c) => sum + (c.v || 0), 0) / 20;
  const candleRange = Math.max(last.h - last.l, 1e-9);
  const closePosition = (last.c - last.l) / candleRange;

  const flip = (dir) => (dir === "up" ? "bull" : dir === "down" ? "bear" : "neutral");
  const bullBlock = blocks.find((b) => b.type === "bull" && price >= b.low * 0.995 && price <= b.high * 1.012);
  const bearBlock = blocks.find((b) => b.type === "bear" && price <= b.high * 1.005 && price >= b.low * 0.988);
  const nearestPattern = patterns.find((p) => p.dir !== "neutral") || patterns[0];
  const support = levels.supports[0];
  const resistance = levels.resistances[0];

  const checks = [
    {
      key: "structure",
      label: "Estrutura de mercado",
      verdict: flip(trendEntry),
      detail: trendEntry === "up" ? "Máximas e mínimas crescentes" : trendEntry === "down" ? "Máximas e mínimas decrescentes" : "Sem estrutura definida",
    },
    {
      key: "htf",
      label: "Timeframe maior alinhado",
      verdict: flip(trendHtf),
      detail: `Tendência ${trendHtf === "up" ? "de alta" : trendHtf === "down" ? "de baixa" : "lateral"} no timeframe superior`,
    },
    {
      key: "daily",
      label: "Viés diário",
      verdict: flip(trendDaily),
      detail: `Diário em ${trendDaily === "up" ? "alta" : trendDaily === "down" ? "baixa" : "lateralização"}`,
    },
    { key: "ema", label: "EMA 20 vs EMA 50", verdict: e20 > e50 ? "bull" : e20 < e50 ? "bear" : "neutral", detail: "Empilhamento de médias" },
    { key: "vwap", label: "Preço vs VWAP", verdict: price > vwapValue ? "bull" : "bear", detail: `VWAP em ${vwapValue.toFixed(asset.digits)}` },
    {
      key: "rsi",
      label: "RSI acima de 50",
      verdict: rsiValue > 52 ? "bull" : rsiValue < 48 ? "bear" : "neutral",
      detail: `RSI ${rsiValue.toFixed(0)}`,
    },
    {
      key: "momentum",
      label: "Momento das últimas 5 velas",
      verdict: price > closes[closes.length - 6] ? "bull" : "bear",
      detail: "Aceleração do preço",
    },
    {
      key: "orderblock",
      label: "Order block a favor",
      verdict: bullBlock ? "bull" : bearBlock ? "bear" : "neutral",
      detail: bullBlock ? "Order block de compra por baixo" : bearBlock ? "Order block de venda por cima" : "Sem order block próximo",
    },
    {
      key: "sweep",
      label: "Varredura de liquidez",
      verdict:
        liquidity.below.length && last.l <= liquidity.below[0].price && last.c > liquidity.below[0].price
          ? "bull"
          : liquidity.above.length && last.h >= liquidity.above[0].price && last.c < liquidity.above[0].price
            ? "bear"
            : "neutral",
      detail: "Stop hunt sobre mínimos/máximos iguais",
    },
    {
      key: "pattern",
      label: "Padrão de velas",
      verdict: nearestPattern ? nearestPattern.dir : "neutral",
      detail: nearestPattern ? nearestPattern.label : "Sem padrão relevante",
    },
    {
      key: "volume",
      label: "Volume acima da média",
      verdict: (last.v || 0) > avgVolume * 1.05 ? (last.c >= last.o ? "bull" : "bear") : "neutral",
      detail: "Confirmação por volume",
    },
    {
      key: "level",
      label: "Zona técnica próxima",
      verdict:
        support && Math.abs(price - support.price) < atrValue * 0.8
          ? "bull"
          : resistance && Math.abs(resistance.price - price) < atrValue * 0.8
            ? "bear"
            : "neutral",
      detail: support ? `Suporte ${support.price.toFixed(asset.digits)}` : "Sem suporte próximo",
    },
    { key: "ema_slope", label: "EMA 20 a inclinar", verdict: e20 > e20Prev ? "bull" : "bear", detail: "Direção da média rápida" },
    {
      key: "atr",
      label: "Volatilidade a expandir",
      verdict: atrValue > atrPrev ? flip(trendEntry) : "neutral",
      detail: "ATR em expansão",
    },
    {
      key: "close_range",
      label: "Fecho no terço forte da vela",
      verdict: closePosition > 0.66 ? "bull" : closePosition < 0.34 ? "bear" : "neutral",
      detail: "Pressão compradora/vendedora na vela atual",
    },
    {
      key: "fvg",
      label: "Imbalance (FVG)",
      verdict: patterns.some((p) => p.key === "fvg_bull") ? "bull" : patterns.some((p) => p.key === "fvg_bear") ? "bear" : "neutral",
      detail: "Fair value gap na estrutura",
    },
    {
      key: "rsi_zone",
      label: "RSI em zona ideal",
      verdict: rsiValue > 50 && rsiValue < 70 ? "bull" : rsiValue < 50 && rsiValue > 30 ? "bear" : "neutral",
      detail: `RSI ${rsiValue.toFixed(0)}`,
    },
    { key: "mean", label: "Preço acima da média 20", verdict: price > mean20 ? "bull" : "bear", detail: "Referência de médio prazo" },
    {
      key: "not_stretched",
      label: "Entrada não esticada",
      verdict: Math.abs(price - vwapValue) < atrValue * 1.6 ? (price > vwapValue ? "bull" : "bear") : "neutral",
      detail: "Distância controlada à VWAP",
    },
    {
      key: "room",
      label: "Espaço até o próximo nível",
      verdict:
        resistance && resistance.price - price > atrValue * 1.5
          ? "bull"
          : support && price - support.price > atrValue * 1.5
            ? "bear"
            : "neutral",
      detail: resistance ? `Resistência ${resistance.price.toFixed(asset.digits)}` : "Sem resistência próxima",
    },
  ];

  const weight = (check) => (check.key === "htf" || check.key === "daily" ? 2 : 1);
  const bias = checks.reduce((sum, check) => sum + (check.verdict === "bull" ? weight(check) : check.verdict === "bear" ? -weight(check) : 0), 0);
  const direction = bias >= 4 ? "long" : bias <= -4 ? "short" : "neutral";
  const side = direction === "long" ? "bull" : direction === "short" ? "bear" : null;

  const twelveList = checks.slice(0, 12).map((check) => ({ ...check, ok: check.verdict === side }));
  const allList = checks.map((check) => ({ ...check, ok: check.verdict === side }));
  const twelve = side ? twelveList.filter((c) => c.ok).length : Math.max(
    checks.slice(0, 12).filter((c) => c.verdict === "bull").length,
    checks.slice(0, 12).filter((c) => c.verdict === "bear").length,
  );
  const sniper = side ? allList.filter((c) => c.ok).length : Math.max(
    checks.filter((c) => c.verdict === "bull").length,
    checks.filter((c) => c.verdict === "bear").length,
  );

  // Cripto oscila muito mais: um stop a 0.8 ATR em 1h cai no primeiro recuo. O mínimo
  // passa a 1.6 ATR e o lote encolhe sozinho, porque o risco continua a ser o mesmo.
  const stopAtr = asset.market === "cripto" ? 1.6 : 0.8;
  let stopLoss = null;
  let takeProfit = null;
  if (direction === "long") {
    stopLoss = Math.min(support ? support.price - atrValue * 0.2 : price - atrValue * 1.5, price - atrValue * stopAtr);
    const target = resistance && resistance.price > price + atrValue ? resistance.price : price + atrValue * 2.6;
    takeProfit = Math.max(target, price + (price - stopLoss) * 1.8);
  } else if (direction === "short") {
    stopLoss = Math.max(resistance ? resistance.price + atrValue * 0.2 : price + atrValue * 1.5, price + atrValue * stopAtr);
    const target = support && support.price < price - atrValue ? support.price : price - atrValue * 2.6;
    takeProfit = Math.min(target, price - (stopLoss - price) * 1.8);
  }

  const risk = stopLoss ? Math.abs(price - stopLoss) : atrValue;
  const reward = takeProfit ? Math.abs(takeProfit - price) : atrValue * 2;
  const strategy = sniper >= 15 ? "Sniper 20" : twelve >= 9 ? "12 Confirmações" : direction !== "neutral" ? "Smart Money" : "Observação";

  return {
    symbol: asset.symbol,
    name: asset.name,
    market: asset.market,
    digits: asset.digits,
    direction,
    bias,
    twelve,
    sniper,
    strategy,
    price,
    entry: direction === "neutral" ? null : price,
    stop_loss: stopLoss,
    take_profit: takeProfit,
    rr: risk ? Number((reward / risk).toFixed(2)) : 0,
    atr: atrValue,
    vwap: vwapValue,
    rsi: rsiValue,
    structure: { entry: trendEntry, htf: trendHtf, daily: trendDaily },
    confirmations: twelveList,
    checks: allList,
    levels,
    patterns,
    orderBlocks: blocks,
    liquidity,
    updated_at: new Date().toISOString(),
  };
}

export const STRUCTURE_LABELS = { up: "Alta", down: "Baixa", range: "Lateral" };