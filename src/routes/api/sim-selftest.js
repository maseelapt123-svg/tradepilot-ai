import { createFileRoute } from "@tanstack/react-router";
import { runSimulation } from "@/lib/simulator.server";

export const Route = createFileRoute("/api/sim-selftest")({
  server: {
    handlers: {
      GET: async ({ request, context }) => {
        const params = new URL(request.url).searchParams;
        const rows = await context.getBase44().asServiceRole.entities.OptimizerRun.list("-created_date", 1);
        let optimized = [];
        try {
          optimized = JSON.parse(rows[0]?.results_json || "[]");
        } catch {
          optimized = [];
        }
        const run = await runSimulation({
          period: params.get("period") || "1m",
          balance: 10000,
          timeframes: ["5m", "15m", "30m", "1h", "4h", "1d", "1w"],
          mode: params.get("mode") || "optimized",
          optimized,
          spread: true,
          compound: true,
          aiFilter: params.get("ai") === "1",
        });
        return Response.json({
          optimized: run.optimized,
          trades: run.trades,
          symbols: run.symbols,
          return_pct: run.return_pct,
          win_rate: run.win_rate,
          max_dd: run.max_dd,
          setups_tested: run.setups_tested,
          duration_ms: run.duration_ms,
          timeframes: run.timeframes,
          setups: run.setups.slice(0, 3),
        });
      },
    },
  },
});