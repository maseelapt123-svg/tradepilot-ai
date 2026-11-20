import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireUser } from "@/lib/auth-middleware";
import { MT_DEFAULT_SETTINGS, loadMtAccount, mtDayKey, newBridgeToken } from "@/lib/mt-bridge.server";
import {
  createCloudAccount,
  deployCloudAccount,
  metaApiReady,
  removeCloudAccount,
  runCloudBridge,
} from "@/lib/metaapi.server";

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
      cloudReady: metaApiReady(),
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

/**
 * Liga a conta MetaTrader pela MetaAPI: cria a conta na nuvem, publica-a e guarda
 * o id. A password do broker vai só para a MetaAPI, nunca fica na base de dados.
 */
export const connectMetaApiAccount = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      platform: z.enum(["mt4", "mt5"]),
      login: z.string().regex(/^\d{3,20}$/),
      password: z.string().min(3).max(64),
      server: z.string().min(2).max(64),
    }),
  )
  .handler(async ({ data, context }) => {
    const sdk = context.getBase44();
    const existing =
      (await loadMtAccount(sdk)) ??
      (await sdk.entities.MtAccount.create({
        ...MT_DEFAULT_SETTINGS,
        bridge_token: newBridgeToken(),
        day_key: mtDayKey(),
      }));

    if (existing.metaapi_account_id) {
      await removeCloudAccount(existing.metaapi_account_id).catch(() => null);
    }

    const created = await createCloudAccount({
      platform: data.platform,
      login: data.login,
      password: data.password,
      server: data.server,
      name: `Meridian ${data.login}`,
      magic: Number(existing.magic) || 730045,
    });

    await deployCloudAccount(created.id).catch(() => null);

    return sdk.entities.MtAccount.update(existing.id, {
      connection: "metaapi",
      metaapi_account_id: created.id,
      metaapi_platform: data.platform,
      metaapi_status: "CONNECTING",
      metaapi_region: "",
      metaapi_error: "",
      account_login: Number(data.login),
      broker_server: data.server,
      last_seen_at: null,
    });
  });

export const disconnectMetaApiAccount = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const sdk = context.getBase44();
    const account = await loadMtAccount(sdk);
    if (!account) throw Object.assign(new Error("Ponte não configurada"), { status: 404 });

    if (account.metaapi_account_id) {
      await removeCloudAccount(account.metaapi_account_id).catch(() => null);
    }

    return sdk.entities.MtAccount.update(account.id, {
      connection: "ea",
      metaapi_account_id: "",
      metaapi_status: "",
      metaapi_region: "",
      metaapi_error: "",
      metaapi_last_sync: null,
      last_seen_at: null,
    });
  });

export const syncMetaApiNow = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const sdk = context.getBase44();
    const account = await loadMtAccount(sdk);
    if (!account || account.connection !== "metaapi" || !account.metaapi_account_id) {
      throw Object.assign(new Error("Sem conta MetaAPI ligada"), { status: 404 });
    }
    const result = await runCloudBridge(sdk);
    return { result, account: await loadMtAccount(sdk) };
  });