import { TrendingUp, AlertTriangle } from "lucide-react";
import { fmtCompact } from "@/lib/format";

const TONES = {
  up: { box: "border-up/25 bg-up/[0.06]", label: "text-up" },
  down: { box: "border-down/25 bg-down/[0.06]", label: "text-down" },
};

function InsightBlock({ tone, icon: Icon, title, rows, note }) {
  const style = TONES[tone];
  return (
    <div className={`rounded-xl border p-2.5 ${style.box}`}>
      <div className="flex items-center gap-1.5">
        <Icon className={`h-3 w-3 ${style.label}`} strokeWidth={2} />
        <span className={`font-mono text-[8.5px] uppercase tracking-[0.14em] ${style.label}`}>{title}</span>
      </div>
      <ul className="mt-1.5 space-y-1">
        {rows.map((item) => (
          <li key={item.label} className="flex items-baseline justify-between gap-2">
            <span className="truncate font-display text-[11px] text-foreground">{item.label}</span>
            <span className="tnum shrink-0 font-mono text-[9px] text-muted-foreground">
              {item.winRate}% · {fmtCompact(item.trades)} · {item.expectancy > 0 ? "+" : ""}
              {item.expectancy.toFixed(3)}R
            </span>
          </li>
        ))}
      </ul>
      {note ? <p className="mt-1.5 font-mono text-[8.5px] leading-relaxed text-muted-foreground">{note}</p> : null}
    </div>
  );
}

/** Leitura dos padrões de vela e das condições das entradas que deram perdas. */
export default function OptimizerInsights({ patterns = [], reasons = [], weakPatterns = [] }) {
  if (!patterns.length && !reasons.length) return null;

  return (
    <div className="space-y-2">
      {patterns.length ? (
        <InsightBlock tone="up" icon={TrendingUp} title="padrões que dão lucro" rows={patterns.slice(0, 4)} />
      ) : null}
      {reasons.length ? (
        <InsightBlock
          tone="down"
          icon={AlertTriangle}
          title="porque se perde"
          rows={reasons.slice(0, 4)}
          note={
            weakPatterns.length
              ? "Os padrões com perdas ficam de fora das entradas quando aplicares aos robôs."
              : null
          }
        />
      ) : null}
    </div>
  );
}