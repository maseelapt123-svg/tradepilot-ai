/**
 * Ponte MetaTrader: fila de ordens que o EA instalado no MT5 vai buscar.
 * O EA é que sabe os valores exatos do símbolo (tick value, step, spread ao vivo),
 * por isso o risco viaja como percentagem + níveis e o volume é calculado lá.
 */

import { getMarket } from "@/lib/markets";

export const MT_DEFAULT_SETTINGS = {
  enabled: false,
  mode: "demo",
  auto_send: true,
  risk_per_trade: 1,
  lot_mode: "risk",
  fixed_lot: 0.01,
  max_lot: 1,
  max_positions: 30,
  max_daily_loss_pct: 3,
  daily_target_pct: 10,
  max_spread_points: 30,
  adjust_for_spread: true,
  min_rr: 1.5,
  deviation_points: 20,
  magic: 730045,
};

// Ordens em aberto permitidas no mesmo par (cada uma de um setup diferente).
export const MT_MAX_PER_SYMBOL = 3;

// Quando o lote mínimo do broker arrisca mais do que o teto, o stop é afastado até o
// risco caber (o alvo acompanha). Até este fator; acima disso o instrumento é grande
// demais para a conta e a ordem fica de fora.
export const MAX_STOP_WIDEN = 3;

// Piso de R:R por mercado. Abaixo de 2R cada acerto vale quase o mesmo que cada falha,
// e é por isso que a conta perdia mesmo acertando metade das vezes.
export const RR_FLOOR = { forex: 2, indices: 2, metais: 3, cripto: 3, acoes: 2 };

// Teto absoluto de perda diária. Mesmo com a conta configurada para mais, o dia para
// aqui: 50% num dia é a conta toda e não há estratégia que recupere disso.
export const MT_MAX_DAILY_LOSS_PCT = 10;

// Objetivo de lucro do dia, sobre o capital de abertura. Quando é atingido o robô para:
// um dia que já deu o objetivo não se arrisca outra vez até à meia-noite. O teto era 6%
// e o robô parava com a conta real ainda abaixo disso, por isso a banda vai até aos 10%:
// é esse o lucro que a conta tem de fazer antes de o dia fechar.
export const MT_DAILY_TARGET_PCT = 4;
export const MT_MAX_DAILY_TARGET_PCT = 10;

export function newBridgeToken() {
  return globalThis.crypto?.randomUUID?.().replace(/-/g, "") ?? `${Date.now()}${Math.random()}`.replace(/\./g, "");
}

export function mtDayKey() {
  return new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Lisbon" });
}

export function mtOpenStatuses() {
  return ["pending", "sent", "filled"];
}

/**
 * O dia já bateu no travão de perda? O ciclo usa isto para não abrir no simulado
 * entradas que o MT5 vai recusar: assim o simulado e a conta real contam o mesmo.
 */
export function dailyStopReached(account) {
  if (!account || !account.enabled || !account.auto_send) return false;
  if (account.day_key !== mtDayKey()) return false;
  const start = Number(account.day_start_balance ?? account.balance);
  const equity = Number(account.equity);
  if (!(start > 0) || !(equity > 0)) return false;
  const limit = Math.min(Number(account.max_daily_loss_pct ?? 3), MT_MAX_DAILY_LOSS_PCT) / 100;
  return equity <= start * (1 - limit);
}

/** O dia já deu o objetivo de lucro? Nesse caso não se abre mais nada. */
export function dailyTargetReached(account) {
  if (!account || !account.enabled || !account.auto_send) return false;
  if (account.day_key !== mtDayKey()) return false;
  const start = Number(account.day_start_balance ?? account.balance);
  const equity = Number(account.equity);
  if (!(start > 0) || !(equity > 0)) return false;
  const target =
    Math.min(
      Math.max(Number(account.daily_target_pct ?? MT_DAILY_TARGET_PCT), MT_DAILY_TARGET_PCT),
      MT_MAX_DAILY_TARGET_PCT,
    ) / 100;
  return equity >= start * (1 + target);
}

