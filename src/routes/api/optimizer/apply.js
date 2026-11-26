import { createFileRoute } from "@tanstack/react-router";
import { requireUserRoute } from "@/lib/auth-middleware";
import { decodeResults } from "@/lib/optimizer-format";
import { buildSetupPatch } from "@/lib/optimizer-shared";

// Aplica aos robôs o plano de uma corrida do otimizador já guardada (por omissão, a
// mais recente). Serve para voltar a uma configuração anterior sem repetir a otimização.
export const Route = createFileRoute("/api/optimizer/apply")({
  server: {
    middleware: [requireUserRoute],
    handlers: {
      POST: async ({ request, context }) => {
        if (context.user.role !== "admin") {
          return Response.json({ error: "Forbidden" }, { status: 403 });
        }

        const body = await request.json().catch(() => ({}));
        const admin = context.getBase44().asServiceRole;
        const row = body?.run_id
          ? await admin.entities.OptimizerRun.get(body.run_id)
          : (await admin.entities.OptimizerRun.list("-created_date", 1))[0];
        if (!row) return Response.json({ error: "Sem corrida do otimizador" }, { status: 404 });

        const run = { ...row, ...decodeResults(row.results_json) };
        const picked = buildSetupPatch(run.results ?? [], run);
        if (!picked) return Response.json({ error: "Sem setup para aplicar" }, { status: 422 });

        const robots = await admin.entities.Robot.list();
        await Promise.all(robots.map((robot) => admin.entities.Robot.update(robot.id, picked.patch)));

        return Response.json({
          run_at: row.ran_at ?? row.created_date,
          approved: row.approved,
          setup: picked.setup,
          setups: picked.setups,
          strategies: picked.strategies,
          timeframes: picked.timeframes,
          pairs: picked.pairs,
          patterns: picked.patterns,
          avoided: picked.avoided,
          robots: robots.length,
        });
      },
    },
  },
});