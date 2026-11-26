import { loadQuoteMap } from "@/lib/market-data.server";

export const STARTING_BALANCE = 10000;

// Teto de risco por trade: nenhuma entrada arrisca mais do que 2% do capital,
// mesmo que a configuração do robô ou o formulário peçam mais.
export const MAX_RISK_PCT = 2;

// Pares com acerto acima de 65%: a exceção ao teto também vale na simulação — o
// tamanho sobe para 1,5× o risco do robô, com um máximo absoluto de 4%.
export const TRUSTED_RISK_BOOST = 1.5;
export const TRUSTED_MAX_RISK_PCT = 4;

export const DEFAULT_ROBOTS = [
  {
    key: "robo1",
    name: "Robô 1",
    enabled: true,
    risk_per_trade: 1,
    max_positions: 0,
    min_confirmations: 9,
    use_ai_filter: true,
    partial_tp: false,
    remove_negatives: true,
    auto_correct: true,
    pairs: [],
    description: "Robô principal: setups próprios, pares 12C e Sniper 20, sem limite de posições.",
  },
  {
    key: "robo2",
    name: "Robô 2",
    enabled: true,
    risk_per_trade: 0.5,
    max_positions: 15,
    min_confirmations: 9,
    use_ai_filter: false,
    partial_tp: true,
    remove_negatives: false,
    auto_correct: false,
    pairs: [],
    description: "Robô à parte com os setups escolhidos em «Vários pares», com o seu próprio risco.",
  },
];

export async function ensurePortfolio(sdk) {
  const rows = await sdk.entities.Portfolio.list();
  if (rows?.length) return rows[0];
  return sdk.entities.Portfolio.create({ starting_balance: STARTING_BALANCE, currency: "USD" });
}

export async function ensureRobots(sdk) {
  const rows = await sdk.entities.Robot.list();
  const existing = new Map(rows.map((robot) => [robot.key, robot]));
  const missing = DEFAULT_ROBOTS.filter((robot) => !existing.has(robot.key));
  if (missing.length) {
    const created = await sdk.entities.Robot.bulkCreate(missing);
    created.forEach((robot) => existing.set(robot.key, robot));
  }
  return DEFAULT_ROBOTS.map((robot) => existing.get(robot.key));
}

// Abertas e fechadas em separado: somar só as últimas 300 posições abertas deixava os
// lucros antigos de fora da conta (o capital e o acerto passavam a reflectir apenas os
// trades recentes) e fazia a conta parecer a cair quando estava a ganhar.
export async function listPositions(sdk) {
  const [openPage, closedPage] = await Promise.all([
    sdk.entities.Position.filter({ status: "open" }, { limit: 500 }),
    sdk.entities.Position.filter({ status: "closed" }, { sort: "-closed_at", limit: 1000 }),
  ]);
  return [...(openPage?.items ?? []), ...(closedPage?.items ?? [])];
}

// Uma cotação a uma distância impossível da entrada é dado avariado (série simulada ou
// fonte trocada): marcava a posição a um preço que não existe e inflacionava a conta.
// Cripto mexe-se muito, por isso tem um limite próprio.
const MARK_LIMIT = { cripto: 0.8 };
const MARK_LIMIT_DEFAULT = 0.3;

export function markPosition(position, quote) {
  const entry = Number(position.entry_price) || 0;
  const raw = Number(quote?.price);
  const limit = MARK_LIMIT[position.market] ?? MARK_LIMIT_DEFAULT;
  const sane = Number.isFinite(raw) && raw > 0 && entry > 0 && Math.abs(raw - entry) / entry <= limit;
  const markPrice = sane ? raw : position.entry_price;
  const diff = position.side === "short" ? position.entry_price - markPrice : markPrice - position.entry_price;
  const pnl = diff * position.size;
  return {
    ...position,
    mark_price: markPrice,
    live_pnl: Number(pnl.toFixed(2)),
    live_pct: position.entry_price ? Number(((diff / position.entry_price) * 100).toFixed(2)) : 0,
    notional: Number((markPrice * position.size).toFixed(2)),
  };
}

