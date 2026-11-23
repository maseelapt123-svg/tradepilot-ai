/**
 * Diagnóstico de uma entrada que deu red.
 * Usa só o que está guardado (posição, histórico do par, posições irmãs e
 * configuração do robô) e devolve sempre uma correção aplicável ao robô.
 */

const NEXT_TIMEFRAME = { auto: "1h", "5m": "15m", "15m": "30m", "30m": "1h", "1h": "4h", "4h": null };
const SAME_MOMENT_MINUTES = 3;

function minutesBetween(from, to) {
  const start = new Date(from ?? 0).getTime();
  const end = new Date(to ?? 0).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || !start || !end) return 0;
  return Math.max(0, Math.round((end - start) / 60000));
}

function pairLabel(position) {
  return position.name || position.symbol;
}

function fixExclude(position, robot) {
  const pairs = robot.pairs ?? [];
  if (!pairs.includes(position.symbol)) return null;
  return {
    type: "exclude",
    label: `Tirar ${position.symbol} do ${robot.name}`,
    patch: { pairs: pairs.filter((symbol) => symbol !== position.symbol) },
    note: "O par fica fora das próximas rondas deste robô.",
  };
}

function fixFilter(robot) {
  const current = robot.min_confirmations ?? 9;
  if (current >= 12) return null;
  return {
    type: "filter",
    label: `Subir o mínimo para ${current + 1}/12`,
    patch: { min_confirmations: current + 1 },
    note: "Menos entradas, mas só as que juntam mais confirmações.",
  };
}

function fixBreakeven(robot) {
  if (robot.breakeven) return null;
  return {
    type: "breakeven",
    label: "Ligar o break even",
    patch: { breakeven: true },
    note: "Quando o trade faz 1R, o stop passa para a entrada e o red deixa de existir.",
  };
}

function fixTimeframe(robot) {
  const next = NEXT_TIMEFRAME[robot.entry_timeframe ?? "auto"];
  if (!next || next === robot.entry_timeframe) return null;
  return {
    type: "timeframe",
    label: `Entrar em ${next}`,
    patch: { entry_timeframe: next },
    note: "Um timeframe acima tem menos ruído e menos stops apanhados por oscilação.",
  };
}

function fixRisk(robot) {
  const current = Number(robot.risk_per_trade ?? 1);
  const next = Number(Math.max(0.5, current / 2).toFixed(2));
  if (next >= current) return null;
  return {
    type: "risk",
    label: `Baixar o risco para ${next}%`,
    patch: { risk_per_trade: next },
    note: "O mesmo sinal, com metade do peso no capital.",
  };
}

export function diagnoseRed({ position, history = [], robot = null }) {
  const minutes = minutesBetween(position.opened_at, position.closed_at);
  const pnlPct = Number(position.pnl_pct ?? 0);
  const pnl = Number(position.pnl ?? 0);
  const closedAt = new Date(position.closed_at ?? 0).getTime();

  const siblings = history.filter(
    (row) =>
      row.id !== position.id &&
      row.side === position.side &&
      row.closed_reason === position.closed_reason &&
      closedAt > 0 &&
      Math.abs(new Date(row.closed_at ?? 0).getTime() - closedAt) <= SAME_MOMENT_MINUTES * 60_000,
  );

  const symbolRows = history.filter((row) => row.symbol === position.symbol);
  const symbolWins = symbolRows.filter((row) => Number(row.pnl ?? 0) > 0).length;
  const symbolRate = symbolRows.length ? Math.round((symbolWins / symbolRows.length) * 100) : 0;

  const candidates = [];

  if (symbolRows.length >= 4 && symbolWins / symbolRows.length < 0.35) {
    candidates.push({
      cause: "chronic",
      title: `${position.symbol} com histórico negativo`,
      detail: `${position.symbol} já fechou ${symbolRows.length} vezes com ${symbolWins} acertos (${symbolRate}%). Este red é o padrão do par, não azar de uma vez.`,
      fix: robot ? (fixExclude(position, robot) ?? fixFilter(robot)) : null,
    });
  }

  if (siblings.length >= 2) {
    candidates.push({
      cause: "correlated",
      title: "Entrada em bloco",
      detail: `Fechou no mesmo minuto que ${siblings.length} outras posições do mesmo lado. Uma só vela levou-as todas: o risco somado era muito maior do que parecia.`,
      fix: robot ? (fixRisk(robot) ?? fixFilter(robot)) : null,
    });
  }

  if (minutes > 0 && minutes <= 45) {
    candidates.push({
      cause: "quick_stop",
      title: "Stop apanhado pelo ruído",
      detail: `Saiu em ${minutes} minutos com ${pnlPct.toFixed(2)}%. O preço não chegou a andar na direção do sinal: foi oscilação, não reversão.`,
      fix: robot ? (fixTimeframe(robot) ?? fixRisk(robot) ?? fixFilter(robot)) : null,
    });
  }

  if (robot && !robot.breakeven && minutes >= 180 && pnlPct > -1.2) {
    candidates.push({
      cause: "no_protection",
      title: "Devolveu o que estava a ganhar",
      detail: `Esteve ${Math.round(minutes / 60)} h aberta e fechou em ${pnlPct.toFixed(2)}%. Sem proteção no zero, o lucro que passou por 1R voltou todo atrás.`,
      fix: fixBreakeven(robot) ?? fixRisk(robot),
    });
  }

  if (robot && (robot.min_confirmations ?? 9) < 11) {
    candidates.push({
      cause: "permissive",
      title: "Filtro permissivo",
      detail: `O ${robot.name} entra a partir de ${robot.min_confirmations ?? 9}/12 confirmações. Entradas abaixo de 11/12 são as que mais acabam no stop.`,
      fix: fixFilter(robot),
    });
  }

  candidates.push({
    cause: "risk",
    title: "Peso demasiado alto para o sinal",
    detail: `Perdeu ${Math.abs(pnlPct).toFixed(2)}% do preço de entrada (${pnl.toFixed(2)} na conta). O sinal não era dos mais fortes e o risco por trade não o compensou.`,
    fix: robot ? (fixRisk(robot) ?? fixFilter(robot)) : null,
  });

  const chosen = candidates.find((item) => item.fix) ?? candidates[0];

  return {
    cause: chosen.cause,
    title: chosen.title,
    detail: chosen.detail,
    fix: chosen.fix ?? null,
    metrics: {
      minutes,
      pnl: Number(pnl.toFixed(2)),
      pnl_pct: Number(pnlPct.toFixed(2)),
      symbol_trades: symbolRows.length,
      symbol_win_rate: symbolRate,
      siblings: siblings.length,
      robot: robot?.name ?? null,
      pair: pairLabel(position),
    },
  };
}