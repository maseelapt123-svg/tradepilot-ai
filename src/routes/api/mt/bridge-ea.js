import { createFileRoute } from "@tanstack/react-router";
import { mountEa } from "@/lib/mt-bridge-ea.server";

/**
 * Descarrega o Expert Advisor já com o endpoint e o token do utilizador.
 */
export const Route = createFileRoute("/api/mt/bridge-ea")({
  server: {
    handlers: {
      GET: async ({ request, context }) => {
        const url = new URL(request.url);
        const token = url.searchParams.get("token") ?? "";
        if (!token || token.length < 16) return new Response("token inválido", { status: 401 });

        const rows = await context.getBase44().asServiceRole.entities.MtAccount.filter({ bridge_token: token });
        if (!rows.length) return new Response("token inválido", { status: 401 });

        const endpoint = `${url.origin}/api/mt/orders?token=${encodeURIComponent(token)}`;
        return new Response(mountEa(endpoint), {
          headers: {
            "content-type": "text/plain; charset=utf-8",
            "content-disposition": 'attachment; filename="MeridianBridge.mq5"',
            "cache-control": "no-store",
          },
        });
      },
    },
  },
});