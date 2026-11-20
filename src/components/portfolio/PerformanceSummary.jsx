import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { fmtSigned } from "@/lib/format";

const PERIODS = [
  { key: "day", label: "Hoje" },
  { key: "week", label: "Semana" },
  { key: "month", label: "Mês" },
];

export default function PerformanceSummary({ summary }) {
  return (
    <section className="grid grid-cols-3 gap-2">
      {PERIODS.map((period) => {
        const row = summary?.[period.key];
        const value = row?.pnl ?? 0;
        const up = value >= 0;
        return (
          <div key={period.key} className="rounded-2xl border border-border bg-card/50 p-2.5">
            <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted-foreground">{period.label}</p>
            <p className={`tnum mt-1 font-display text-[15px] font-semibold leading-none ${up ? "text-up" : "text-down"}`}>
              {row ? fmtSigned(value) : "—"}
            </p>
            <p className={`tnum mt-0.5 font-mono text-[10px] ${up ? "text-up" : "text-down"}`}>
              {row ? `${up ? "+" : ""}${row.pct.toFixed(2)}%` : "—"}
            </p>

            <div className="mt-2 space-y-0.5 border-t border-border/60 pt-1.5">
              <DayCount up count={row?.positiveDays ?? 0} />
              <DayCount count={row?.negativeDays ?? 0} />
            </div>
            <p className="mt-1 font-mono text-[9px] text-muted-foreground">{row?.trades ?? 0} trades</p>
          </div>
        );
      })}
    </section>
  );
}

function DayCount({ up, count }) {
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <p className={`flex items-center gap-1 font-mono text-[9.5px] ${up ? "text-up" : "text-down"}`}>
      <Icon className="h-3 w-3" strokeWidth={2.2} />
      {count} {up ? "dias verdes" : "dias vermelhos"}
    </p>
  );
}