export default function PlanBits({ plan = [] }) {
  if (!plan.length) return null;
  const timeframes = [...new Set(plan.map((entry) => entry.tf))];

  return (
    <div className="mt-3 rounded-xl border border-border bg-secondary/30 px-3 py-2">
      <div className="flex items-center justify-between gap-2">
        <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted-foreground">Setups aplicados</p>
        <span className="font-mono text-[9px] text-muted-foreground">
          {plan.length} · {timeframes.map((tf) => tf.toUpperCase()).join(" ")}
        </span>
      </div>

      <ul className="mt-1.5 space-y-1">
        {plan.slice(0, 10).map((entry) => (
          <li key={`${entry.n}-${entry.tf}`} className="flex items-baseline justify-between gap-2 font-mono text-[9px]">
            <span className="truncate text-foreground">{entry.name}</span>
            <span className="tnum shrink-0 text-muted-foreground">
              {entry.tf.toUpperCase()} · R:R {entry.rr} · {entry.pairs.length} pares
            </span>
          </li>
        ))}
      </ul>
      {plan.length > 10 ? (
        <p className="mt-1 font-mono text-[9px] text-muted-foreground">+{plan.length - 10} setups no plano</p>
      ) : null}
    </div>
  );
}