import { createFileRoute } from "@tanstack/react-router";
import { requireUserRoute } from "@/lib/auth-middleware";
import { runAllRobotCycles } from "@/lib/robot-cycle.server";
import { runCloudBridge } from "@/lib/metaapi.server";

// Chamado pelo workflow de 5 em 5 minutos e pelo botão "Todos os robôs".
// Corre como o criador do workflow (admin), por isso os registos ficam na conta dele.
export const Route = createFileRoute("/api/robots/cycle")({
  server: {
    middleware: [requireUserRoute],
    handlers: {
      POST: async ({ context }) => {
        if (context.user.role !== "admin") {
          return Response.json({ error: "Forbidden" }, { status: 403 });
        }
        const results = await runAllRobotCycles(context.getBase44());
        const bridge = await runCloudBridge(context.getBase44());
        return Response.json({ results, bridge });
      },
    },
  },
});