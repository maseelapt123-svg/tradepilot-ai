import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { fmtMoney, fmtSigned } from "@/lib/format";

export default function AccountStrip({ equity = 0, dayPnl = 0, dayPct = 0, loading = false }) {
  const up = dayPnl >= 0;
  return (
    <div className="flex items-end justify-between">
      <div>
        <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">Capital simulado</p>
        <p className="tnum mt-1 font-display text-[30px] font-semibold leading-none tracking-tight text-foreground">
          {loading ? "—" : fmtMoney(equity)}
        </p>
      </div>
      <div
        className={`flex items-center gap-1 rounded-full border px-2 py-1 ${
          up ? "border-up/25 bg-up/10 text-up" : "border-down/25 bg-down/10 text-down"
        }`}
      >
        {up ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
        <span className="tnum font-mono text-[11px]">{fmtSigned(dayPnl)}</span>
        <span className="tnum font-mono text-[11px] opacity-70">{dayPct.toFixed(2)}%</span>
      </div>
    </div>
  );
}