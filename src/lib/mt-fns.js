import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireUser } from "@/lib/auth-middleware";
import { MT_DEFAULT_SETTINGS, loadMtAccount, mtDayKey, newBridgeToken } from "@/lib/mt-bridge.server";
import {
  createCloudAccount,
  deployCloudAccount,
  metaApiReady,
  readCloudAccount,
  reconnectCloudAccount,
  runCloudBridge,
  undeployCloudAccount,
  updateCloudAccountCredentials,
} from "@/lib/metaapi.server";

const Settings = z.object({
  enabled: z.boolean().optional(),
  mode: z.enum(["demo", "real"]).optional(),
  auto_send: z.boolean().optional(),
  risk_per_trade: z.number().min(0.1).max(2).optional(),
  lot_mode: z.enum(["risk", "fixed"]).optional(),
  fixed_lot: z.number().min(0.01).max(100).optional(),
  max_lot: z.number().min(0.01).max(100).optional(),
  max_positions: z.number().min(1).max(50).optional(),
  max_daily_loss_pct: z.number().min(0.5).max(50).optional(),
  daily_target_pct: z.number().min(0.5).max(20).optional(),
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
 * Liga uma conta que já existe no espaço da MetaAPI do token: lê os dados da conta
 * na nuvem e guarda o id. A conta é criada e alimentada no painel da MetaAPI.
 */
export const linkMetaApiAccount = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ accountId: z.string().regex(/^[0-9a-fA-F-]{20,40}$/) }))
  .handler(async ({ data, context }) => {
    const sdk = context.getBase44();
    const existing =
      (await loadMtAccount(sdk)) ??
      (await sdk.entities.MtAccount.create({
        ...MT_DEFAULT_SETTINGS,
        bridge_token: newBridgeToken(),
        day_key: mtDayKey(),
      }));

    const cloud = await readCloudAccount(data.accountId);

    return sdk.entities.MtAccount.update(existing.id, {
      connection: "metaapi",
      metaapi_account_id: data.accountId,
      metaapi_platform: cloud?.platform === "mt4" ? "mt4" : "mt5",
      metaapi_status: cloud?.connectionStatus ?? "CONNECTING",
      metaapi_region: cloud?.region ?? "",
      metaapi_error: "",
      account_login: Number(cloud?.login) || null,
      broker_server: cloud?.server ?? "",
      last_seen_at: null,
    });
  });

/**
 * Cria a conta na MetaAPI a partir do login, servidor e password do MT5 e liga-a
 * à app. A password segue direto para a nuvem e não fica guardada.
 */
export const createMetaApiAccountFn = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      login: z.string().regex(/^\d{3,12}$/),
      server: z.string().min(3).max(60),
      password: z.string().min(1).max(64),
      platform: z.enum(["mt4", "mt5"]).optional(),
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

    const platform = data.platform ?? existing.metaapi_platform ?? "mt5";
    const previousId = existing.metaapi_account_id;

    let cloud = null;
    try {
      cloud = await createCloudAccount({
        platform,
        login: data.login,
        password: data.password,
        server: data.server,
        name: "TradePilot",
        magic: Number(existing.magic) || 730045,
      });
    } catch (error) {
      const raw = String(error?.message ?? "");
      const noAccess = /do not have access|resources/i.test(raw);
      return sdk.entities.MtAccount.update(existing.id, {
        metaapi_error: noAccess
          ? "A MetaAPI recusou a criação: o plano desta conta não tem acesso a servidores de broker. Ativa o plano em app.metaapi.cloud e tenta outra vez."
          : raw.slice(0, 200) || "A MetaAPI recusou a criação da conta.",
      });
    }

    const accountId = cloud?.id ?? cloud?._id;
    // A conta antiga deixa de ser publicada para não ocupar um lugar na MetaAPI.
    if (previousId && previousId !== accountId) await undeployCloudAccount(previousId).catch(() => null);
    await deployCloudAccount(accountId).catch(() => null);
    const cloudState = await readCloudAccount(accountId).catch(() => null);

    return sdk.entities.MtAccount.update(existing.id, {
      connection: "metaapi",
      metaapi_account_id: accountId,
      metaapi_platform: platform,
      metaapi_region: cloudState?.region ?? cloud?.region ?? "",
      metaapi_status: cloudState?.connectionStatus ?? "CONNECTING",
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

/**
 * Envia a password do MT5 para a conta já existente na MetaAPI e volta a tentar a
 * ligação. A password segue direto para a nuvem e não é guardada na app.
 */
export const saveMetaApiCredentials = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      login: z.string().regex(/^\d{3,12}$/).optional(),
      server: z.string().min(3).max(60).optional(),
      password: z.string().min(1).max(64),
    }),
  )
  .handler(async ({ data, context }) => {
    const sdk = context.getBase44();
    const account = await loadMtAccount(sdk);
    if (!account?.metaapi_account_id) throw Object.assign(new Error("Sem conta MetaAPI ligada"), { status: 404 });

    const login = data.login ?? (account.account_login ? String(account.account_login) : undefined);
    const server = data.server ?? (account.broker_server || undefined);

    try {
      await updateCloudAccountCredentials(account.metaapi_account_id, {
        login,
        password: data.password,
        server,
      });
    } catch (error) {
      const raw = String(error?.message ?? "");
      const noAccess = /do not have access|resources/i.test(raw);
      return sdk.entities.MtAccount.update(account.id, {
        metaapi_error: noAccess
          ? "A MetaAPI recusou a conta: o plano desta conta não tem acesso a servidores de broker. Confirma o plano em app.metaapi.cloud ou usa a ponte EA."
          : raw.slice(0, 200) || "A MetaAPI recusou as credenciais.",
      });
    }

    // A MetaAPI só volta a autenticar no broker depois de retirar e publicar a conta.
    const cloud = await reconnectCloudAccount(account.metaapi_account_id);
    const status = cloud?.connectionStatus ?? "CONNECTING";

    return sdk.entities.MtAccount.update(account.id, {
      metaapi_status: status,
      metaapi_error:
        status === "CONNECTED"
          ? ""
          : "A MetaAPI ainda não conseguiu autenticar no broker. Confirma o servidor exatamente como aparece no MT5 e usa a password principal da conta (não a do investidor).",
      account_login: login ? Number(login) : account.account_login,
      broker_server: server ?? account.broker_server,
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