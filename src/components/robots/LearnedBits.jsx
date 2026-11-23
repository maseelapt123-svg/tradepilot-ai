export default function LearnedBits({ robot }) {
  const prefer = robot.prefer_patterns ?? [];
  const avoid = robot.avoid_patterns ?? [];
  const sniper = robot.min_sniper ?? 12;

  return (
    <div className="mt-3 rounded-xl border border-border bg-secondary/30 px-3 py-2">
      <div className="flex items-center justify-between gap-2">
        <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted-foreground">Aprendizagem</p>
        <span className="font-mono text-[10px] text-muted-foreground">
          Sniper mín. <span className="tnum text-primary">{sniper}</span>/20
        </span>
      </div>

      {prefer.length || avoid.length ? (
        <div className="mt-1.5 flex flex-wrap gap-1 font-mono text-[9px]">
          {prefer.slice(0, 5).map((label) => (
            <span key={`p-${label}`} className="rounded border border-up/30 bg-up/10 px-1.5 py-0.5 text-up">
              {label}
            </span>
          ))}
          {avoid.slice(0, 5).map((label) => (
            <span key={`a-${label}`} className="rounded border border-down/30 bg-down/10 px-1.5 py-0.5 text-down">
              {label}
            </span>
          ))}
        </div>
      ) : (
        <p className="mt-1 font-mono text-[9px] text-muted-foreground">
          Ainda sem padrões aprendidos neste robô
        </p>
      )}
    </div>
  );
}