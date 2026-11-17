import { fmtDate, fmtSigned, fmtTime } from "@/lib/format";

export default function SimTradesList({ trades }) {
  if (!trades.length) {
    return (
      <section className="rounded-2xl border border-border bg-card/50 p-3.5">
        <h2 className="font-display text-[12.5px] font-medium tracking-tight text-foreground">Trades</h2>
        <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
          Nenhum setup apareceu neste período. Experimenta um intervalo maior ou desliga o filtro IA.
        </p>
      </section>
    );
  }

  return (
    <section className="rounded-2xl border border-border bg-card/50 p-3.5">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-display text-[12.5px] font-medium tracking-tight text-foreground">Últimos trades</h2>
        <span className="font-mono text-[9px] text-muted-foreground">mais recentes</span>
      </div>

      <div className="mt-1 divide-y divide-border/50">
        {trades.map((trade, index) => (
          <div key={`${trade.symbol}-${trade.at}-${index}`} className="flex items-center gap-2.5 py-2">
            <span
              className={`shrink-0 rounded-full border px-1.5 py-0.5 font-mono text-[8.5px] uppercase tracking-[0.08em] ${
                trade.side === "long" ? "border-up/30 bg-up/10 text-up" : "border-down/30 bg-down/10 text-down"
              }`}
            >
              {trade.side === "long" ? "compra" : "venda"}
            </span>

            <div className="min-w-0 flex-1">
              <p className="truncate font-display text-[11.5px] font-medium leading-tight text-foreground">
                {trade.symbol}
              </p>
              <p className="truncate font-mono text-[9px] text-muted-foreground">
                {trade.name} · {trade.timeframe?.toUpperCase()} · {fmtDate(trade.at)} {fmtTime(trade.at)}
              </p>
            </div>

            <span className={`tnum shrink-0 font-mono text-[11px] ${trade.pnl >= 0 ? "text-up" : "text-down"}`}>
              {fmtSigned(trade.pnl)}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}