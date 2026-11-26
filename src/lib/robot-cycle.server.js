import { MARKETS } from "@/lib/markets";
import { loadQuoteMap, loadSignalBundle, mapLimit } from "@/lib/market-data.server";
import {
  MT_DAILY_TARGET_PCT,
  MT_MAX_DAILY_LOSS_PCT,
  MT_MAX_DAILY_TARGET_PCT,
  dailyStopReached,
  dailyTargetReached,
  loadMtAccount,
  queueSignalOrder,
} from "@/lib/mt-bridge.server";
import { ensureRobots, loadPortfolioView, sizeByRisk } from "@/lib/portfolio.server";
import { scanPlan } from "@/lib/plan-scan.server";
import { decodePlan } from "@/lib/setup-plan";
import { trustedFromRows } from "@/lib/trusted-pairs";
import { weakSetup } from "@/lib/live-edge";

// Gestão de saídas: a 1R fecha 15% da posição (TP1) e o resto continua a correr até ao
// alvo, sempre com o stop original — o stop nunca passa para a entrada.
const TP1_R = 1;
const TP1_PART = 0.15;
// Grades de cripto em simultâneo: os pares andam juntos, por isso várias grades no
// mesmo sentido são uma só aposta e uma subida leva-as todas de uma vez. A cripto é o
// mercado que paga mais por entrada, por isso tem mais espaço do que os outros — com
// poucas grades o mercado ficava fechado durante dias por causa de posições antigas.
const CRYPTO_MAX_GRADES = 8;

// Mercado + timeframe com amostra suficiente e resultado negativo na conta não recebe
// entradas novas. O corte é por combinação e não por mercado: no forex os sinais de 1m
// perdiam 11,45 por trade (185 trades) e punham o mercado todo no vermelho, enquanto os
// de 3m e 5m pagavam 11,07 e 45,38. Cortar o forex inteiro tirava os que dão lucro;
// cortar só o 1m deixa o forex a render 7,28 por trade.
const COMBO_MIN_TRADES = 25;
const COMBO_MAX_LOSS_PER_TRADE = -2;

// O setup fica na posição como "Estratégia (5m)": o timeframe é o que está entre parênteses.
function timeframeOf(label) {
  return String(label ?? "").match(/\(([^)]+)\)$/)?.[1] ?? null;
}

function losingCombos(closed = []) {
  const byCombo = new Map();
  for (const row of closed) {
    if (!row.market) continue;
    const timeframe = timeframeOf(row.strategy);
    if (!timeframe) continue;
    const key = `${row.market}|${timeframe}`;
    const current = byCombo.get(key) ?? { trades: 0, pnl: 0 };
    current.trades += 1;
    current.pnl += Number(row.pnl) || 0;
    byCombo.set(key, current);
  }
  return new Set(
    [...byCombo.entries()]
      .filter(
        ([, stats]) => stats.trades >= COMBO_MIN_TRADES && stats.pnl / stats.trades <= COMBO_MAX_LOSS_PER_TRADE,
      )
      .map(([key]) => key),
  );
}
// Várias entradas no mesmo par: cada setup válido pode abrir a sua, até este limite.
const MAX_PER_PAIR = 3;
// Entradas novas por ciclo. Com 2% de risco em cada, três já enchem o teto de 6% de
// risco em aberto: mais do que isto é abrir a conta toda de uma vez.
const MAX_NEW_PER_CYCLE = 3;

