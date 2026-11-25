import { TrendingUp } from "lucide-react";
import { fmtPct } from "@/lib/format";

// Um par entra à força nos robôs a partir desta percentagem por semana.
const HOT_WEEKLY_PCT = 20;

export default function PairProfitCard({ pairs = [] }) {
  if (!pairs.length) return null;
  const best = pairs[0];
  const hot = pairs.filter((item) => item.weeklyPct >= HOT_WEEKLY_PCT);

  return (
    <div className="rounded-xl border border-border/60 p-2.5">
      <div className="flex items-center gap-1.5">
        <TrendingUp className="h-[11px] w-[11px] text-up" strokeWidth={2} />
        <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted-foreground">
          Par com maior lucro
        </span>
      </div>

      <div className="mt-1 flex items-baseline justify-between gap-2">
        <span className="font-display text-[12.5px] font-medium text-foreground">{best.symbol}</span>
        <span className="tnum font-mono text-[11px] text-up">{fmtPct(best.weeklyPct, 1)}/semana</span>
      </div>

      <p className="tnum mt-0.5 font-mono text-[9px] leading-relaxed text-muted-foreground">
        {fmtPct(best.netPct, 1)} na amostra · {best.trades} trades
        {hot.length
          ? ` · ${hot.length} par(es) acima de ${HOT_WEEKLY_PCT}% por semana entram nos robôs`
          : ""}
      </p>
    </div>
  );
}