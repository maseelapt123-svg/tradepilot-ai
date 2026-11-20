import { createServerFn } from "@tanstack/react-start";
import { requireUser } from "@/lib/auth-middleware";

const TZ = "Europe/Lisbon";

function dayKeyOf(iso) {
  return new Date(iso).toLocaleDateString("sv-SE", { timeZone: TZ });
}

// Segunda-feira da semana de hoje, na mesma chave de dia (aaaa-mm-dd).
function startOfWeekKey(todayKey) {
  const [year, month, day] = todayKey.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
}

function summarize(rows, fromKey, starting) {
  const byDay = new Map();
  let pnl = 0;
  let trades = 0;

  for (const row of rows) {
    const key = dayKeyOf(row.closed_at);
    if (key < fromKey) continue;
    const value = Number(row.pnl) || 0;
    pnl += value;
    trades += 1;
    byDay.set(key, (byDay.get(key) ?? 0) + value);
  }

  const days = [...byDay.values()];
  return {
    pnl: Number(pnl.toFixed(2)),
    pct: starting ? Number(((pnl / starting) * 100).toFixed(2)) : 0,
    trades,
    positiveDays: days.filter((value) => value > 0).length,
    negativeDays: days.filter((value) => value < 0).length,
  };
}

export const getPerformanceSummary = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const sdk = context.getBase44();
    const today = new Date().toLocaleDateString("sv-SE", { timeZone: TZ });
    const weekKey = startOfWeekKey(today);
    const monthKey = `${today.slice(0, 7)}-01`;

    const [closedPage, portfolios] = await Promise.all([
      sdk.entities.Position.filter({ status: "closed" }, { sort: "-closed_at", limit: 500 }),
      sdk.entities.Portfolio.list(),
    ]);

    const rows = (closedPage.items ?? closedPage ?? []).filter((row) => row.closed_at);
    const starting = Number(portfolios?.[0]?.starting_balance) || 10000;

    return {
      day: summarize(rows, today, starting),
      week: summarize(rows, weekKey, starting),
      month: summarize(rows, monthKey, starting),
      starting,
    };
  });