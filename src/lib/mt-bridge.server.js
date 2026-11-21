/**
 * Ponte MetaTrader: fila de ordens que o EA instalado no MT5 vai buscar.
 * O EA é que sabe os valores exatos do símbolo (tick value, step, spread ao vivo),
 * por isso o risco viaja como percentagem + níveis e o volume é calculado lá.
 */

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
  max_spread_points: 30,
  adjust_for_spread: true,
  min_rr: 1.5,
  deviation_points: 20,
  magic: 730045,
};

export function newBridgeToken() {
  return globalThis.crypto?.randomUUID?.().replace(/-/g, "") ?? `${Date.now()}${Math.random()}`.replace(/\./g, "");
}

export function mtDayKey() {
  return new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Lisbon" });
}

export function mtOpenStatuses() {
  return ["pending", "sent", "filled"];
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
  const lossLimit = (current.max_daily_loss_pct ?? 3) / 100;
  if (startBalance && current.equity && current.equity <= startBalance * (1 - lossLimit)) {
    return { queued: false, reason: "Limite de perda diária atingido" };
  }

  const active = await sdk.entities.MtOrder.filter({ status: { $in: mtOpenStatuses() } });
  if (active.length >= (current.max_positions ?? 30)) {
    return { queued: false, reason: "Limite de posições abertas no MT5" };
  }
  if (active.some((order) => order.symbol === signal.symbol)) {
    return { queued: false, reason: `Já existe ${signal.symbol} no MT5` };
  }
  if (Number(signal.rr ?? 0) < Number(current.min_rr ?? 1.5)) {
    return { queued: false, reason: "R:R abaixo do mínimo definido" };
  }

  const price = Number(signal.price);
  if (!(price > 0)) return { queued: false, reason: "Sem cotação para o par" };

  const long = signal.side === "long";
  const sl = Number(signal.sl) > 0 ? Number(signal.sl) : stopFor(signal.side, price);
  const riskDistance = Math.abs(price - sl);
  const tp =
    Number(signal.tp) > 0
      ? Number(signal.tp)
      : price + (long ? 1 : -1) * riskDistance * Number(signal.rr ?? 2);

  const order = await sdk.entities.MtOrder.create({
    symbol: signal.symbol,
    side: signal.side,
    status: "pending",
    mode: current.mode ?? "demo",
    robot: signal.robot ?? "manual",
    strategy: signal.strategy ?? "Manual",
    risk_percent: Math.min(Number(current.risk_per_trade ?? 1), 2),
    entry_hint: Number(price.toFixed(6)),
    sl: Number(sl.toFixed(6)),
    tp: Number(tp.toFixed(6)),
    rr: Number(Number(signal.rr ?? 0).toFixed(2)),
    attempts: 0,
    expires_at: new Date(Date.now() + 20 * 60_000).toISOString(),
  });

  return { queued: true, order };
}