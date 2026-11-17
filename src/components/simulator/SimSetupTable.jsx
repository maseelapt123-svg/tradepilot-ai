import { fmtSigned } from "@/lib/format";

export default function SimSetupTable({ rows, total }) {
  if (!rows?.length) return null;

  return (
    <section className="rounded-2xl border border-border bg-card/50 p-3.5">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-display text-[12.5px] font-medium tracking-tight text-foreground">Melhores setups</h2>
        <span className="font-mono text-[9px] text-muted-foreground">{total} testadas</span>
      </div>

      <div className="mt-1 divide-y divide-border/50">
        {rows.map((row) => (
          <div key={row.n} className="flex items-center gap-2.5 py-2">
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-border bg-secondary font-mono text-[8.5px] text-muted-foreground">
              {row.n}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate font-display text-[11.5px] font-medium leading-tight text-foreground">
                {row.name}
              </p>
              <p className="truncate font-mono text-[9px] text-muted-foreground">
                {row.trades} trades · {row.win_rate}% acerto · {row.timeframes} tf
              </p>
            </div>
            <span className={`tnum shrink-0 font-mono text-[11px] ${row.pnl >= 0 ? "text-up" : "text-down"}`}>
              {fmtSigned(row.pnl)}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}