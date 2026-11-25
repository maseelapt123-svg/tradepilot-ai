import { createFileRoute } from "@tanstack/react-router";
import { compareManage } from "@/lib/simulator.server";
import { decodeResults } from "@/lib/optimizer-format";
import { LIVE_TIMEFRAMES } from "@/lib/timeframes";

// Bancada de testes: pega no último resultado do otimizador (as 62 setups já testadas
// em todos os pares e timeframes) e simula todas as combinações possíveis de universo
// de setups, conjunto de timeframes e gestão de saída (TP1 / break even).
// Serve para escolher, com números, o que dá mais lucro — não é usado pela app.

const UNIVERSES = {
  todos: (rows) => ({ rows, removeNegatives: false }),
  lucrativos: (rows) => ({ rows, removeNegatives: true }),
  aprovados: (rows) => ({ rows: rows.filter((row) => row.approved), removeNegatives: true }),
  positivos: (rows) => ({ rows: rows.filter((row) => (row.netPct ?? 0) > 0), removeNegatives: true }),
};

const TF_SETS = {
  live: LIVE_TIMEFRAMES,
  core: ["30m", "1h", "2h", "4h"],
  fast: ["30m", "1h", "2h"],
  slow: ["4h", "6h", "1d", "1w"],
};

export const Route = createFileRoute("/api/sim-bench")({
  server: {
    handlers: {
      GET: async ({ request, context }) => {
        const started = Date.now();
        const url = new URL(request.url);
        const period = url.searchParams.get("period") ?? "7d";
        const balance = Number(url.searchParams.get("balance") ?? 10000);
        const onlyUniverses = url.searchParams.get("universes");
        const onlyTfsets = url.searchParams.get("tfsets");

        const page = await context.getBase44().entities.OptimizerRun.list({ sort: "-created_date", limit: 1 });
        const runs = Array.isArray(page) ? page : page.items;
        if (!runs.length) return Response.json({ error: "Sem corrida do otimizador" }, { status: 400 });

        const decoded = { ...runs[0], ...decodeResults(runs[0].results_json) };
        const allRows = decoded.results ?? [];

        const universeKeys = onlyUniverses ? onlyUniverses.split(",") : Object.keys(UNIVERSES);
        const tfsetKeys = onlyTfsets ? onlyTfsets.split(",") : Object.keys(TF_SETS);
        // Vários conjuntos de timeframes numa só chamada: separados por ";" (c0, c1, …).
        const customTimeframes = url.searchParams.get("timeframes");
        if (customTimeframes) {
          customTimeframes.split(";").forEach((set, index) => {
            const tfs = set.split(",").filter((tf) => LIVE_TIMEFRAMES.includes(tf));
            if (tfs.length) TF_SETS[`c${index}`] = tfs;
          });
        }

        const rows = [];
        for (const universeKey of universeKeys) {
          const build = UNIVERSES[universeKey];
          if (!build) continue;
          const universe = build(allRows);
          if (!universe.rows.length) continue;
          for (const tfsetKey of tfsetKeys) {
            const timeframes = TF_SETS[tfsetKey];
            if (!timeframes) continue;
            const sim = await compareManage({
              period,
              balance,
              timeframes,
              mode: "optimized",
              optimized: universe.rows,
              removeNegatives: universe.removeNegatives,
              compound: true,
              spread: true,
              aiFilter: false,
              runId: `${runs[0].id}-${universeKey}-${tfsetKey}`,
            });
            sim.rows.forEach((row) => {
              rows.push({
                universe: universeKey,
                tfsets: tfsetKey,
                manage: row.variant,
                trades: row.trades,
                win_rate: row.win_rate,
                net_pnl: row.net_pnl,
                return_pct: row.return_pct,
                max_dd: row.max_dd,
                profit_factor: row.profit_factor,
                setups: sim.setups_tested,
              });
            });
          }
        }

        rows.sort((a, b) => b.net_pnl - a.net_pnl);
        return Response.json({
          period,
          balance,
          optimizer_run: runs[0].ran_at,
          approved: runs[0].approved,
          duration_ms: Date.now() - started,
          rows: rows.slice(0, 40),
          total: rows.length,
        });
      },
    },
  },
});