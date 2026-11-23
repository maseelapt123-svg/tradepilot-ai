import { Sparkles, X } from "lucide-react";
import { fmtMoney, fmtPrice, fmtSigned } from "@/lib/format";

const ROBOT_LABELS = { robo1: "Robô 1", robo2: "Robô 2", manual: "Manual" };

export default function PositionRow({ position, onClose, closing, onAnalyze }) {
  const isOpen = position.status === "open";
  const pnl = isOpen ? position.live_pnl : position.pnl ?? 0;
  const pct = isOpen ? position.live_pct : position.pnl_pct ?? 0;
  const positive = pnl >= 0;

  return (
    <div className="flex items-center gap-3 py-3">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <p className="truncate font-display text-[13px] font-medium text-foreground">{position.name || position.symbol}</p>
          <span
            className={`rounded px-1 font-mono text-[8.5px] uppercase tracking-[0.1em] ${
              position.side === "long" ? "bg-up/12 text-up" : "bg-down/12 text-down"
            }`}
          >
            {position.side === "long" ? "compra" : "venda"}
          </span>
        </div>
        <p className="mt-0.5 font-mono text-[9.5px] text-muted-foreground">
          {ROBOT_LABELS[position.robot] ?? "Manual"} · {position.strategy || "manual"} · {fmtPrice(position.size, 4)} un.
        </p>
        <p className="mt-0.5 font-mono text-[9.5px] text-muted-foreground">
          entrada {fmtPrice(position.entry_price, position.entry_price < 10 ? 4 : 2)}
          {isOpen ? ` · atual ${fmtPrice(position.mark_price, position.mark_price < 10 ? 4 : 2)}` : ` · saída ${fmtPrice(position.exit_price, 2)}`}
        </p>
      </div>

      <div className="text-right">
        <p className={`tnum font-mono text-[12.5px] ${positive ? "text-up" : "text-down"}`}>
          {isOpen ? fmtSigned(pnl) : fmtMoney(pnl)}
        </p>
        <p className={`tnum font-mono text-[10px] ${positive ? "text-up/80" : "text-down/80"}`}>
          {pct > 0 ? "+" : ""}
          {pct?.toFixed(2) ?? "0.00"}%
        </p>
      </div>

      {isOpen && onClose ? (
        <button
          onClick={() => onClose(position)}
          disabled={closing}
          className="grid h-7 w-7 place-items-center rounded-full border border-border text-muted-foreground transition-colors hover:border-down/40 hover:text-down disabled:opacity-40"
          aria-label="Fechar posição"
        >
          <X className="h-3 w-3" strokeWidth={2} />
        </button>
      ) : null}

      {!isOpen && pnl < 0 && onAnalyze ? (
        <button
          onClick={() => onAnalyze(position)}
          className={`grid h-7 w-7 shrink-0 place-items-center rounded-full border transition-colors ${
            position.fix_applied
              ? "border-up/40 text-up"
              : "border-border text-muted-foreground hover:border-primary/40 hover:text-primary"
          }`}
          aria-label={position.fix_applied ? "Correção aplicada" : "Porque deu red"}
        >
          <Sparkles className="h-3 w-3" strokeWidth={2} />
        </button>
      ) : null}
    </div>
  );
}