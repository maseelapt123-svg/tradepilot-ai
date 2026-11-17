import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireUser } from "@/lib/auth-middleware";
import { runSimulation } from "@/lib/simulator.server";

export const runSimulationFn = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      period: z.enum(["1d", "7d", "1m", "6m", "12m"]),
      balance: z.number().min(100).max(10_000_000),
      spread: z.boolean().optional(),
      compound: z.boolean().optional(),
      aiFilter: z.boolean().optional(),
    }),
  )
  .handler(async ({ data }) =>
    runSimulation({
      period: data.period,
      balance: data.balance,
      spread: !!data.spread,
      compound: !!data.compound,
      aiFilter: !!data.aiFilter,
    }),
  );