import { createFileRoute } from "@tanstack/react-router";
import { requireUserRoute } from "@/lib/auth-middleware";
import { runOptimizer } from "@/lib/optimizer.server";
import { buildSetupPatch, persistOptimizerRun } from "@/lib/optimizer-shared";

// Chamado pelo workflow semanal: corre o otimizador sobre os dados mais recentes,
// guarda a corrida e aplica o melhor setup aos robôs.
export const Route = createFileRoute("/api/optimizer/reoptimize")({
  server: {
    middleware: [requireUserRoute],
    handlers: {
      POST: async ({ context }) => {
        if (context.user.role !== "admin") {
          return Response.json({ error: "Forbidden" }, { status: 403 });
        }

        const sdk = context.getBase44();
        const run = await runOptimizer();
        const saved = await persistOptimizerRun(sdk, run);

        const picked = buildSetupPatch(run.results, run);
        let robots = 0;
        if (picked) {
          const admin = sdk.asServiceRole;
          const all = await admin.entities.Robot.list();
          await Promise.all(all.map((robot) => admin.entities.Robot.update(robot.id, picked.patch)));
          robots = all.length;
        }

        return Response.json({
          run_id: saved.id,
          approved: run.approved,
          summary: run.summary,
          best: run.best?.label ?? null,
          setup: picked?.setup ?? null,
          setups: picked?.setups ?? 0,
          strategies: picked?.strategies ?? 0,
          pairs: picked?.pairs ?? 0,
          timeframes: picked?.timeframes ?? [],
          patterns: picked?.patterns ?? 0,
          avoided: picked?.avoided ?? 0,
          robots,
          duration_ms: run.duration_ms,
        });
      },
    },
  },
});