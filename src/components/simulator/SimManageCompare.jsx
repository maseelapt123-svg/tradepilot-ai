import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { FlaskConical, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { compareManageFn } from "@/lib/sim-fns";
import { fmtSigned } from "@/lib/format";

const LABELS = {
  none: "Sem gestão",
  tp1: "TP1 (15%)",
  be: "Break even (após TP1)",
  both: "TP1 + break even",
};

export default function SimManageCompare({ form }) {
  const call = useServerFn(compareManageFn);
  const mutation = useMutation({
    mutationFn: (payload) => call({ data: payload }),
    onError: () => toast.error("A comparação não terminou. Tenta outra vez."),
  });

  const run = () => {
    const balance = Number(String(form.balance).replace(",", "."));
    if (!Number.isFinite(balance) || balance < 100) {
      toast.error("Indica uma banca de pelo menos 100.");
      return;
    }
    mutation.mutate({
      period: form.period,
      balance,
      timeframes: form.timeframes,
      mode: form.mode,
      removeNegatives: form.removeNegatives,
      spread: form.spread,
      compound: form.compound,
      aiFilter: form.aiFilter,
    });
  };

  const result = mutation.data;

  return (
    <section className="rounded-2xl border border-border bg-card/50 p-3.5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <FlaskConical className="h-[14px] w-[14px] text-primary" strokeWidth={1.9} />
            <h2 className="font-display text-[12.5px] font-medium tracking-tight text-foreground">
              TP1 e break even
            </h2>
          </div>
          <p className="mt-0.5 font-mono text-[9px] uppercase tracking-[0.14em] text-muted-foreground">
            com e sem · mesma amostra
          </p>
        </div>
        <button
          type="button"
          onClick={run}
          disabled={mutation.isPending}
          className="flex shrink-0 items-center gap-1.5 rounded-full border border-primary/40 bg-primary/12 px-3 py-1.5 font-display text-[11px] text-primary disabled:opacity-50"
        >
          {mutation.isPending ? (
            <Loader2 className="h-3 w-3 animate-spin" strokeWidth={2.4} />
          ) : (
            <FlaskConical className="h-3 w-3" strokeWidth={2.4} />
          )}
          {mutation.isPending ? "A testar…" : "Comparar"}
        </button>
      </div>

      {result ? (
        <div className="mt-3 divide-y divide-border/60 border-t border-border/60 pt-1">
          {result.rows.map((row) => {
            const best = row.variant === result.best;
            return (
              <div key={row.variant} className="flex items-center gap-2 py-2">
                <span className="min-w-0 flex-1 truncate font-display text-[11.5px] text-foreground">
                  {LABELS[row.variant]}
                  {best ? <span className="ml-1.5 font-mono text-[8.5px] uppercase text-primary">melhor</span> : null}
                </span>
                <span className={`tnum shrink-0 font-mono text-[11px] ${row.net_pnl >= 0 ? "text-up" : "text-down"}`}>
                  {fmtSigned(row.net_pnl)}
                </span>
                <span className={`tnum w-14 shrink-0 text-right font-mono text-[10px] ${row.net_pnl >= 0 ? "text-up" : "text-down"}`}>
                  {row.return_pct > 0 ? "+" : ""}
                  {row.return_pct.toFixed(1)}%
                </span>
                <span className="tnum w-16 shrink-0 text-right font-mono text-[9.5px] text-muted-foreground">
                  {row.trades} · {row.win_rate.toFixed(0)}%
                </span>
              </div>
            );
          })}
          <p className="pt-2 font-mono text-[9px] leading-relaxed text-muted-foreground">
            {result.trades} trades · {result.timeframes} timeframe(s) · {result.setups_tested} setups · DD do melhor:{" "}
            {result.rows.find((row) => row.variant === result.best)?.max_dd ?? 0}%
          </p>
        </div>
      ) : (
        <p className="mt-2.5 text-[11.5px] leading-relaxed text-muted-foreground">
          Corre a mesma simulação quatro vezes (sem gestão, só TP1, só break even e as duas) e mostra qual dá mais
          resultado. TP1 fecha 15% da posição a 1R e deixa o resto correr; o break even passa o stop para a entrada só depois de o TP1 ser atingido.
        </p>
      )}
    </section>
  );
}