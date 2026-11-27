/**
 * Blends: em vez de uma regra sozinha, cada blend junta várias leituras que têm de
 * coincidir na mesma vela — a ideia da estratégia, a participação (volume) e a
 * liquidez à volta do preço. Disparam muito menos vezes do que as regras soltas,
 * e é esse o objetivo: menos entradas, com mais coisas a favor de cada uma.
 */

// Regras que são um estado e não um acontecimento (ficam verdadeiras dezenas de velas
// seguidas): não contam como voto no consenso, senão havia consenso a toda a hora.
const STATE_RULES = new Set([28, 29, 30, 31]);

/**
 * Participação: volume da vela contra a média das últimas 20. Quando a série não traz
 * volume (forex em algumas fontes), a amplitude da vela contra o ATR faz o mesmo papel.
 */
function participation(ctx, i, factor) {
  const average = ctx.sma20Volume[i];
  if (average > 0) return (ctx.vols[i] || 0) >= average * factor;
  const atr = ctx.atrValues[i];
  return atr > 0 && ctx.highs[i] - ctx.lows[i] >= atr * factor;
}

// Fecho no terço da vela a favor da entrada: quem entrou ficou a mandar.
function closesStrong(ctx, i, long) {
  const range = Math.max(ctx.highs[i] - ctx.lows[i], 1e-9);
  const position = (ctx.closes[i] - ctx.lows[i]) / range;
  return long ? position >= 0.6 : position <= 0.4;
}

export function buildBlends({ rules, groupOf, sweepDir, rollingExtreme }) {
  // Espaço até à liquidez do lado do alvo: sem ele o preço bate logo no topo anterior.
  const room = (ctx, i, long, minAtr) => {
    const atr = ctx.atrValues[i] || 0;
    if (!(atr > 0)) return false;
    const price = ctx.closes[i];
    const pool = long ? rollingExtreme(ctx.highs, i - 1, 20, true) : rollingExtreme(ctx.lows, i - 1, 20, false);
    if (!Number.isFinite(pool)) return false;
    const distance = long ? pool - price : price - pool;
    // Já acima do topo (ou abaixo do fundo): não há liquidez contrária no caminho.
    return distance <= 0 || distance >= atr * minAtr;
  };

  // Que regras dispararam em cada vela, guardado no contexto da série.
  const firedAt = (ctx, i) => {
    ctx.blendMemo ??= new Map();
    const cached = ctx.blendMemo.get(i);
    if (cached) return cached;
    const fired = { long: [], short: [] };
    if (i >= 30) {
      for (let n = 1; n <= rules.length; n += 1) {
        if (STATE_RULES.has(n) || !groupOf(n)) continue;
        const direction = rules[n - 1](ctx, i);
        if (direction === "long" || direction === "bull") fired.long.push(n);
        else if (direction === "short" || direction === "bear") fired.short.push(n);
      }
    }
    ctx.blendMemo.set(i, fired);
    return fired;
  };

  return [
    // 63 · Blend Liquidez + Volume: varrimento de stops com volume e fecho de volta.
    (ctx, i) => {
      for (const j of [i, i - 1]) {
        const sweep = sweepDir(ctx, j);
        if (sweep === "neutral" || !participation(ctx, j, 1.2)) continue;
        const long = sweep === "bull";
        // Só a favor da tendência de fundo: o varrimento é o recuo que apanha os stops.
        if (long ? ctx.e50[i] <= ctx.e200[i] : ctx.e50[i] >= ctx.e200[i]) continue;
        if (long ? ctx.closes[i] <= ctx.opens[i] : ctx.closes[i] >= ctx.opens[i]) continue;
        if (!closesStrong(ctx, i, long) || !room(ctx, i, long, 1.5)) continue;
        return long ? "long" : "short";
      }
      return null;
    },
    // 64 · Blend Tendência + Volume: recuo à EMA20 numa tendência forte e saída com volume.
    (ctx, i) => {
      const { closes, opens, highs, lows, e9, e20, e50, e200, adx, supertrend, atrValues } = ctx;
      const atr = atrValues[i] || 0;
      if (!(atr > 0) || !(adx[i] > 20) || !participation(ctx, i, 1)) return null;
      const up = e20[i] > e50[i] && e50[i] > e200[i] && supertrend[i] > 0;
      const down = e20[i] < e50[i] && e50[i] < e200[i] && supertrend[i] < 0;
      if (!up && !down) return null;
      const touched = [i, i - 1, i - 2].some((j) => (up ? lows[j] <= e20[j] : highs[j] >= e20[j]));
      if (!touched || Math.abs(closes[i] - e20[i]) > atr * 1.5) return null;
      if (up && closes[i] > opens[i] && closes[i] > e9[i] && closes[i] > highs[i - 1]) return "long";
      if (down && closes[i] < opens[i] && closes[i] < e9[i] && closes[i] < lows[i - 1]) return "short";
      return null;
    },
    // 65 · Blend Rompimento + Volume: quebra do range de 20 velas com volume forte.
    (ctx, i) => {
      const { closes, highs, lows, e20, e50, e200, atrValues } = ctx;
      const atr = atrValues[i] || 0;
      if (!(atr > 0) || !participation(ctx, i, 1.5) || !(atr > atrValues[i - 10])) return null;
      if (Math.abs(closes[i] - e20[i]) > atr * 3) return null;
      const top = rollingExtreme(highs, i - 1, 20, true);
      const bottom = rollingExtreme(lows, i - 1, 20, false);
      if (e50[i] > e200[i] && closes[i] > top && closes[i - 1] <= top && closesStrong(ctx, i, true)) return "long";
      if (e50[i] < e200[i] && closes[i] < bottom && closes[i - 1] >= bottom && closesStrong(ctx, i, false)) {
        return "short";
      }
      return null;
    },
    // 66 · Blend Consenso: três estratégias de duas famílias diferentes a apontar para o
    // mesmo lado nas últimas três velas, nenhuma contra, e volume na vela de entrada.
    (ctx, i) => {
      if (i < 33 || !participation(ctx, i, 1)) return null;
      const now = firedAt(ctx, i);
      if (!now.long.length && !now.short.length) return null;
      const long = new Set();
      const short = new Set();
      for (const j of [i, i - 1, i - 2]) {
        const fired = firedAt(ctx, j);
        fired.long.forEach((n) => long.add(n));
        fired.short.forEach((n) => short.add(n));
      }
      const pick = (same, against, has) => {
        if (!has || against.size || same.size < 3) return false;
        return new Set([...same].map(groupOf)).size >= 2;
      };
      const up = ctx.e50[i] > ctx.e200[i];
      if (up && pick(long, short, now.long.length > 0) && room(ctx, i, true, 1)) return "long";
      if (!up && pick(short, long, now.short.length > 0) && room(ctx, i, false, 1)) return "short";
      return null;
    },
  ];
}