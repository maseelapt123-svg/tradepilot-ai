import { fmtPct } from "@/lib/format";

const ROUTE_LABEL = { acerto: "acerto alto", lucro: "lucro alto" };

function StatusBadge({ approved, trades }) {
  return (
    <span
      className={`shrink-0 rounded-full border px-1.5 py-0.5 font-mono text-[8.5px] uppercase tracking-[0.08em] ${
        approved
          ? "border-up/30 bg-up/10 text-up"
          : trades
            ? "border-border bg-secondary/60 text-muted-foreground"
            : "border-border/60 text-muted-foreground/70"
      }`}
    >
      {approved ? "aprovada" : trades ? "fora" : "n/d"}
    </span>
  );
}

function Net({ route }) {
  const positive = route.netPct >= 0;
  return (
    <div className="shrink-0 text-right">
      <p className={`tnum font-mono text-[11px] ${positive ? "text-up" : "text-down"}`}>
        {route.trades ? fmtPct(route.netPct, 1) : "—"}
      </p>
      <p className="tnum mt-0.5 font-mono text-[9px] text-muted-foreground">
        {route.trades ? `${route.trades} trades · ${route.winRate}%` : "sem trades"}
        {route.oos ? ` · fora ${route.oos.expectancy > 0 ? "+" : ""}${route.oos.expectancy.toFixed(2)}R` : ""}
      </p>
    </div>
  );
}

export default function OptimizerResultRow({ result }) {
  return (
    <div className="py-2">
      <div className="flex items-center gap-2.5">
        <span className="w-5 shrink-0 font-mono text-[9.5px] text-muted-foreground">
          {String(result.n).padStart(2, "0")}
        </span>

        <div className="min-w-0 flex-1">
          <p className="truncate font-display text-[11.5px] font-medium leading-tight text-foreground">
            {result.name}
          </p>
          <p className="mt-0.5 truncate font-mono text-[9px] uppercase tracking-[0.1em] text-muted-foreground">
            {result.config} · {result.target_count ?? 0} alvos
            {result.approved && result.route ? (
              <span className="text-primary/80"> · {ROUTE_LABEL[result.route]}</span>
            ) : null}
          </p>
        </div>

        <Net route={result} />
        <StatusBadge approved={result.approved} trades={result.trades} />
      </div>

      {result.alt ? (
        <div className="mt-1.5 flex items-center gap-2.5 border-l border-border/70 pl-2">
          <span className="w-5 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="truncate font-mono text-[8.5px] uppercase tracking-[0.14em] text-primary/80">
              {ROUTE_LABEL[result.alt.route] ?? "outra via"}
            </p>
            <p className="mt-0.5 truncate font-mono text-[9px] uppercase tracking-[0.1em] text-muted-foreground">
              {result.alt.config} · {result.alt.target_count ?? 0} alvos
            </p>
          </div>
          <Net route={result.alt} />
          <StatusBadge approved={result.alt.approved} trades={result.alt.trades} />
        </div>
      ) : null}
    </div>
  );
}