// Nome do setup tal como fica na posição e na ordem do MT5: estratégia e timeframe,
// para que o mesmo par possa receber o mesmo setup em timeframes diferentes.
const setupLabel = (signal) =>
  signal.plan_tf ? `${signal.strategy} (${signal.plan_tf})` : signal.strategy ?? "";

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
  // Pares com acerto acima de 65% no histórico: entram com o risco reforçado.
  const trusted = trustedFromRows(view.closed);
  // Setups que já perderam dinheiro na conta: ficam de fora, venha o que vier do backtest.
  const isWeak = weakSetup(view.closed);

  // Saídas: stop e alvo de cada posição do robô são vigiados a cada ciclo. Sem isto as
  // entradas antigas nunca fecham, o par fica ocupado e o robô deixa de abrir posições.
  const quoteMap = await loadQuoteMap();
  const closedIds = new Set();
  let closedNow = 0;
  let tp1Now = 0;
  for (const position of view.open.filter((p) => p.robot === robot.key)) {
    const price = quoteMap.get(position.symbol)?.price;
    if (!price) continue;
    const long = position.side === "long";
    const entry = Number(position.entry_price) || 0;
    const rawRisk = Math.abs(entry - Number(position.stop_loss) || 0);
    const risk = rawRisk > 0 ? rawRisk : entry * 0.01;
    const rNow = risk > 0 ? (long ? price - entry : entry - price) / risk : 0;

    // TP1: fecha 15% a 1R e deixa o resto correr até ao alvo.
    if (robot.partial_tp && !position.tp1_done && rNow >= TP1_R) {
      const size = Number(position.size) || 0;
      const part = Number((size * TP1_PART).toFixed(4));
      if (part > 0) {
        const tp1Price = long ? entry + risk * TP1_R : entry - risk * TP1_R;
        const diff = long ? tp1Price - entry : entry - tp1Price;
        await sdk.entities.Position.create({
          symbol: position.symbol,
          name: position.name,
          market: position.market,
          side: position.side,
          size: part,
          entry_price: entry,
          stop_loss: position.stop_loss,
          take_profit: position.take_profit,
          exit_price: Number(tp1Price.toFixed(6)),
          status: "closed",
          robot: position.robot,
          strategy: position.strategy,
          pnl: Number((diff * part).toFixed(2)),
          pnl_pct: Number(((diff / entry) * 100).toFixed(2)),
          opened_at: position.opened_at,
          closed_at: new Date().toISOString(),
          closed_reason: "TP1 (15%)",
        });
        position.size = Number((size - part).toFixed(4));
        await sdk.entities.Position.update(position.id, { size: position.size, tp1_done: true });
        tp1Now += 1;
      }
    }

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
  const notes = [];
  if (closedNow) notes.push(`Fechou ${closedNow} posição(ões) no stop/alvo.`);
  if (tp1Now) notes.push(`TP1 em ${tp1Now} posição(ões).`);
  const closedNote = notes.length ? ` ${notes.join(" ")}` : "";

  // O travão diário é da conta toda: quando o MT5 já não aceita entradas hoje, o
  // simulado também não abre. Sem isto o simulado enchia-se de posições que a conta
  // real nunca teve e os números deixavam de corresponder ao que se passa no MT5.
  const account = await loadMtAccount(sdk).catch(() => null);
  if (dailyStopReached(account)) {
    const lost = account.day_start_balance
      ? Math.abs(((account.equity - account.day_start_balance) / account.day_start_balance) * 100).toFixed(1)
      : "5,0";
    return finish({
      opened: 0,
      evaluated: 0,
      message: `Travão diário: a conta está ${lost}% abaixo do início do dia (máximo ${Math.min(
        Number(account.max_daily_loss_pct ?? MT_MAX_DAILY_LOSS_PCT),
        MT_MAX_DAILY_LOSS_PCT,
      )}%). Nada entra até à meia-noite.${closedNote}`,
    });
  }

  // Objetivo do dia: 3% sobre o capital de abertura. Atingido o objetivo o robô para e
  // o ganho fica fechado — é isto que impede que um dia bom acabe no vermelho.
  const targetPct = Math.min(
    Math.max(Number(account?.daily_target_pct ?? MT_DAILY_TARGET_PCT), MT_DAILY_TARGET_PCT),
    MT_MAX_DAILY_TARGET_PCT,
  );
  if (dailyTargetReached(account)) {
    return finish({
      opened: 0,
      evaluated: 0,
      message: `Objetivo do dia cumprido (+${targetPct}%). O robô para hoje para não devolver o ganho.${closedNote}`,
    });
  }
  // Enquanto o dia está abaixo do objetivo o robô entra com mais folga: uma confirmação
  // menos no filtro e mais duas entradas por ciclo, para chegar aos 3% no mesmo dia.
  const goalOpen =
    !(Number(account?.day_start_balance) > 0) ||
    !(Number(account?.equity) > 0) ||
    Number(account.equity) < Number(account.day_start_balance) * (1 + targetPct / 100);
  const newPerCycle = goalOpen ? MAX_NEW_PER_CYCLE + 2 : MAX_NEW_PER_CYCLE;

  const openOfRobot = view.open.filter((p) => p.robot === robot.key && !closedIds.has(p.id)).length;
  const slots = robot.max_positions > 0 ? Math.max(robot.max_positions - openOfRobot, 0) : 8;
  if (!slots) return finish({ opened: 0, evaluated: 0, message: `Limite de posições atingido.${closedNote}` });

  const chosenPairs = robot.pairs ?? [];
  // Pares que a aprendizagem automática pôs de fora por perderem de forma consistente.
  const avoid = new Set(robot.avoid_pairs ?? []);
  const universe =
    robot.key === "robo1"
      ? chosenPairs.length
        ? MARKETS.filter((asset) => chosenPairs.includes(asset.symbol))
        : MARKETS
      : MARKETS.filter((asset) => chosenPairs.includes(asset.symbol));
  const tradable = universe.filter((asset) => !avoid.has(asset.symbol));
  // Onde o dinheiro está a ser ganho: a combinação mercado × timeframe que está a dar
  // prejuízo na conta fica de fora das entradas novas até voltar ao positivo.
  const losing = losingCombos(view.closed);

  if (!tradable.length) {
    return finish({
      opened: 0,
      evaluated: 0,
      message: universe.length
        ? `Todos os pares estão de fora pela aprendizagem (${[...avoid].join(", ")}).`
        : "Sem pares atribuídos — escolhe pares em «Vários pares».",
    });
  }

  // Plano aplicado pelo otimizador: várias estratégias, cada uma no seu timeframe e
  // nos seus pares. Sem plano, o robô segue a leitura de confirmações (12C / Sniper).
  const plan = decodePlan(robot.setups_json);

  // Timeframe de entrada: o escolhido no robô; em «auto» segue o setup aplicado pelo
  // otimizador (quando é um só) e «todos» corre em 1h.
  const entryTf =
    robot.entry_timeframe && robot.entry_timeframe !== "auto"
      ? robot.entry_timeframe
      : robot.setup_timeframe && robot.setup_timeframe !== "todos"
        ? robot.setup_timeframe
        : "1h";
  const scan = (assets) => mapLimit(assets, 6, (asset) => loadSignalBundle(asset, entryTf).catch(() => null));
  // Uma série simulada (fonte em baixo) ou muito atrasada em relação à cotação real dava
  // entradas a preços que já não existem: o alvo ficava atingido no ciclo seguinte e a
  // conta crescia sem limite. Só entram séries reais e alinhadas com a cotação.
  const alignedWithQuote = (signal) => {
    const price = quoteMap.get(signal.symbol)?.price;
    if (!price) return false;
    return Math.abs(price - signal.price) / signal.price <= 0.01;
  };
  // Combinação mercado × timeframe com histórico negativo não entra: é o que corta o
  // forex de 1m sem tirar o de 3m e 5m, que são os que pagam.
  const notLosing = (signal) => !losing.has(`${signal.market}|${signal.plan_tf ?? entryTf}`);
  const collect = (bundles) =>
    bundles
      .filter((bundle) => bundle?.live)
      .map((bundle) => bundle.signal)
      .filter((signal) => signal.direction !== "neutral")
      .filter(alignedWithQuote)
      .filter(notLosing)
      .sort((a, b) => b.sniper - a.sniper || b.twelve - a.twelve);

  // Abaixo do objetivo do dia o filtro desce uma confirmação; cumprido o objetivo o robô
  // já parou acima, por isso este afrouxar nunca se acumula com o dia ganho.
  const relax = goalOpen ? 1 : 0;
  const minC = Math.max((robot.min_confirmations ?? 9) - relax, 6);
  // Força mínima do movimento, aprendida com o histórico de cada robô.
  const minSniper = Math.max((robot.min_sniper ?? 12) - relax, 9);
  // Padrões de velas: os que dão greens entram primeiro, os que dão reds ficam de fora.
  const preferPatterns = new Set(robot.prefer_patterns ?? []);
  const avoidPatterns = new Set(robot.avoid_patterns ?? []);
  const labelsOf = (signal) => (signal.patterns ?? []).map((pattern) => pattern.label);
  const notWeak = (signal) => !isWeak(setupLabel(signal));
  // Acerto: uma entrada contra o viés diário tem muito menos probabilidade de vingar.
  const aligned = (signal) =>
    signal.direction === "long" ? signal.structure?.daily === "up" : signal.structure?.daily === "down";
  // A estratégia com melhor histórico (aprendida todos os dias) tem prioridade entre os
  // sinais que já passam o filtro: as confirmações mínimas nunca são postas em causa.
  const preferSetup = (list) => {
    // O histórico guarda o setup com o timeframe ("Estratégia (5m)"): a comparação é
    // feita só pelo nome da estratégia.
    const base = (label) => String(label ?? "").replace(/\s*\([^)]*\)$/, "");
    const best = robot.setup
      ? list.filter((signal) => base(signal.strategy) === base(robot.setup))
      : [];
    return best.length ? best : list;
  };
  const dropWeak = (list) => {
    if (!avoidPatterns.size) return list;
    const ok = list.filter((signal) => !labelsOf(signal).some((label) => avoidPatterns.has(label)));
    return ok.length ? ok : list;
  };
  const preferPattern = (list) => {
    if (!preferPatterns.size) return list;
    const best = list.filter((signal) => labelsOf(signal).some((label) => preferPatterns.has(label)));
    return best.length ? best : list;
  };
  const rank = (list) => preferPattern(preferSetup(dropWeak(list)));
  const pick = (signals) => {
    const strict = signals
      .filter((signal) => signal.twelve >= minC && signal.sniper >= minSniper)
      .filter(aligned)
      .filter((signal) => !robot.remove_negatives || (signal.rr >= 1.5 && signal.sniper >= 13));
    // Alinhar todas as confirmações no mesmo instante é raro: quando nada chega ao limite
    // o robô segue os melhores sinais disponíveis em vez de ficar parado.
    const fallback = signals.filter(
      (signal) => signal.twelve >= Math.max(minC - 2, 6) && signal.sniper >= Math.max(minSniper - 2, 8),
    );
    const chosenStrict = rank(strict);
    return { strict: chosenStrict, chosen: chosenStrict.length ? chosenStrict : rank(fallback) };
  };

  // Várias entradas por par: cada setup válido abre a sua, desde que o par ainda tenha
  // espaço e não haja já o mesmo setup (estratégia × timeframe) aberto.
  const openBySymbol = new Map();
  view.open
    .filter((p) => !closedIds.has(p.id))
    .forEach((p) => {
      const entry = openBySymbol.get(p.symbol) ?? { sides: new Set(), setups: new Set(), count: 0 };
      entry.sides.add(p.side);
      entry.setups.add(p.strategy ?? "");
      entry.count += 1;
      openBySymbol.set(p.symbol, entry);
    });
  const free = (signals) =>
    signals.filter((signal) => {
      const open = openBySymbol.get(signal.symbol);
      if (!open) return true;
      if (open.count >= MAX_PER_PAIR) return false;
      if (open.setups.has(setupLabel(signal))) return false;
      // Duas entradas opostas no mesmo par anulavam-se uma à outra.
      return !open.sides.has(signal.direction === "long" ? "short" : "long");
    });

  let scanned = tradable;
  let scored;
  let strict;
  let candidates;

  // O plano já foi escolhido pelo lucro, por isso entra todo: o R:R de cada entrada é
  // o que o histórico mostrou pagar, mesmo quando é abaixo de 1 num setup de acerto
  // alto (order block, por exemplo).
  const planEntries = plan
    .filter((entry) => (entry.rr ?? 1) > 0)
    .filter((entry) => !isWeak(`${entry.name} (${entry.tf})`));

  // Nenhum setup do plano com histórico positivo: mais vale não entrar do que repetir
  // as entradas que estão a dar prejuízo.
  if (plan.length && !planEntries.length) {
    return finish({
      opened: 0,
      evaluated: 0,
      message: `Os ${plan.length} setups do plano estão com histórico negativo — o robô não entra até um deles voltar a dar lucro.${closedNote}`,
    });
  }

  if (planEntries.length) {
    // Cada entrada do plano só olha para os seus pares e para o seu timeframe.
    const tradableSymbols = new Set(tradable.map((asset) => asset.symbol));
    const entries = planEntries.map((entry) => ({
      ...entry,
      pairs: (entry.pairs ?? []).filter((symbol) => tradableSymbols.has(symbol)),
    }));
    scored = (await scanPlan(entries, tradable, { avoidPatterns }))
      .filter(alignedWithQuote)
      .filter(notLosing);
    // As confirmações mínimas do robô também contam aqui: sem este filtro o plano abria
    // entradas com qualquer sinal de uma só estratégia, mesmo sem força no mercado.
    const strong = scored.filter((signal) => signal.twelve >= minC && signal.sniper >= minSniper);
    const relaxed = scored.filter(
      (signal) => signal.twelve >= Math.max(minC - 2, 6) && signal.sniper >= Math.max(minSniper - 2, 8),
    );
    strict = strong;
    candidates = free(strong.length ? strong : relaxed);
  } else {
    scored = collect(await scan(tradable)).filter(notWeak);
    let tier = pick(scored);
    candidates = free(tier.chosen);

    // Os pares do setup são uma preferência: sem par livre com sinal, o robô vai ao resto do mercado.
    const rest = MARKETS.filter(
      (asset) => !tradable.some((item) => item.symbol === asset.symbol) && !avoid.has(asset.symbol),
    );
    if (!candidates.length && rest.length) {
      const extra = collect(await scan(rest)).filter(notWeak);
      if (extra.length) {
        scored = [...scored, ...extra].sort((a, b) => b.sniper - a.sniper || b.twelve - a.twelve);
        scanned = [...tradable, ...rest];
        tier = pick(scored);
        candidates = free(tier.chosen);
      }
    }
    strict = tier.strict;
  }

  // Os melhores candidatos que ficaram perto do limite, para se perceber o ciclo vazio.
  // Os sinais com mais confirmações, para se ver quanto faltou para entrar.
  const nearMisses = [...scored]
    .sort((a, b) => b.sniper - a.sniper)
    .slice(0, 2)
    .map((signal) => `${signal.symbol} ${signal.twelve}/12 · ${signal.sniper}/20`);
  const near = nearMisses.length ? `melhor: ${nearMisses.join(", ")}` : "nenhum par com direção definida";

  // O limite de cripto conta o portfólio inteiro (os dois robôs partilham o capital),
  // não só o que este ciclo vai abrir.
  const cryptoOpen = view.open.filter((p) => p.market === "cripto" && !closedIds.has(p.id)).length;
  let cryptoSlots = Math.max(CRYPTO_MAX_GRADES - cryptoOpen, 0);
  let cryptoSkipped = 0;

  // Cada grade é verificada antes de entrar: só sinais que passam o filtro ocupam
  // grades. Quando o filtro teve de ser alargado entra apenas o melhor, para não
  // encher as 15 grades com entradas fracas só porque há espaço.
  const shortlist = candidates.slice(
    0,
    Math.min(strict.length ? slots * MAX_PER_PAIR : Math.min(slots, 2), newPerCycle),
  );
  const chosen = [];
  // Vários setups no mesmo par: o par aceita até MAX_PER_PAIR entradas no mesmo ciclo,
  // desde que cada uma seja de um setup diferente e nunca em sentido contrário.
  for (const signal of shortlist) {
    if (chosen.length >= slots) break;
    const entry = openBySymbol.get(signal.symbol) ?? { sides: new Set(), setups: new Set(), count: 0 };
    if (entry.count >= MAX_PER_PAIR) continue;
    if (entry.setups.has(setupLabel(signal))) continue;
    if (entry.sides.has(signal.direction === "long" ? "short" : "long")) continue;
    if (signal.market === "cripto") {
      if (!cryptoSlots) {
        cryptoSkipped += 1;
        continue;
      }
      cryptoSlots -= 1;
    }
    entry.count += 1;
    entry.setups.add(setupLabel(signal));
    entry.sides.add(signal.direction);
    openBySymbol.set(signal.symbol, entry);
    chosen.push(signal);
  }
  const created = [];
  let bridged = 0;
  let bridgeSkipped = 0;
  let trustedOpened = 0;
  const skipReasons = new Map();
  for (const signal of chosen) {
    const strong = trusted.has(signal.symbol);
    // Entrada a mercado: os níveis do sinal são deslocados para a cotação atual, para que
    // o alvo não esteja já atingido no momento em que a posição abre.
    const entryPrice = quoteMap.get(signal.symbol)?.price ?? signal.price;
    const offset = entryPrice - signal.price;
    const stopLoss = signal.stop_loss != null ? signal.stop_loss + offset : null;
    const takeProfit = signal.take_profit != null ? signal.take_profit + offset : null;
    const size = sizeByRisk(
      view.stats.equity,
      robot.risk_per_trade ?? 1,
      entryPrice,
      stopLoss ?? entryPrice * 0.99,
      strong,
    );
    if (strong) trustedOpened += 1;
    const position = await sdk.entities.Position.create({
      symbol: signal.symbol,
      name: signal.name,
      market: signal.market,
      side: signal.direction,
      size,
      entry_price: Number(entryPrice.toFixed(6)),
      stop_loss: stopLoss != null ? Number(stopLoss.toFixed(6)) : undefined,
      take_profit: takeProfit != null ? Number(takeProfit.toFixed(6)) : undefined,
      status: "open",
      robot: robot.key,
      strategy: setupLabel(signal),
      patterns: labelsOf(signal),
      twelve: signal.twelve,
      sniper: signal.sniper,
      opened_at: new Date().toISOString(),
    });
    created.push(position);

    // Ponte MetaTrader: uma falha aqui nunca pode travar o ciclo simulado.
    try {
      const bridge = await queueSignalOrder(sdk, {
        symbol: signal.symbol,
        side: signal.direction,
        price: entryPrice,
        sl: stopLoss,
        tp: takeProfit,
        rr: signal.rr,
        strategy: setupLabel(signal),
        robot: robot.key,
      });
      if (bridge.queued) bridged += 1;
      else {
        bridgeSkipped += 1;
        const reason = bridge.reason ?? "sem motivo indicado";
        skipReasons.set(reason, (skipReasons.get(reason) ?? 0) + 1);
      }
    } catch {
      skipReasons.set("Ponte MetaTrader sem resposta", 1);
    }
  }

  const baseMessage =
    created.length > 0
      ? `${created.length} entrada(s) aberta(s) pelo ${robot.name}${
          strict.length ? "" : ` com o filtro alargado (${candidates[0].twelve}/12 · ${candidates[0].sniper}/20)`
        }.${closedNote}${trustedOpened ? ` ${trustedOpened} em par(es) acima de 65% de acerto.` : ""}`
      : candidates.length && cryptoSkipped
        ? `Cripto no limite de ${CRYPTO_MAX_GRADES} grades — nenhuma entrada nova.${closedNote}`
        : planEntries.length
          ? scored.length
            ? `Sem entrada nova — melhor sinal: ${nearMisses[0]}.${closedNote}`
            : `Nenhum dos ${planEntries.length} setups deu sinal em ${scanned.length} pares.${closedNote}`
          : `Nenhum par com sinal aproveitável em ${scanned.length} pares.${closedNote}`;
  const cryptoNote = cryptoSkipped && created.length ? ` ${cryptoSkipped} sinal(is) de cripto ficaram fora do limite.` : "";
  // Combinações de fora por estarem a perder na conta: fica dito, senão parece que o
  // robô se esqueceu delas.
  const marketNote = losing.size
    ? ` Fora das entradas: ${[...losing].map((key) => key.replace("|", " ")).join(", ")} (a perder na conta).`
    : "";
  // Motivos agregados: os dois mais frequentes, com contagem quando se repetem.
  const bridgeNote = skipReasons.size
    ? [...skipReasons.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 2)
        .map(([reason, count]) => (count > 1 ? `${reason} (${count})` : reason))
        .join("; ")
    : null;
  const bridgeMessage = bridged
    ? ` ${bridged} na fila do MT5.${bridgeSkipped ? ` ${bridgeSkipped} de fora (${bridgeNote}).` : ""}`
    : bridgeNote
      ? ` MT5: ${bridgeSkipped} de fora — ${bridgeNote}.`
      : "";

  return finish({
    opened: created.length,
    bridged,
    scanned: scanned.length,
    evaluated: candidates.length,
    near: created.length ? null : near,
    message: `${baseMessage}${cryptoNote}${marketNote}${bridgeMessage}`,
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