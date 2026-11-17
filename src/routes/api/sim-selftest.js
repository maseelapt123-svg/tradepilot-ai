import { createFileRoute } from "@tanstack/react-router";
import { runSimulation } from "@/lib/simulator.server";

export const Route = createFileRoute("/api/sim-selftest")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const period = new URL(request.url).searchParams.get("period") || "1m";
        const run = await runSimulation({
          period,
          balance: 10000,
          spread: true,
          compound: true,
          aiFilter: false,
        });
        return Response.json({
          period: run.period,
          timeframe: run.timeframe,
          trades: run.trades,
          symbols: run.symbols,
          net_pnl: run.net_pnl,
          return_pct: run.return_pct,
          win_rate: run.win_rate,
          max_dd: run.max_dd,
          curve_points: run.curve.length,
          recent: run.recent.slice(0, 3),
          live_share: run.live_share,
          duration_ms: run.duration_ms,
        });
      },
    },
  },
});