import { fmtPct } from "@/lib/format";

export default function OptimizerResultRow({ result }) {
  const positive = result.netPct >= 0;
  return (
    <div className="flex items-center gap-2.5 py-2">
      <span className="w-5 shrink-0 font-mono text-[9.5px] text-muted-foreground">
        {String(result.n).padStart(2, "0")}
      </span>

      <div className="min-w-0 flex-1">
        <p className="truncate font-display text-[11.5px] font-medium leading-tight text-foreground">{result.name}</p>
        <p className="mt-0.5 truncate font-mono text-[9px] uppercase tracking-[0.1em] text-muted-foreground">
          {result.config} · {result.target_count ?? 0} alvos
        </p>
      </div>

      <div className="shrink-0 text-right">
        <p className={`tnum font-mono text-[11px] ${positive ? "text-up" : "text-down"}`}>
          {result.trades ? fmtPct(result.netPct, 1) : "—"}
        </p>
        <p className="tnum mt-0.5 font-mono text-[9px] text-muted-foreground">
          {result.trades ? `${result.trades} trades · ${result.winRate}%` : "sem trades"}
          {result.oos
            ? ` · fora ${result.oos.expectancy > 0 ? "+" : ""}${result.oos.expectancy.toFixed(2)}R`
            : ""}
        </p>
      </div>

      <span
        className={`shrink-0 rounded-full border px-1.5 py-0.5 font-mono text-[8.5px] uppercase tracking-[0.08em] ${
          result.approved
            ? "border-up/30 bg-up/10 text-up"
            : result.trades
              ? "border-border bg-secondary/60 text-muted-foreground"
              : "border-border/60 text-muted-foreground/70"
        }`}
      >
        {result.approved ? "aprovada" : result.trades ? "fora" : "n/d"}
      </span>
    </div>
  );
}