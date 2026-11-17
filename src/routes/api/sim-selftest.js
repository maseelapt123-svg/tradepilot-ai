import { createFileRoute } from "@tanstack/react-router";
import { runOptimizer } from "@/lib/optimizer.server";
import { runSimulation } from "@/lib/simulator.server";

export const Route = createFileRoute("/api/sim-selftest")({
  server: {
    handlers: {
      GET: async ({ request, context }) => {
        const url = new URL(request.url);
        const t0 = Date.now();
        const opt = await runOptimizer();
        const t1 = Date.now();
        const payload = JSON.stringify(opt.results);

        const sdk = context.getBase44().asServiceRole;
        let saved = "ok";
        let id = "";
        try {
          const rec = await sdk.entities.OptimizerRun.create({
            ran_at: opt.ran_at,
            scope: opt.scope,
            combinations: opt.combinations,
            approved: opt.approved,
            best: opt.best?.label ?? "",
            duration_ms: opt.duration_ms,
            live_share: opt.liveShare,
            results_json: payload,
          });
          id = rec.id;
        } catch (e) {
          saved = `ERRO: ${String(e?.message ?? e).slice(0, 120)}`;
        }

        const sim = await runSimulation({
          period: url.searchParams.get("period") ?? "1m",
          balance: 10000,
          timeframes: ["5m", "15m", "30m", "1h", "4h", "1d", "1w"],
          mode: "optimized",
          optimized: opt.results,
          removeNegatives: true,
          runId: id,
          spread: true,
          compound: true,
          aiFilter: false,
        });
        if (id) await sdk.entities.OptimizerRun.delete(id);

        return Response.json({
          optimizer_ms: t1 - t0,
          payload_len: payload.length,
          saved,
          approved: opt.approved,
          positive: opt.positive,
          targets_total: opt.targets_total,
          best: opt.best,
          sample_targets: opt.results[0]?.targets?.slice(0, 4),
          sim: {
            setups_tested: sim.setups_tested,
            removed_setups: sim.removed_setups,
            trades: sim.trades,
            win_rate: sim.win_rate,
            return_pct: sim.return_pct,
            max_dd: sim.max_dd,
          },
        });
      },
    },
  },
});