import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Check, Loader2, Wrench } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { analyzeRedFn, applyRedFixFn } from "@/lib/red-analysis-fns";
import { fmtMoney, fmtPrice } from "@/lib/format";

function patchLines(patch) {
  const lines = [];
  if (patch.min_confirmations != null) lines.push(`Confirmações mínimas: ${patch.min_confirmations}/12`);
  if (patch.breakeven) lines.push("Break even: ligado");
  if (patch.entry_timeframe) lines.push(`Timeframe de entrada: ${patch.entry_timeframe}`);
  if (patch.risk_per_trade != null) lines.push(`Risco por trade: ${patch.risk_per_trade}%`);
  if (Array.isArray(patch.pairs)) lines.push(`Pares do robô: ${patch.pairs.length}`);
  return lines;
}

export default function RedAnalysisDialog({ position, onClose }) {
  const analyze = useServerFn(analyzeRedFn);
  const apply = useServerFn(applyRedFixFn);
  const queryClient = useQueryClient();
  const [applied, setApplied] = useState(null);

  const analysis = useQuery({
    queryKey: ["red-analysis", position?.id],
    queryFn: () => analyze({ data: { id: position.id } }),
    enabled: Boolean(position?.id),
  });

  const fix = useMutation({
    mutationFn: () => apply({ data: { id: position.id } }),
    onSuccess: (result) => {
      setApplied(result);
      queryClient.invalidateQueries({ queryKey: ["portfolio"] });
      // O robô mudou: os diagnósticos seguintes têm de ler a configuração nova.
      queryClient.invalidateQueries({ queryKey: ["red-analysis"] });
      toast.success(`${result.robot} atualizado`);
    },
    onError: (error) => toast.error(error?.message ?? "Não foi possível aplicar"),
  });

  if (!position) return null;
  const data = analysis.data;
  const lines = data?.fix ? patchLines(data.fix.patch) : [];

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-[430px] border-border bg-card">
        <DialogHeader>
          <DialogTitle className="font-display text-[15px]">
            {position.name || position.symbol} · {position.side === "long" ? "compra" : "venda"}
          </DialogTitle>
        </DialogHeader>

        <div className="flex items-center justify-between font-mono text-[10.5px] text-muted-foreground">
          <span>
            entrada {fmtPrice(position.entry_price, position.entry_price < 10 ? 4 : 2)} · saída{" "}
            {fmtPrice(position.exit_price, position.exit_price < 10 ? 4 : 2)}
          </span>
          <span className="tnum text-down">{fmtMoney(position.pnl ?? 0)}</span>
        </div>

        {analysis.isLoading ? (
          <p className="flex items-center gap-2 py-6 font-mono text-[10.5px] text-muted-foreground">
            <Loader2 className="h-3 w-3 animate-spin" strokeWidth={2} /> A analisar a entrada…
          </p>
        ) : analysis.isError ? (
          <p className="py-6 text-[12px] text-down">Não foi possível analisar esta entrada.</p>
        ) : data ? (
          <div className="space-y-3">
            <div className="rounded-2xl border border-border bg-background/40 p-3">
              <p className="font-display text-[13px] font-medium text-foreground">{data.title}</p>
              <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">{data.detail}</p>
              <div className="mt-2 flex flex-wrap gap-1.5 font-mono text-[9px] uppercase tracking-[0.1em] text-muted-foreground">
                <span className="rounded border border-border px-1.5 py-0.5">{data.metrics.pair}</span>
                <span className="rounded border border-border px-1.5 py-0.5">{data.metrics.minutes} min</span>
                <span className="rounded border border-border px-1.5 py-0.5">
                  par: {data.metrics.symbol_win_rate}% em {data.metrics.symbol_trades}
                </span>
                {data.metrics.siblings > 0 ? (
                  <span className="rounded border border-border px-1.5 py-0.5">+{data.metrics.siblings} no mesmo minuto</span>
                ) : null}
              </div>
            </div>

            {applied || position.fix_applied ? (
              <div className="rounded-2xl border border-up/30 bg-up/10 p-3">
                <p className="flex items-center gap-1.5 font-display text-[12px] font-medium text-up">
                  <Check className="h-3.5 w-3.5" strokeWidth={2.5} /> Correção aplicada
                </p>
                <p className="mt-1 text-[11.5px] text-muted-foreground">{applied?.label ?? position.fix_applied}</p>
              </div>
            ) : data.fix ? (
              <div className="rounded-2xl border border-primary/30 bg-primary/10 p-3">
                <p className="flex items-center gap-1.5 font-display text-[12px] font-medium text-primary">
                  <Wrench className="h-3.5 w-3.5" strokeWidth={2.5} /> Correção sugerida
                </p>
                <p className="mt-1 text-[12px] text-foreground">{data.fix.label}</p>
                <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted-foreground">{data.fix.note}</p>
                <ul className="mt-2 space-y-0.5 font-mono text-[10px] text-muted-foreground">
                  {lines.map((line) => (
                    <li key={line}>· {line}</li>
                  ))}
                </ul>
                <button
                  onClick={() => fix.mutate()}
                  disabled={fix.isPending}
                  className="mt-3 w-full rounded-xl bg-primary py-2.5 font-display text-[12px] font-semibold text-primary-foreground disabled:opacity-50"
                >
                  {fix.isPending ? "A aplicar…" : `Aplicar no ${data.metrics.robot ?? "robô"}`}
                </button>
              </div>
            ) : (
              <p className="rounded-2xl border border-border bg-background/40 p-3 text-[11.5px] text-muted-foreground">
                Entrada manual: não há robô para corrigir. Usa a mesma leitura nos próximos sinais.
              </p>
            )}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}