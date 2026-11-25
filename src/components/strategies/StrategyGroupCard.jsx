import { Brain, TrendingUp, Rocket, RefreshCw, CandlestickChart, Layers, Ruler } from "lucide-react";
import { countByGroup } from "@/lib/strategies";

const ICONS = {
  brain: Brain,
  trend: TrendingUp,
  breakout: Rocket,
  reversal: RefreshCw,
  candle: CandlestickChart,
  fibo: Ruler,
  combo: Layers,
};

export default function StrategyGroupCard({ group, strategies }) {
  const Icon = ICONS[group.icon] ?? Layers;

  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-card/50">
      <header className="flex items-center gap-2.5 border-b border-border/60 px-3.5 py-3">
        <span className={`flex h-7 w-7 items-center justify-center rounded-lg border ${group.badge}`}>
          <Icon className="h-[14px] w-[14px]" strokeWidth={1.9} />
        </span>
        <h2 className="flex-1 font-display text-[12.5px] font-medium tracking-tight text-foreground">
          {group.label}
        </h2>
        <span className="font-mono text-[9.5px] text-muted-foreground">{countByGroup(group.id)}</span>
      </header>

      <ul className="divide-y divide-border/50">
        {strategies.map((strategy) => (
          <li key={strategy.n} className="flex gap-2.5 px-3.5 py-2.5">
            <span className="mt-0.5 w-4 shrink-0 font-mono text-[10px] tabular-nums text-muted-foreground">
              {strategy.n}
            </span>
            <div className="min-w-0">
              <p className="font-display text-[12px] font-medium leading-snug text-foreground">{strategy.name}</p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">{strategy.entry}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}