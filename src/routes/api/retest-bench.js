import { createFileRoute } from "@tanstack/react-router";
import { requireUserRoute } from "@/lib/auth-middleware";
import { runRetestBench } from "@/lib/retest-bench.server";

export const Route = createFileRoute("/api/retest-bench")({
  server: {
    middleware: [requireUserRoute],
    handlers: {
      GET: async ({ request, context }) => {
        if (context.user.role !== "admin") return Response.json({ error: "Forbidden" }, { status: 403 });
        const url = new URL(request.url);
        const list = (name) => (url.searchParams.get(name) ?? "").split(",").filter(Boolean);
        return Response.json(await runRetestBench({ modes: list("modes"), timeframes: list("tfs") }));
      },
    },
  },
});