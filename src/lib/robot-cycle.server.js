import { MARKETS } from "@/lib/markets";
import { loadQuoteMap, loadSignalBundle, mapLimit } from "@/lib/market-data.server";
import { queueSignalOrder } from "@/lib/mt-bridge.server";
import { ensureRobots, loadPortfolioView, sizeByRisk } from "@/lib/portfolio.server";

// Ciclo de um robô: fecha o que bateu no stop/alvo, escolhe os melhores sinais e abre
// entradas. Corre a pedido (botão) ou pelo workflow agendado, sempre com o registo em
// RobotRun — é assim que se percebe porque houve ou não entrada.
export async function runRobotCycle(sdk, key) {
  const robots = await ensureRobots(sdk);
  const robot = robots.find((item) => item.key === key);

  const finish = async (payload) => {
    await sdk.entities.RobotRun.create({
      robot: key,
      ran_at: new Date().toISOString(),
      scanned: payload.scanned ?? 0,
      candidates: payload.evaluated ?? 0,
      opened: payload.opened ?? 0,
      message: payload.message,
      near: payload.near ?? null,
    });
    return payload;
  };

  if (!robot?.enabled) return finish({ opened: 0, evaluated: 0, message: "Robô desligado" });

  const view = await loadPortfolioView(sdk);

  // Saídas: stop e alvo de cada posição do robô são vigiados a cada ciclo. Sem isto as
  // entradas antigas nunca fecham, o par fica ocupado e o robô deixa de abrir posições.
  const quoteMap = await loadQuoteMap();
  const closedIds = new Set();
  let closedNow = 0;
  for (const position of view.open.filter((p) => p.robot === robot.key)) {
    const price = quoteMap.get(position.symbol)?.price;
    if (!price) continue;
    const long = position.side === "long";
    const hitTp = position.take_profit && (long ? price >= position.take_profit : price <= position.take_profit);
    const hitSl = position.stop_loss && (long ? price <= position.stop_loss : price >= position.stop_loss);
    if (!hitTp && !hitSl) continue;
    const exit = hitTp ? position.take_profit : position.stop_loss;
    const diff = long ? exit - position.entry_price : position.entry_price - exit;
    await sdk.entities.Position.update(position.id, {
      status: "closed",
      exit_price: Number(exit.toFixed(6)),
      pnl: Number((diff * position.size).toFixed(2)),
      pnl_pct: Number(((diff / position.entry_price) * 100).toFixed(2)),
      closed_at: new Date().toISOString(),
      closed_reason: hitTp ? "Alvo atingido" : "Stop atingido",
    });
    closedIds.add(position.id);
    closedNow += 1;
  }
  const closedNote = closedNow ? ` Fechou ${closedNow} posição(ões) no stop/alvo.` : "";

  const openOfRobot = view.open.filter((p) => p.robot === robot.key && !closedIds.has(p.id)).length;
  const slots = robot.max_positions > 0 ? Math.max(robot.max_positions - openOfRobot, 0) : 8;
  if (!slots) return finish({ opened: 0, evaluated: 0, message: `Limite de posições atingido.${closedNote}` });

  const chosenPairs = robot.pairs ?? [];
  const universe =
    robot.key === "robo1"
      ? chosenPairs.length
        ? MARKETS.filter((asset) => chosenPairs.includes(asset.symbol))
        : MARKETS
      : MARKETS.filter((asset) => chosenPairs.includes(asset.symbol));

  if (!universe.length) {
    return finish({ opened: 0, evaluated: 0, message: "Sem pares atribuídos — escolhe pares em «Vários pares»." });
  }

  // Timeframe do setup aplicado pelo otimizador (quando é um só); «todos» corre em 1h.
  const entryTf = robot.setup_timeframe && robot.setup_timeframe !== "todos" ? robot.setup_timeframe : "1h";
  const scan = (assets) => mapLimit(assets, 6, (asset) => loadSignalBundle(asset, entryTf).catch(() => null));
  const collect = (bundles) =>
    bundles
      .filter(Boolean)
      .map((b) => b.signal)
      .filter((signal) => signal.direction !== "neutral")
      .sort((a, b) => b.sniper - a.sniper || b.twelve - a.twelve);

  const minC = robot.min_confirmations ?? 9;
  const pick = (signals) => {
    const strict = signals
      .filter((signal) => signal.twelve >= minC && signal.sniper >= 12)
      .filter((signal) => !robot.remove_negatives || (signal.rr >= 1.5 && signal.sniper >= 13));
    // Alinhar todas as confirmações no mesmo instante é raro: quando nada chega ao limite
    // o robô segue o melhor sinal disponível em vez de ficar parado.
    const fallback = signals.filter((signal) => signal.twelve >= Math.max(minC - 2, 6) && signal.sniper >= 10);
    return { strict, chosen: strict.length ? strict : fallback };
  };

  const openSymbols = new Set(view.open.filter((p) => !closedIds.has(p.id)).map((p) => p.symbol));
  const free = (signals) => signals.filter((signal) => !openSymbols.has(signal.symbol));

  let scanned = universe;
  let scored = collect(await scan(universe));
  let tier = pick(scored);
  let candidates = free(tier.chosen);

  // Os pares do setup são uma preferência: sem par livre com sinal, o robô vai ao resto do mercado.
  const rest = MARKETS.filter((asset) => !universe.some((item) => item.symbol === asset.symbol));
  if (!candidates.length && rest.length) {
    const extra = collect(await scan(rest));
    if (extra.length) {
      scored = [...scored, ...extra].sort((a, b) => b.sniper - a.sniper || b.twelve - a.twelve);
      scanned = [...universe, ...rest];
      tier = pick(scored);
      candidates = free(tier.chosen);
    }
  }

  // Os melhores candidatos que ficaram perto do limite, para se perceber o ciclo vazio.
  const nearMisses = scored.slice(0, 2).map((signal) => `${signal.symbol} ${signal.twelve}/12 · ${signal.sniper}/20`);
  const near = nearMisses.length ? `melhor: ${nearMisses.join(", ")}` : "nenhum par com direção definida";

  const strict = tier.strict;

  const chosen = candidates.slice(0, slots);
  const created = [];
  let bridged = 0;
  let bridgeNote = null;
  for (const signal of chosen) {
    const size = sizeByRisk(
      view.stats.equity,
      robot.risk_per_trade ?? 1,
      signal.entry ?? signal.price,
      signal.stop_loss ?? signal.price * 0.99,
    );
    const position = await sdk.entities.Position.create({
      symbol: signal.symbol,
      name: signal.name,
      market: signal.market,
      side: signal.direction,
      size,
      entry_price: Number(signal.price.toFixed(6)),
      stop_loss: signal.stop_loss ? Number(signal.stop_loss.toFixed(6)) : undefined,
      take_profit: signal.take_profit ? Number(signal.take_profit.toFixed(6)) : undefined,
      status: "open",
      robot: robot.key,
      strategy: signal.strategy,
      opened_at: new Date().toISOString(),
    });
    created.push(position);

    // Ponte MetaTrader: uma falha aqui nunca pode travar o ciclo simulado.
    try {
      const bridge = await queueSignalOrder(sdk, {
        symbol: signal.symbol,
        side: signal.direction,
        price: signal.price,
        sl: signal.stop_loss,
        tp: signal.take_profit,
        rr: signal.rr,
        strategy: signal.strategy,
        robot: robot.key,
      });
      if (bridge.queued) bridged += 1;
      else if (!bridged) bridgeNote = bridge.reason;
    } catch {
      bridgeNote = "Ponte MetaTrader sem resposta";
    }
  }

  const baseMessage =
    created.length > 0
      ? `${created.length} entrada(s) aberta(s) pelo ${robot.name}${
          strict.length ? "" : ` com o filtro alargado (${candidates[0].twelve}/12 · ${candidates[0].sniper}/20)`
        }.${closedNote}`
      : `Nenhum par com sinal aproveitável em ${scanned.length} pares.${closedNote}`;
  const bridgeMessage = bridged
    ? ` ${bridged} enviada(s) para o MT5.`
    : bridgeNote
      ? ` MT5: ${bridgeNote}.`
      : "";

  return finish({
    opened: created.length,
    bridged,
    scanned: scanned.length,
    evaluated: candidates.length,
    near: created.length ? null : near,
    message: `${baseMessage}${bridgeMessage}`,
    positions: created,
  });
}

// Os dois robôs, um a seguir ao outro: partilham cotações e sinais já em cache.
export async function runAllRobotCycles(sdk) {
  const results = [];
  for (const key of ["robo1", "robo2"]) {
    const result = await runRobotCycle(sdk, key).catch((error) => ({
      opened: 0,
      message: `Falhou: ${error.message}`,
    }));
    results.push({ robot: key, opened: result.opened ?? 0, message: result.message });
  }
  return results;
}