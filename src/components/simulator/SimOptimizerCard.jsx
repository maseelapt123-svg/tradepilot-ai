import { Bot, Loader2, Sparkles } from "lucide-react";
import { fmtDate, fmtTime } from "@/lib/format";

export default function SimOptimizerCard({ last, pending, onOptimize, onApply, applying }) {
  const rows = last?.results ?? [];
  const positive = rows.filter((row) => (row.target_count ?? 0) > 0).length;
  const targets = rows.reduce((sum, row) => sum + (row.target_count ?? 0), 0);

  return (
    <section className="rounded-2xl border border-border bg-card/50 p-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-[12.5px] font-medium tracking-tight text-foreground">Otimizador</h2>
          <p className="mt-0.5 font-mono text-[9px] uppercase tracking-[0.12em] text-muted-foreground">
            {rows.length ? `${rows.length} setups testadas` : "ainda não correu"}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onApply}
            disabled={pending || applying || !rows.length}
            className="flex items-center gap-1.5 rounded-lg border border-border bg-secondary/60 px-2.5 py-1.5 font-display text-[10.5px] font-medium text-foreground transition-opacity disabled:opacity-45"
          >
            {applying ? (
              <Loader2 className="h-3 w-3 animate-spin" strokeWidth={2.2} />
            ) : (
              <Bot className="h-3 w-3 text-primary" strokeWidth={2.2} />
            )}
            Aos robôs
          </button>
          <button
            type="button"
            onClick={onOptimize}
            disabled={pending || applying}
            className="flex items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/15 px-2.5 py-1.5 font-display text-[10.5px] font-medium text-primary transition-opacity disabled:opacity-60"
          >
            {pending ? (
              <Loader2 className="h-3 w-3 animate-spin" strokeWidth={2.2} />
            ) : (
              <Sparkles className="h-3 w-3" strokeWidth={2.2} />
            )}
            {pending ? "A otimizar…" : "Otimizar"}
          </button>
        </div>
      </div>

      {rows.length ? (
        <>
          <div className="mt-3 grid grid-cols-3 gap-1.5">
            <Stat label="Com lucro" value={`${positive}/${rows.length}`} />
            <Stat label="Pares × TF em lucro" value={targets} />
            <Stat label="Aprovadas" value={last.approved ?? 0} />
          </div>
          <p className="mt-2 truncate font-mono text-[9.5px] text-foreground">{last.best || "—"}</p>
          <p className="mt-0.5 font-mono text-[9px] text-muted-foreground">
            {fmtDate(last.ran_at)} {fmtTime(last.ran_at)} · {((last.duration_ms ?? 0) / 1000).toFixed(1)}s · melhor
            setup · par · timeframe
          </p>
        </>
      ) : (
        <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
          Corre o otimizador para escolher, setup a setup, o melhor stop × ATR, o R:R e os pares e timeframes onde ela
          deu lucro. É daqui que vem a lista de setups negativas a retirar.
        </p>
      )}
    </section>
  );
}

function Stat({ label, value }) {
  return (
    <div className="rounded-lg border border-border/70 bg-secondary/25 px-2 py-1.5">
      <p className="font-mono text-[8px] uppercase tracking-[0.1em] text-muted-foreground">{label}</p>
      <p className="tnum mt-0.5 font-mono text-[11px] text-foreground">{value}</p>
    </div>
  );
}