import { createFileRoute } from "@tanstack/react-router";
import { runOptimizer } from "@/lib/optimizer.server";
import { runSimulation } from "@/lib/simulator.server";

export const Route = createFileRoute("/api/sim-selftest")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const neg = url.searchParams.get("neg") !== "0";
        const t0 = Date.now();
        const opt = await runOptimizer();
        const t1 = Date.now();
        const sim = await runSimulation({
          period: url.searchParams.get("period") ?? "1m",
          balance: 10000,
          timeframes: ["5m", "15m", "30m", "1h", "4h", "1d", "1w"],
          mode: "optimized",
          optimized: opt.results,
          removeNegatives: neg,
          runId: String(t1),
          spread: true,
          compound: true,
          aiFilter: false,
        });
        return Response.json({
          optimizer: {
            approved: opt.approved,
            positive: opt.positive,
            targets_total: opt.targets_total,
            best: opt.best,
            ms: opt.duration_ms,
          },
          sample: opt.results
            .filter((r) => r.target_count === 0)
            .map((r) => `${r.n} ${r.name} ${r.netPct}`)
            .slice(0, 5),
          neg,
          sim: {
            setups_tested: sim.setups_tested,
            removed_setups: sim.removed_setups,
            targets_only: sim.targets_only,
            trades: sim.trades,
            win_rate: sim.win_rate,
            return_pct: sim.return_pct,
            max_dd: sim.max_dd,
            profit_factor: sim.profit_factor,
            final_balance: sim.final_balance,
            duration_ms: sim.duration_ms,
            timeframes: sim.timeframes.map((t) => `${t.timeframe}:${t.trades}t ${t.return_pct}%`),
            setups: sim.setups,
          },
          total_ms: Date.now() - t0,
        });
      },
    },
  },
});