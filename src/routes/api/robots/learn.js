import { createFileRoute } from "@tanstack/react-router";
import { requireUserRoute } from "@/lib/auth-middleware";
import { runAutoLearn } from "@/lib/auto-learn.server";

// Chamado pelo workflow diário e pelo botão "Aprender agora".
// Corre como o criador do workflow (admin), tal como o ciclo dos robôs.
export const Route = createFileRoute("/api/robots/learn")({
  server: {
    middleware: [requireUserRoute],
    handlers: {
      POST: async ({ context }) => {
        if (context.user.role !== "admin") {
          return Response.json({ error: "Forbidden" }, { status: 403 });
        }
        const result = await runAutoLearn(context.getBase44());
        return Response.json(result);
      },
    },
  },
});