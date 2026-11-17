import { fmtPct } from "@/lib/format";
import { TF_SHORT } from "@/lib/timeframes";

export default function SimTimeframeTable({ rows }) {
  if (!rows?.length) return null;
  const maxAbs = Math.max(...rows.map((row) => Math.abs(row.return_pct)), 1);

  return (
    <section className="rounded-2xl border border-border bg-card/50 p-3.5">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-display text-[12.5px] font-medium tracking-tight text-foreground">Por timeframe</h2>
        <span className="font-mono text-[9px] text-muted-foreground">aplicados por ordem</span>
      </div>

      <div className="mt-1 divide-y divide-border/50">
        {rows.map((row) => (
          <div key={row.timeframe} className="flex items-center gap-2 py-1.5">
            <span className="w-8 shrink-0 font-mono text-[10px] text-foreground">{TF_SHORT[row.timeframe]}</span>
            <span className="w-16 shrink-0 font-mono text-[9px] text-muted-foreground">
              {row.bars}v · {row.trades}t
            </span>
            <div className="h-1 flex-1 overflow-hidden rounded-full bg-secondary">
              <div
                className={row.pnl >= 0 ? "h-full bg-up" : "h-full bg-down"}
                style={{ width: `${Math.max((Math.abs(row.return_pct) / maxAbs) * 100, 2)}%` }}
              />
            </div>
            <div className="w-14 shrink-0 text-right">
              <p className={`tnum font-mono text-[10px] ${row.pnl >= 0 ? "text-up" : "text-down"}`}>
                {fmtPct(row.return_pct)}
              </p>
              <p className="tnum font-mono text-[8.5px] text-muted-foreground">{row.win_rate}% acerto</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}