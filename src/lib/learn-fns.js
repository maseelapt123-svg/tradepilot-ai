import { createServerFn } from "@tanstack/react-start";
import { requireUser } from "@/lib/auth-middleware";
import { runAutoLearn } from "@/lib/auto-learn.server";
import { listPositions } from "@/lib/portfolio.server";
import { trustedFromRows } from "@/lib/trusted-pairs";

export const runLearnFn = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .handler(async ({ context }) => runAutoLearn(context.getBase44()));

export const getLearnStatusFn = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const sdk = context.getBase44();
    const page = await sdk.entities.LearningRun.list({ sort: "-ran_at", limit: 1 });
    const positions = await listPositions(sdk);
    const trusted = [...trustedFromRows(positions.filter((row) => row.status === "closed"))].map(
      ([symbol, rate]) => ({ symbol, rate }),
    );
    return { last: page?.items?.[0] ?? null, trusted };
  });