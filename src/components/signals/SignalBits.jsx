const STRUCTURE = {
  up: { label: "Alta", tone: "text-up", arrow: "↑" },
  down: { label: "Baixa", tone: "text-down", arrow: "↓" },
  range: { label: "Lateral", tone: "text-muted-foreground", arrow: "→" },
};

export function StructureBadge({ value, compact = false }) {
  const info = STRUCTURE[value] ?? STRUCTURE.range;
  return (
    <span className={`inline-flex items-center gap-1 font-mono text-[10.5px] ${info.tone}`}>
      <span>{info.arrow}</span>
      {!compact && <span className="uppercase tracking-[0.12em]">{info.label}</span>}
    </span>
  );
}

export function DirectionBadge({ direction }) {
  if (direction === "long") {
    return (
      <span className="rounded-full border border-up/30 bg-up/12 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-up">
        Compra
      </span>
    );
  }
  if (direction === "short") {
    return (
      <span className="rounded-full border border-down/30 bg-down/12 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-down">
        Venda
      </span>
    );
  }
  return (
    <span className="rounded-full border border-border bg-secondary/40 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
      Neutro
    </span>
  );
}

export function ScoreBar({ label, value, max, tone = "primary" }) {
  const pct = Math.min(100, Math.round((value / max) * 100));
  const color = tone === "primary" ? "bg-primary" : "bg-foreground/70";
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">{label}</span>
        <span className="tnum font-mono text-[11px] text-foreground">
          {value}
          <span className="text-muted-foreground">/{max}</span>
        </span>
      </div>
      <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-secondary">
        <div className={`h-full rounded-full ${color} transition-all`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}