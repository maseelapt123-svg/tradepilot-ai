import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireUser } from "@/lib/auth-middleware";
import { compareManage, runSimulation } from "@/lib/simulator.server";
import { decodeResults } from "@/lib/optimizer-format";

const TIMEFRAME = z.enum(["1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "6h", "1d", "1w"]);

function parseRun(row) {
  return decodeResults(row.results_json).results;
}

export const runSimulationFn = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      period: z.enum(["1d", "7d", "1m", "6m", "12m"]),
      balance: z.number().min(100).max(10_000_000),
      timeframes: z.array(TIMEFRAME).min(1).max(11).optional(),
      mode: z.enum(["optimized", "all"]).optional(),
      spread: z.boolean().optional(),
      compound: z.boolean().optional(),
      aiFilter: z.boolean().optional(),
      removeNegatives: z.boolean().optional(),
      manage: z.enum(["none", "tp1", "be", "both"]).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const sdk = context.getBase44();
    const rows = await sdk.entities.OptimizerRun.list("-created_date", 1);
    const optimized = rows.length ? parseRun(rows[0]) : [];

    return runSimulation({
      removeNegatives: !!data.removeNegatives,
      runId: rows[0]?.id ?? "",
      period: data.period,
      balance: data.balance,
      timeframes: data.timeframes,
      mode: data.mode ?? "optimized",
      optimized,
      spread: !!data.spread,
      compound: !!data.compound,
      aiFilter: !!data.aiFilter,
      manage: data.manage ?? "none",
    });
  });

// Mesma simulação com e sem TP1 e break even, para ver qual rende mais.
export const compareManageFn = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      period: z.enum(["1d", "7d", "1m", "6m", "12m"]),
      balance: z.number().min(100).max(10_000_000),
      timeframes: z.array(TIMEFRAME).min(1).max(11).optional(),
      mode: z.enum(["optimized", "all"]).optional(),
      spread: z.boolean().optional(),
      compound: z.boolean().optional(),
      aiFilter: z.boolean().optional(),
      removeNegatives: z.boolean().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const sdk = context.getBase44();
    const rows = await sdk.entities.OptimizerRun.list("-created_date", 1);
    const optimized = rows.length ? parseRun(rows[0]) : [];

    return compareManage({
      removeNegatives: !!data.removeNegatives,
      runId: rows[0]?.id ?? "",
      period: data.period,
      balance: data.balance,
      timeframes: data.timeframes,
      mode: data.mode ?? "optimized",
      optimized,
      spread: !!data.spread,
      compound: !!data.compound,
      aiFilter: !!data.aiFilter,
    });
  });