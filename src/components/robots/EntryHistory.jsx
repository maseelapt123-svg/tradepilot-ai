import { fmtDate, fmtPct, fmtPrice, fmtSigned, fmtTime } from "@/lib/format";

const ROBOT_LABELS = { robo1: "Robô 1", robo2: "Robô 2", manual: "Manual" };

/** Histórico de entradas dos robôs: o que abriu, quando e como está. */
export default function EntryHistory({ positions, runs }) {
  const rows = (positions ?? [])
    .slice()
    .sort((a, b) => new Date(b.opened_at ?? b.created_date) - new Date(a.opened_at ?? a.created_date))
    .slice(0, 12);
  const lastRuns = (runs ?? []).slice(0, 4);

  return (
    <section className="rounded-2xl border border-border bg-card/50 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-[12.5px] font-medium tracking-tight text-foreground">Histórico de entradas</h2>
        <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-muted-foreground">
          {rows.length ? `${rows.length} registos` : "sem entradas"}
        </span>
      </div>

      {rows.length ? (
        <div className="mt-2 divide-y divide-border/50">
          {rows.map((position) => {
            const isOpen = position.status === "open";
            const pnl = isOpen ? position.live_pnl ?? 0 : position.pnl ?? 0;
            const pct = isOpen ? position.live_pct ?? 0 : position.pnl_pct ?? 0;
            const opened = position.opened_at ?? position.created_date;
            return (
              <div key={position.id} className="flex items-center gap-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <p className="truncate font-display text-[12px] font-medium text-foreground">{position.symbol}</p>
                    <span
                      className={`rounded px-1 font-mono text-[8px] uppercase tracking-[0.1em] ${
                        position.side === "long" ? "bg-up/12 text-up" : "bg-down/12 text-down"
                      }`}
                    >
                      {position.side === "long" ? "compra" : "venda"}
                    </span>
                    <span className="rounded bg-secondary px-1 font-mono text-[8px] uppercase tracking-[0.1em] text-muted-foreground">
                      {isOpen ? "aberta" : "fechada"}
                    </span>
                  </div>
                  <p className="mt-0.5 font-mono text-[9px] text-muted-foreground">
                    {ROBOT_LABELS[position.robot] ?? "Manual"} · {fmtDate(opened)} {fmtTime(opened)} · entrada{" "}
                    {fmtPrice(position.entry_price, position.entry_price < 10 ? 4 : 2)}
                  </p>
                </div>
                <div className="text-right">
                  <p className={`tnum font-mono text-[11.5px] ${pnl >= 0 ? "text-up" : "text-down"}`}>
                    {isOpen ? fmtSigned(pnl) : fmtSigned(pnl)}
                  </p>
                  <p className={`tnum font-mono text-[9.5px] ${pct >= 0 ? "text-up/80" : "text-down/80"}`}>
                    {fmtPct(pct)}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
          Ainda não há entradas registadas. Cada ciclo dos robôs aparece aqui quando abre uma posição.
        </p>
      )}

      {lastRuns.length ? (
        <div className="mt-3 border-t border-border/60 pt-2.5">
          <p className="font-mono text-[8.5px] uppercase tracking-[0.14em] text-muted-foreground">Últimos ciclos</p>
          <div className="mt-1.5 space-y-1">
            {lastRuns.map((run) => (
              <div key={run.id} className="flex items-start justify-between gap-2">
                <p className="min-w-0 flex-1 truncate font-mono text-[9px] text-foreground">
                  {ROBOT_LABELS[run.robot] ?? run.robot} · {run.message}
                  {run.near ? ` (${run.near})` : ""}
                </p>
                <span className="shrink-0 font-mono text-[9px] text-muted-foreground">
                  {fmtTime(run.ran_at)}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}