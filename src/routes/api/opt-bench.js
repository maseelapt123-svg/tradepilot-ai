import { createFileRoute } from "@tanstack/react-router";
import { runOptimizer } from "@/lib/optimizer.server";
import { runSimulation } from "@/lib/simulator.server";
import { TIMEFRAMES } from "@/lib/timeframes";

export const Route = createFileRoute("/api/opt-bench")({
  server: {
    handlers: {
      GET: async () => {
        const started = Date.now();
        const run = await runOptimizer();
        const sim = await runSimulation({
          period: "7d",
          balance: 10000,
          timeframes: TIMEFRAMES,
          mode: "optimized",
          optimized: run.results,
          removeNegatives: true,
          spread: true,
          compound: true,
          aiFilter: false,
        });

        return Response.json({
          duration_ms: run.duration_ms,
          load_ms: run.load_ms,
          wall_ms: Date.now() - started,
          combinations: run.combinations,
          datasets: run.datasets,
          strategies: run.results.length,
          approved: run.approved,
          payload: JSON.stringify(run.results).length,
          best: run.best?.label,
          sim: {
            timeframes: sim.timeframes.map((row) => `${row.timeframe}:${row.trades}`),
            trades: sim.trades,
            win_rate: sim.win_rate,
            return_pct: sim.return_pct,
            removed_setups: sim.removed_setups,
            setups_tested: sim.setups_tested,
            pairs: sim.pairs.length,
            duration_ms: sim.duration_ms,
          },
        });
      },
    },
  },
});