import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireUser } from "@/lib/auth-middleware";
import { MT_DEFAULT_SETTINGS, loadMtAccount, mtDayKey, newBridgeToken } from "@/lib/mt-bridge.server";

const Settings = z.object({
  enabled: z.boolean().optional(),
  mode: z.enum(["demo", "real"]).optional(),
  auto_send: z.boolean().optional(),
  risk_per_trade: z.number().min(0.1).max(10).optional(),
  lot_mode: z.enum(["risk", "fixed"]).optional(),
  fixed_lot: z.number().min(0.01).max(100).optional(),
  max_lot: z.number().min(0.01).max(100).optional(),
  max_positions: z.number().min(1).max(50).optional(),
  max_daily_loss_pct: z.number().min(0.5).max(50).optional(),
  max_spread_points: z.number().min(1).max(500).optional(),
  adjust_for_spread: z.boolean().optional(),
  min_rr: z.number().min(0.5).max(10).optional(),
  deviation_points: z.number().min(1).max(300).optional(),
});

export const getMtState = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const sdk = context.getBase44();
    let account = await loadMtAccount(sdk);
    if (!account) {
      account = await sdk.entities.MtAccount.create({
        ...MT_DEFAULT_SETTINGS,
        bridge_token: newBridgeToken(),
        day_key: mtDayKey(),
      });
    }

    const orders = await sdk.entities.MtOrder.list("-created_date", 60);

    // Ordens que o MT5 nunca confirmou não podem bloquear o limite de posições.
    const now = Date.now();
    const stale = orders.filter(
      (order) =>
        ["pending", "sent"].includes(order.status) &&
        order.expires_at &&
        new Date(order.expires_at).getTime() < now,
    );
    if (stale.length) {
      await Promise.all(
        stale.map((order) =>
          sdk.entities.MtOrder.update(order.id, { status: "expired", message: "expirou sem resposta do MT5" }),
        ),
      );
    }
    const staleIds = new Set(stale.map((order) => order.id));
    const current = orders.map((order) => (staleIds.has(order.id) ? { ...order, status: "expired" } : order));

    const pending = current.filter((order) => ["pending", "sent"].includes(order.status));
    const open = current.filter((order) => order.status === "filled");

    return {
      account,
      orders: current,
      stats: {
        pending: pending.length,
        open: open.length,
        waitingSpread: pending.filter((order) => (order.message ?? "").startsWith("spread")).length,
      },
    };
  });

export const saveMtSettings = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(Settings)
  .handler(async ({ data, context }) => {
    const sdk = context.getBase44();
    const account = await loadMtAccount(sdk);
    if (!account) {
      return sdk.entities.MtAccount.create({
        ...MT_DEFAULT_SETTINGS,
        ...data,
        bridge_token: newBridgeToken(),
        day_key: mtDayKey(),
      });
    }
    return sdk.entities.MtAccount.update(account.id, data);
  });

export const resetBridgeTokenFn = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const sdk = context.getBase44();
    const account = await loadMtAccount(sdk);
    if (!account) throw Object.assign(new Error("Ponte não configurada"), { status: 404 });
    return sdk.entities.MtAccount.update(account.id, { bridge_token: newBridgeToken(), last_seen_at: null });
  });

export const cancelMtOrder = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ id: z.string().min(1).max(64) }))
  .handler(async ({ data, context }) => {
    const sdk = context.getBase44();
    const order = await sdk.entities.MtOrder.get(data.id);
    if (!order || !["pending", "sent"].includes(order.status)) return order;
    return sdk.entities.MtOrder.update(order.id, { status: "cancelled", message: "cancelada na app" });
  });

export const retryMtOrder = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ id: z.string().min(1).max(64) }))
  .handler(async ({ data, context }) => {
    const sdk = context.getBase44();
    const order = await sdk.entities.MtOrder.get(data.id);
    if (!order || !["rejected", "expired", "cancelled"].includes(order.status)) return order;
    return sdk.entities.MtOrder.update(order.id, {
      status: "pending",
      message: "",
      attempts: 0,
      expires_at: new Date(Date.now() + 20 * 60_000).toISOString(),
    });
  });