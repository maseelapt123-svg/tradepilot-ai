import { createFileRoute } from "@tanstack/react-router";

/**
 * Ponte do Expert Advisor no MetaTrader 5.
 * GET  -> fila de ordens em texto simples (id|symbol|side|sl|tp|rr|risk|fixed|max|spread|deviation|magic|mode|adjust)
 * POST -> relatório do EA: conta, spreads, resultados por ordem e tickets abertos.
 * Autenticação: ?token= (token da ponte, gerado por conta).
 */

const HEADER = "# Meridian MT5 · id|symbol|side|sl|tp|rr|risk|fixed|max|spread|deviation|magic|mode|adjust";

function num(value, digits = 5) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed.toFixed(digits) : "0";
}

async function findAccount(sdk, token) {
  if (!token || token.length < 16) return null;
  const rows = await sdk.asServiceRole.entities.MtAccount.filter({ bridge_token: token });
  return rows[0] ?? null;
}

function orderLine(order, account) {
  return [
    order.id,
    order.symbol,
    order.side,
    num(order.sl),
    num(order.tp),
    num(order.rr, 2),
    num(account.risk_per_trade, 2),
    account.lot_mode === "fixed" ? num(account.fixed_lot, 2) : "0",
    num(account.max_lot, 2),
    Math.round(Number(account.max_spread_points ?? 30)),
    Math.round(Number(account.deviation_points ?? 20)),
    Math.round(Number(account.magic ?? 730045)),
    account.mode ?? "demo",
    account.adjust_for_spread === false ? "0" : "1",
  ].join("|");
}

export const Route = createFileRoute("/api/mt/orders")({
  server: {
    handlers: {
      GET: async ({ request, context }) => {
        const token = new URL(request.url).searchParams.get("token") ?? "";
        const sdk = context.getBase44();
        const account = await findAccount(sdk, token);
        if (!account) return new Response("token inválido", { status: 401 });

        const now = Date.now();
        const pending = await sdk.asServiceRole.entities.MtOrder.filter({
          status: "pending",
          created_by_id: account.created_by_id,
        });
        const live = [];
        const expired = [];
        pending.forEach((order) => {
          const limit = order.expires_at ? new Date(order.expires_at).getTime() : 0;
          if (limit && limit <= now) expired.push(order);
          else live.push(order);
        });

        if (expired.length) {
          await Promise.all(
            expired.map((order) =>
              sdk.asServiceRole.entities.MtOrder.update(order.id, {
                status: "expired",
                message: "expirou sem ser executada",
              }),
            ),
          );
        }

        if (live.length) {
          const nowIso = new Date(now).toISOString();
          await Promise.all(
            live.map((order) =>
              sdk.asServiceRole.entities.MtOrder.update(order.id, {
                status: "sent",
                sent_at: nowIso,
                attempts: Number(order.attempts ?? 0) + 1,
              }),
            ),
          );
        }

        await sdk.asServiceRole.entities.MtAccount.update(account.id, {
          last_seen_at: new Date(now).toISOString(),
        });

        const body = [HEADER, ...live.map((order) => orderLine(order, account))].join("\n");
        return new Response(body, {
          headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
        });
      },

      POST: async ({ request, context }) => {
        const token = new URL(request.url).searchParams.get("token") ?? "";
        const sdk = context.getBase44();
        const account = await findAccount(sdk, token);
        if (!account) return Response.json({ ok: false, error: "token inválido" }, { status: 401 });

        const body = await request.json().catch(() => ({}));
        const nowIso = new Date().toISOString();

        const accountPatch = { last_seen_at: nowIso };
        if (Number.isFinite(Number(body.login))) accountPatch.account_login = Number(body.login);
        if (body.server) accountPatch.broker_server = String(body.server).slice(0, 60);
        if (body.currency) accountPatch.currency = String(body.currency).slice(0, 8);
        if (Number.isFinite(Number(body.balance))) accountPatch.balance = Number(body.balance);
        if (Number.isFinite(Number(body.equity))) accountPatch.equity = Number(body.equity);
        if (body.spreads && typeof body.spreads === "object") {
          accountPatch.spreads_json = JSON.stringify(body.spreads).slice(0, 4000);
        }
        await sdk.asServiceRole.entities.MtAccount.update(account.id, accountPatch);

        const results = Array.isArray(body.results) ? body.results.slice(0, 30) : [];
        const updated = [];
        for (const item of results) {
          if (!item?.id) continue;
          const order = await sdk.asServiceRole.entities.MtOrder.get(String(item.id)).catch(() => null);
          if (!order || order.created_by_id !== account.created_by_id) continue;

          const patch = {
            spread_points: Number(item.spread_points) || 0,
            message: String(item.message ?? "").slice(0, 160),
          };

          if (item.status === "waiting") {
            const limit = order.expires_at ? new Date(order.expires_at).getTime() : 0;
            patch.status = limit && limit > Date.now() ? "pending" : "expired";
          } else if (item.status === "filled") {
            patch.status = "filled";
            patch.ticket = Number(item.ticket) || null;
            patch.volume = Number(item.volume) || null;
            patch.filled_price = Number(item.price) || null;
            if (Number(item.sl) > 0) patch.sl = Number(item.sl);
            if (Number(item.tp) > 0) patch.tp = Number(item.tp);
          } else {
            patch.status = item.status === "rejected" ? "rejected" : "pending";
          }

          updated.push(await sdk.asServiceRole.entities.MtOrder.update(order.id, patch));
        }

        if (Array.isArray(body.open_tickets)) {
          const tickets = new Set(body.open_tickets.slice(0, 200).map((ticket) => Number(ticket)));
          const filled = await sdk.asServiceRole.entities.MtOrder.filter({
            status: "filled",
            created_by_id: account.created_by_id,
          });
          const gone = filled.filter((order) => order.ticket && !tickets.has(Number(order.ticket)));
          if (gone.length) {
            await Promise.all(
              gone.map((order) =>
                sdk.asServiceRole.entities.MtOrder.update(order.id, {
                  status: "closed",
                  closed_at: nowIso,
                  message: "fechada no MT5",
                }),
              ),
            );
          }
        }

        return Response.json({ ok: true, processed: updated.length });
      },
    },
  },
});