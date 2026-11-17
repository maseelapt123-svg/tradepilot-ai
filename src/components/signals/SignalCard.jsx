import { Link } from "@tanstack/react-router";
import { DirectionBadge } from "@/components/signals/SignalBits";
import { fmtPrice } from "@/lib/format";

export default function SignalCard({ signal }) {
  return (
    <Link
      to="/ativo/$symbol"
      params={{ symbol: signal.symbol }}
      className="block rounded-2xl border border-border bg-card/60 p-4 transition-colors hover:border-border/90 hover:bg-card"
    >
      <div className="flex items-start justify-between">
        <div>
          <p className="font-display text-[14px] font-medium leading-tight text-foreground">{signal.name}</p>
          <p className="mt-0.5 font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
            {signal.symbol} · {signal.strategy}
          </p>
        </div>
        <DirectionBadge direction={signal.direction} />
      </div>

      <div className="mt-3 flex items-center gap-3">
        <div className="flex-1">
          <div className="flex items-baseline justify-between">
            <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted-foreground">12 conf.</span>
            <span className="tnum font-mono text-[10.5px] text-foreground">
              {signal.twelve}
              <span className="text-muted-foreground">/12</span>
            </span>
          </div>
          <div className="mt-1 h-1 overflow-hidden rounded-full bg-secondary">
            <div className="h-full rounded-full bg-primary" style={{ width: `${(signal.twelve / 12) * 100}%` }} />
          </div>
        </div>
        <div className="flex-1">
          <div className="flex items-baseline justify-between">
            <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted-foreground">Sniper</span>
            <span className="tnum font-mono text-[10.5px] text-foreground">
              {signal.sniper}
              <span className="text-muted-foreground">/20</span>
            </span>
          </div>
          <div className="mt-1 h-1 overflow-hidden rounded-full bg-secondary">
            <div className="h-full rounded-full bg-foreground/70" style={{ width: `${(signal.sniper / 20) * 100}%` }} />
          </div>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2 border-t border-border/70 pt-2.5">
        <Cell label="Preço" value={fmtPrice(signal.price, signal.digits)} />
        <Cell label="Stop" value={signal.stop_loss ? fmtPrice(signal.stop_loss, signal.digits) : "—"} tone="down" />
        <Cell label="Alvo" value={signal.take_profit ? fmtPrice(signal.take_profit, signal.digits) : "—"} tone="up" />
      </div>
    </Link>
  );
}

function Cell({ label, value, tone = "neutral" }) {
  const color = tone === "up" ? "text-up" : tone === "down" ? "text-down" : "text-foreground";
  return (
    <div>
      <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted-foreground">{label}</p>
      <p className={`tnum mt-0.5 font-mono text-[11px] ${color}`}>{value}</p>
    </div>
  );
}