import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Brain, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { getLearnStatusFn, runLearnFn } from "@/lib/learn-fns";

export default function LearnCard() {
  const status = useQuery({ queryKey: ["learn"], queryFn: () => getLearnStatusFn() });
  const queryClient = useQueryClient();
  const run = useMutation({
    mutationFn: () => runLearnFn(),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["learn"] });
      queryClient.invalidateQueries({ queryKey: ["portfolio"] });
      toast.success(result.adjustments ? `${result.adjustments} ajuste(s) aplicado(s)` : "Sem alterações a aplicar");
    },
    onError: (error) => toast.error(error?.message ?? "Não foi possível aprender"),
  });

  const last = status.data?.last;
  const trusted = status.data?.trusted ?? [];
  const changes = last?.changes ?? [];

  return (
    <div className="rounded-2xl border border-border bg-card p-3.5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-1.5 font-display text-[13px] font-medium text-foreground">
            <Brain className="h-3.5 w-3.5 text-primary" strokeWidth={2} /> Aprendizagem automática
          </p>
          <p className="mt-0.5 font-mono text-[9px] uppercase tracking-[0.12em] text-muted-foreground">
            todos os dias · 04:00
          </p>
        </div>
        <button
          onClick={() => run.mutate()}
          disabled={run.isPending}
          className="flex shrink-0 items-center gap-1.5 rounded-xl border border-border px-2.5 py-1.5 font-mono text-[9px] uppercase tracking-[0.1em] text-foreground disabled:opacity-50"
        >
          {run.isPending ? <Loader2 className="h-3 w-3 animate-spin" strokeWidth={2} /> : null}
          {run.isPending ? "a aprender" : "aprender agora"}
        </button>
      </div>

      {last ? (
        <p className="mt-2.5 font-mono text-[9.5px] text-muted-foreground">
          {new Date(last.ran_at).toLocaleString("pt-PT", {
            timeZone: "Europe/Lisbon",
            day: "2-digit",
            month: "short",
            hour: "2-digit",
            minute: "2-digit",
          })}{" "}
          · {last.adjustments ?? 0} ajuste(s)
        </p>
      ) : null}

      {changes.length ? (
        <ul className="mt-2 space-y-1 text-[11.5px] leading-relaxed text-muted-foreground">
          {changes.slice(0, 5).map((change) => (
            <li key={change}>· {change}</li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-[11.5px] leading-relaxed text-muted-foreground">
          {last?.summary || "Ainda sem histórico suficiente. Os robôs aprendem sozinhos à medida que fecham trades."}
        </p>
      )}

      {trusted.length ? (
        <div className="mt-2.5 flex flex-wrap gap-1.5 font-mono text-[9px] uppercase tracking-[0.1em]">
          {trusted.slice(0, 6).map((item) => (
            <span key={item.symbol} className="rounded border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-primary">
              {item.symbol} {item.rate}%
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}