import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireUser } from "@/lib/auth-middleware";
import { ensureRobots } from "@/lib/portfolio.server";
import { diagnoseRed } from "@/lib/red-analysis.server";

async function loadContext(sdk, position) {
  const [page, robots] = await Promise.all([
    sdk.entities.Position.filter({ status: "closed" }, { sort: "-closed_at", limit: 400 }),
    ensureRobots(sdk),
  ]);
  const history = Array.isArray(page) ? page : (page.items ?? []);
  const robot = robots.find((item) => item.key === position.robot) ?? null;
  return { history, robot };
}

export const analyzeRedFn = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().min(1).max(64) }))
  .middleware([requireUser])
  .handler(async ({ data, context }) => {
    const sdk = context.getBase44();
    const position = await sdk.entities.Position.get(data.id);
    const { history, robot } = await loadContext(sdk, position);
    const diagnosis = diagnoseRed({ position, history, robot });
    // Guardar a causa é só anotação: se falhar, o diagnóstico continua válido.
    await sdk.entities.Position.update(position.id, { red_cause: diagnosis.title }).catch(() => null);
    return diagnosis;
  });

export const applyRedFixFn = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().min(1).max(64) }))
  .middleware([requireUser])
  .handler(async ({ data, context }) => {
    const sdk = context.getBase44();
    const position = await sdk.entities.Position.get(data.id);
    const { history, robot } = await loadContext(sdk, position);
    if (!robot) throw new Error("Esta posição não foi aberta por um robô");

    const diagnosis = diagnoseRed({ position, history, robot });
    if (!diagnosis.fix) throw new Error("Sem correção aplicável a esta entrada");

    await sdk.entities.Robot.update(robot.id, diagnosis.fix.patch);
    await sdk.entities.Position.update(position.id, {
      red_cause: diagnosis.title,
      fix_applied: diagnosis.fix.label,
    });

    return { robot: robot.name, label: diagnosis.fix.label, patch: diagnosis.fix.patch };
  });