/** Especificações do broker já vistas, por símbolo do sinal (lote mínimo e contrato). */
export function parseSpecs(json) {
  try {
    return JSON.parse(json || "{}");
  } catch {
    return {};
  }
}

export function mtSpreads(account) {
  try {
    return JSON.parse(account?.spreads_json || "{}");
  } catch {
    return {};
  }
}

export async function loadMtAccount(sdk) {
  const rows = await sdk.entities.MtAccount.list("-created_date", 1);
  return rows[0] ?? null;
}

function stopFor(side, price) {
  return side === "long" ? price * 0.988 : price * 1.012;
}

/**
 * Registo de uma entrada que o robô abriu e que não foi para a fila do MT5.
 * Sem isto a entrada desaparecia sem deixar rasto: ficava no simulado e o utilizador
 * não sabia porquê. Fica como «cancelada», com o motivo, e pode ser reenviada à mão.
 */
async function decline(sdk, account, signal, reason) {
  const side = signal.side === "long" || signal.side === "bull" ? "long" : "short";
  const strategy = signal.strategy ?? "Manual";

  // O mesmo bloqueio repete-se a cada ciclo: não vale a pena encher a lista com cópias.
  const recent = await sdk.entities.MtOrder
    .filter({ symbol: signal.symbol, status: { $in: ["cancelled", "rejected"] } }, { sort: "-created_date", limit: 6 })
    .then((page) => (Array.isArray(page) ? page : page.items ?? []))
    .catch(() => []);
  const message = `não enviada: ${reason}`.slice(0, 160);
  if (recent.some((order) => order.message === message && (order.strategy ?? "Manual") === strategy)) {
    return { queued: false, reason };
  }

  const price = Number(signal.price);
  await sdk.entities.MtOrder
    .create({
      symbol: signal.symbol,
      side,
      status: "cancelled",
      mode: account?.mode ?? "demo",
      robot: signal.robot ?? "manual",
      strategy,
      entry_hint: price > 0 ? Number(price.toFixed(6)) : null,
      rr: Number(signal.rr) > 0 ? Number(Number(signal.rr).toFixed(2)) : null,
      attempts: 0,
      message,
    })
    .catch(() => null);

  return { queued: false, reason };
}

/**
 * Cria a ordem na fila do MT5 para um sinal aceite pelo robô.
 * Devolve {queued, reason, order} — nunca atira por falhas de ponte.
 */
