import { Link } from "@tanstack/react-router";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { fmtPrice } from "@/lib/format";

const DIR = {
  bull: { chip: "border-up/30 bg-up/10 text-up", Icon: ArrowUpRight },
  bear: { chip: "border-down/30 bg-down/10 text-down", Icon: ArrowDownRight },
  neutral: { chip: "border-border bg-secondary/50 text-muted-foreground", Icon: Minus },
};

const TREND_LABELS = { up: "Alta", down: "Baixa", range: "Lateral" };

export default function PatternRow({ row }) {
  return (
    <Link
      to="/ativo/$symbol"
      params={{ symbol: row.symbol }}
      className="block rounded-2xl border border-border bg-card/50 px-3.5 py-3 transition-colors hover:border-primary/30 hover:bg-card"
    >
      <div className="flex items-baseline justify-between gap-3">
        <div className="min-w-0">
          <p className="font-display text-[13px] font-medium text-foreground">{row.symbol}</p>
          <p className="truncate font-mono text-[9.5px] uppercase tracking-[0.12em] text-muted-foreground">{row.name}</p>
        </div>
        <div className="shrink-0 text-right">
          <p className="tnum font-mono text-[12px] text-foreground">{fmtPrice(row.price, row.digits)}</p>
          <p className="font-mono text-[9px] uppercase tracking-[0.1em] text-muted-foreground">
            {TREND_LABELS[row.trend] ?? "—"}
          </p>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap gap-1.5">
        {row.patterns.map((pattern) => {
          const style = DIR[pattern.dir] ?? DIR.neutral;
          const Icon = style.Icon;
          return (
            <span
              key={pattern.key}
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[9.5px] uppercase tracking-[0.08em] ${style.chip}`}
            >
              <Icon className="h-2.5 w-2.5" strokeWidth={2.6} />
              {pattern.label}
            </span>
          );
        })}
      </div>
    </Link>
  );
}