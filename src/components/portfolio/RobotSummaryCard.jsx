import { Link } from "@tanstack/react-router";
import { Bot } from "lucide-react";
import { fmtSigned } from "@/lib/format";

export default function RobotSummaryCard({ robot, stats }) {
  const positive = (stats?.pnl ?? 0) >= 0;
  return (
    <Link to="/robos" className="block rounded-2xl border border-border bg-card/60 p-3.5 transition-colors hover:bg-card">
      <div className="flex items-center gap-1.5">
        <Bot className="h-3.5 w-3.5 text-primary" strokeWidth={1.9} />
        <span className="font-display text-[12px] font-medium text-foreground">{robot?.name ?? "Robô"}</span>
      </div>
      <p className={`tnum mt-2 font-mono text-[14px] ${positive ? "text-up" : "text-down"}`}>{fmtSigned(stats?.pnl ?? 0)}</p>
      <p className="mt-0.5 font-mono text-[9.5px] text-muted-foreground">
        {stats?.trades ?? 0} trades · {stats?.trades ? `${stats.winRate}%` : "—"} acerto
      </p>
      <p className="mt-0.5 font-mono text-[9.5px] text-muted-foreground">{stats?.open ?? 0} posição(ões) aberta(s)</p>
    </Link>
  );
}