export async function queueSignalOrder(sdk, signal) {
  const account = await loadMtAccount(sdk);
  if (!account) return { queued: false, reason: "Ponte MetaTrader não configurada" };
  if (!account.enabled) return { queued: false, reason: "Ponte MetaTrader desligada" };
  if (!account.auto_send) return { queued: false, reason: "Envio automático desligado" };

  let current = account;
  const today = mtDayKey();
  if (account.day_key !== today) {
    current = await sdk.entities.MtAccount.update(account.id, {
      day_key: today,
      day_start_balance: account.balance ?? null,
    });
  }

  const startBalance = current.day_start_balance ?? current.balance;
  const lossLimit = Math.min(Number(current.max_daily_loss_pct ?? 3), MT_MAX_DAILY_LOSS_PCT) / 100;
  if (startBalance && current.equity && current.equity <= startBalance * (1 - lossLimit)) {
    return { queued: false, reason: `Limite de perda diária atingido (${(lossLimit * 100).toFixed(0)}%)` };
  }

  const targetPct = Math.min(
    Math.max(Number(current.daily_target_pct ?? MT_DAILY_TARGET_PCT), MT_DAILY_TARGET_PCT),
    MT_MAX_DAILY_TARGET_PCT,
  );
  if (startBalance && current.equity && current.equity >= startBalance * (1 + targetPct / 100)) {
    return { queued: false, reason: `Objetivo do dia cumprido (+${targetPct}%)` };
  }

  // Convenção única de lado: os padrões usam bull/bear, as entradas usam long/short.
  const side = signal.side === "long" || signal.side === "bull" ? "long" : "short";

  const active = await sdk.entities.MtOrder.filter({ status: { $in: mtOpenStatuses() } });
  if (active.length >= (current.max_positions ?? 30)) {
    return { queued: false, reason: "Limite de posições abertas no MT5" };
  }
  // Várias ordens no mesmo par são permitidas, desde que venham de setups diferentes e
  // não se acumulem no mesmo par.
  const sameSymbol = active.filter((order) => order.symbol === signal.symbol);
  if (sameSymbol.length >= MT_MAX_PER_SYMBOL) {
    return decline(sdk, current, signal, `${signal.symbol} já tem ${sameSymbol.length} ordens no MT5`);
  }
  if (
    sameSymbol.some(
      (order) => order.side === side && (order.strategy ?? "") === (signal.strategy ?? "Manual"),
    )
  ) {
    return decline(sdk, current, signal, `já existe ${signal.symbol} · ${signal.strategy ?? "Manual"} no MT5`);
  }
  const price = Number(signal.price);
  if (!(price > 0)) return decline(sdk, current, signal, "sem cotação para o par");

  const long = side === "long";
  const sl = Number(signal.sl) > 0 ? Number(signal.sl) : stopFor(side, price);
  const riskDistance = Math.abs(price - sl);

  // Pares que o broker já recusou por não existirem: não voltam a entrar na fila.
  if ((current.unavailable_symbols ?? []).includes(signal.symbol)) {
    return decline(sdk, current, signal, `${signal.symbol} não existe neste broker`);
  }

  // O lote mínimo já não é estimado aqui com o contrato em cache: essa conta dava
  // valores absurdos (JP225 a 133 000%) porque o contrato guardado não é o do broker.
  // Quem decide é o envio, com o tick value real do símbolo, e afasta o stop até o
  // risco caber no teto. Só aí a ordem é recusada, com o motivo verdadeiro.
  // O alvo nunca fica abaixo do R:R mínimo da conta: em vez de a ordem ficar de fora,
  // o alvo é esticado até esse mínimo, mantendo o stop do sinal. O piso por mercado vem
  // da medição em 88 mil sinais reais: 2R no forex e nos índices, 3R nos metais e na
  // cripto, onde os movimentos continuam depois do primeiro alvo.
  const market = getMarket(signal.symbol)?.market;
  // Um setup do plano traz o alvo com que foi testado e é esse que segue para o MT5:
  // o piso só se aplica às entradas que não vêm do otimizador.
  const minRr =
    signal.tested && Number(signal.rr) > 0
      ? Number(signal.rr)
      : Math.max(Number(current.min_rr ?? 1.5) || 1.5, RR_FLOOR[market] ?? 2);
  // O alvo é o do sinal, desde que cumpra o R:R mínimo da conta. Esticar o alvo até ao
  // R:R do setup (alguns são 6) punha-o tão longe que quase nunca era atingido: a ordem
  // morria sempre no stop. Era por isso que quase nunca havia um green.
  const floor = price + (long ? 1 : -1) * riskDistance * minRr;
  const givenTp = Number(signal.tp) > 0 ? Number(signal.tp) : null;
  const tp = givenTp == null ? floor : long ? Math.max(givenTp, floor) : Math.min(givenTp, floor);
  const rr = riskDistance > 0 ? Math.abs(tp - price) / riskDistance : minRr;

  const order = await sdk.entities.MtOrder.create({
    symbol: signal.symbol,
    side,
    status: "pending",
    mode: current.mode ?? "demo",
    robot: signal.robot ?? "manual",
    strategy: signal.strategy ?? "Manual",
    risk_percent: Math.min(Number(current.risk_per_trade ?? 1), 2),
    entry_hint: Number(price.toFixed(6)),
    sl: Number(sl.toFixed(6)),
    tp: Number(tp.toFixed(6)),
    rr: Number(rr.toFixed(2)),
    attempts: 0,
    expires_at: new Date(Date.now() + 20 * 60_000).toISOString(),
  });

  return { queued: true, order };
}