export function buildPortfolioView(portfolio, positions, quoteMap) {
  const open = positions
    .filter((p) => p.status === "open")
    .map((p) => markPosition(p, quoteMap.get(p.symbol)));
  const closed = positions.filter((p) => p.status === "closed");

  const realised = closed.reduce((sum, p) => sum + (p.pnl || 0), 0);
  const unrealised = open.reduce((sum, p) => sum + p.live_pnl, 0);
  const starting = portfolio?.starting_balance ?? STARTING_BALANCE;
  const equity = starting + realised + unrealised;
  const wins = closed.filter((p) => (p.pnl || 0) > 0).length;
  const losses = closed.filter((p) => (p.pnl || 0) < 0).length;

  const byRobot = (key) => {
    const robotClosed = closed.filter((p) => p.robot === key);
    const robotOpen = open.filter((p) => p.robot === key);
    const pnl = robotClosed.reduce((sum, p) => sum + (p.pnl || 0), 0) + robotOpen.reduce((sum, p) => sum + p.live_pnl, 0);
    const trades = robotClosed.length;
    const robotWins = robotClosed.filter((p) => (p.pnl || 0) > 0).length;
    return {
      key,
      pnl: Number(pnl.toFixed(2)),
      trades,
      open: robotOpen.length,
      winRate: trades ? Number(((robotWins / trades) * 100).toFixed(1)) : 0,
    };
  };

  const best = Math.max(realised, 0);
  let peak = starting;
  let equityCurve = starting;
  const curve = closed
    .slice()
    .reverse()
    .map((p) => {
      equityCurve += p.pnl || 0;
      peak = Math.max(peak, equityCurve);
      return { t: p.closed_at || p.updated_date, equity: equityCurve };
    });

  return {
    portfolio,
    open,
    closed,
    stats: {
      starting,
      equity: Number(equity.toFixed(2)),
      profit: Number((realised + unrealised).toFixed(2)),
      realised: Number(realised.toFixed(2)),
      unrealised: Number(unrealised.toFixed(2)),
      profitPct: starting ? Number((((realised + unrealised) / starting) * 100).toFixed(2)) : 0,
      winRate: closed.length ? Number(((wins / closed.length) * 100).toFixed(1)) : 0,
      trades: closed.length,
      wins,
      losses,
      openCount: open.length,
      maxDrawdown: peak > starting ? Number((((peak - equity) / peak) * 100).toFixed(2)) : 0,
      robot1: byRobot("robo1"),
      robot2: byRobot("robo2"),
      manual: byRobot("manual"),
      best,
      curve,
    },
  };
}

export async function loadPortfolioView(sdk) {
  const portfolio = await ensurePortfolio(sdk);
  const positions = await listPositions(sdk);
  const symbols = [...new Set(positions.filter((p) => p.status === "open").map((p) => p.symbol))];
  let quoteMap = new Map();
  if (symbols.length) {
    const all = await loadQuoteMap();
    quoteMap = new Map(symbols.map((symbol) => [symbol, all.get(symbol)]).filter(([, q]) => q));
  }
  return buildPortfolioView(portfolio, positions, quoteMap);
}

export function sizeByRisk(equity, riskPercent, price, stopLoss, trusted = false) {
  const base = Math.max(Number(riskPercent) || 0, 0.1);
  const pct = trusted
    ? Math.min(base * TRUSTED_RISK_BOOST, TRUSTED_MAX_RISK_PCT)
    : Math.min(base, MAX_RISK_PCT);
  const riskAmount = (equity * pct) / 100;
  const distance = Math.abs(price - stopLoss);
  if (!distance) return 1;
  const size = riskAmount / distance;
  return Number(Math.max(size, 0.0001).toFixed(4));
}