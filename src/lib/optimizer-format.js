import { OPTIMIZER, STRATEGIES } from "@/lib/strategies";

/**
 * Formato compacto do registo do otimizador. Cada setup guarda um mapa de bits
 * sobre a grelha (par × timeframe) onde deu lucro, por isso ficam TODOS os alvos
 * e o registo continua a caber no limite de tamanho da base de dados.
 */

const CONFIGS = OPTIMIZER.stopAtr.flatMap((stopAtr) => OPTIMIZER.rr.map((rr) => ({ stopAtr, rr })));
const NAMES = new Map(STRATEGIES.map((strategy) => [strategy.n, strategy.name]));

function configLabel(index) {
  const config = CONFIGS[index];
  return config ? `${config.stopAtr}× ATR · R:R ${config.rr}` : "sem amostra";
}

function encodeBits(bits) {
  let binary = "";
  for (let i = 0; i < bits.length; i += 1) binary += String.fromCharCode(bits[i]);
  return btoa(binary);
}

function decodeBits(text) {
  const binary = atob(text);
  const bits = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bits[i] = binary.charCodeAt(i);
  return bits;
}

export function encodeResults(
  results,
  { symbols, timeframes, combos, combosTotal, patterns, weakPatterns, reasons },
) {
  const symbolIndex = new Map(symbols.map((symbol, index) => [symbol, index]));
  const timeframeIndex = new Map(timeframes.map((timeframe, index) => [timeframe, index]));
  const size = Math.ceil((symbols.length * timeframes.length) / 8);

  const rows = results.map((row) => {
    const bits = new Uint8Array(size);
    let count = 0;
    (row.targets ?? []).forEach((key) => {
      const [symbol, timeframe] = key.split("|");
      const si = symbolIndex.get(symbol);
      const ti = timeframeIndex.get(timeframe);
      if (si === undefined || ti === undefined) return;
      const index = si * timeframes.length + ti;
      bits[index >> 3] |= 1 << (index & 7);
      count += 1;
    });
    const packed = {
      n: row.n,
      trades: row.trades,
      winRate: row.winRate,
      netPct: row.netPct,
      configIndex: row.configIndex,
      count,
      b: encodeBits(bits),
    };
    if (row.approved) packed.ap = 1;
    // A regra que aprovou o setup: "a" para acerto alto, "l" para lucro alto.
    if (row.route) packed.rt = row.route === "acerto" ? "a" : "l";
    // Fora da amostra: expectância em milésimos de R e acerto no último terço.
    if (row.oos) {
      packed.o = Math.round(row.oos.expectancy * 1000);
      packed.ow = row.oos.winRate;
    }
    // A segunda via do setup (acerto alto ou lucro alto), sem a grelha de alvos.
    if (row.alt) {
      packed.a = {
        c: row.alt.configIndex,
        t: row.alt.trades,
        w: row.alt.winRate,
        p: row.alt.netPct,
        k: row.alt.target_count,
        r: row.alt.route === "acerto" ? "a" : "l",
      };
      if (row.alt.approved) packed.a.ap = 1;
      if (row.alt.oos) {
        packed.a.o = Math.round(row.alt.oos.expectancy * 1000);
        packed.a.ow = row.alt.oos.winRate;
      }
    }
    return packed;
  });

  return JSON.stringify({
    v: 2,
    s: symbols,
    tf: timeframes,
    r: rows,
    top: combos ?? [],
    ct: combosTotal ?? (combos ?? []).length,
    // Padrões de vela que dão lucro, os que dão perdas e as condições das entradas
    // perdedoras — o "porquê" fica guardado com a corrida.
    pat: patterns ?? [],
    weak: weakPatterns ?? [],
    why: reasons ?? [],
  });
}

export function decodeResults(raw) {
  let parsed;
  try {
    parsed = JSON.parse(raw || "[]");
  } catch {
    return { symbols: [], timeframes: [], results: [], combos: [], patterns: [], weakPatterns: [], reasons: [] };
  }
  // Corridas antigas: lista simples de setups com os alvos em texto.
  if (Array.isArray(parsed)) {
    return { symbols: [], timeframes: [], results: parsed, combos: [], patterns: [], weakPatterns: [], reasons: [] };
  }

  const symbols = parsed.s ?? [];
  const timeframes = parsed.tf ?? [];
  const results = (parsed.r ?? []).map((row) => {
    const targets = [];
    if (row.b) {
      const bits = decodeBits(row.b);
      for (let index = 0; index < symbols.length * timeframes.length; index += 1) {
        if (!(bits[index >> 3] & (1 << (index & 7)))) continue;
        targets.push(`${symbols[Math.floor(index / timeframes.length)]}|${timeframes[index % timeframes.length]}`);
      }
    }
    return {
      n: row.n,
      name: NAMES.get(row.n) ?? `Setup ${row.n}`,
      trades: row.trades,
      winRate: row.winRate,
      netPct: row.netPct,
      config: configLabel(row.configIndex),
      configIndex: row.configIndex,
      pair: targets[0] ? targets[0].replace("|", " · ") : "—",
      targets,
      target_count: targets.length,
      approved: !!row.ap,
      route: row.rt === "a" ? "acerto" : row.rt === "l" ? "lucro" : null,
      oos: row.o == null ? null : { expectancy: row.o / 1000, winRate: row.ow ?? 0 },
      alt: row.a
        ? {
            route: row.a.r === "a" ? "acerto" : "lucro",
            config: configLabel(row.a.c),
            configIndex: row.a.c,
            trades: row.a.t,
            winRate: row.a.w,
            netPct: row.a.p,
            target_count: row.a.k ?? 0,
            approved: !!row.a.ap,
            oos: row.a.o == null ? null : { expectancy: row.a.o / 1000, winRate: row.a.ow ?? 0 },
          }
        : null,
    };
  });

  const combos = parsed.top ?? [];
  return {
    symbols,
    timeframes,
    results,
    combos,
    combos_total: parsed.ct ?? combos.length,
    patterns: parsed.pat ?? [],
    weakPatterns: parsed.weak ?? [],
    reasons: parsed.why ?? [],
  };
}