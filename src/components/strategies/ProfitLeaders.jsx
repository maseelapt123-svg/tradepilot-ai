import { fmtPct } from "@/lib/format";

export default function ProfitLeaders({ combos = [], total = 0 }) {
  if (!combos.length) return null;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted-foreground">
          Onde dá mais lucro
        </span>
        <span className="font-mono text-[9px] text-muted-foreground">
          {combos.length} de {total}
        </span>
      </div>

      <div className="divide-y divide-border/50 overflow-hidden rounded-xl border border-border/60">
        {combos.map((combo, index) => (
          <div key={`${combo.n}-${combo.symbol}-${combo.timeframe}`} className="flex items-center gap-2 px-2.5 py-1.5">
            <span className="w-4 shrink-0 font-mono text-[9px] text-muted-foreground">
              {String(index + 1).padStart(2, "0")}
            </span>

            <div className="min-w-0 flex-1">
              <p className="truncate font-display text-[11px] font-medium leading-tight text-foreground">
                {combo.symbol} · {String(combo.timeframe).toUpperCase()}
              </p>
              <p className="mt-0.5 truncate font-mono text-[9px] uppercase tracking-[0.08em] text-muted-foreground">
                {combo.name} · {combo.config}
              </p>
            </div>

            <div className="shrink-0 text-right">
              <p className="tnum font-mono text-[11px] text-up">{fmtPct(combo.netPct, 0)}</p>
              <p className="tnum mt-0.5 font-mono text-[9px] text-muted-foreground">
                {combo.trades} trades · {combo.winRate}%
              </p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}