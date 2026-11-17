import { Area, AreaChart, ResponsiveContainer, Tooltip, YAxis } from "recharts";
import { fmtMoney, fmtTime } from "@/lib/format";

export default function SimEquityChart({ curve, startBalance }) {
  if (!curve || curve.length < 2) return null;
  const positive = curve[curve.length - 1].balance >= startBalance;

  return (
    <section className="rounded-2xl border border-border bg-card/50 p-3.5">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-display text-[12.5px] font-medium tracking-tight text-foreground">Curva de capital</h2>
        <span className="font-mono text-[9px] text-muted-foreground">{curve.length} pontos</span>
      </div>

      <div className="mt-2 h-[150px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={curve} margin={{ top: 6, right: 2, bottom: 0, left: 2 }}>
            <defs>
              <linearGradient id="simEquity" x1="0" y1="0" x2="0" y2="1">
                <stop
                  offset="0%"
                  stopColor={positive ? "hsl(var(--up))" : "hsl(var(--down))"}
                  stopOpacity={0.35}
                />
                <stop
                  offset="100%"
                  stopColor={positive ? "hsl(var(--up))" : "hsl(var(--down))"}
                  stopOpacity={0}
                />
              </linearGradient>
            </defs>
            <YAxis hide domain={["dataMin", "dataMax"]} />
            <Tooltip content={<CurveTooltip />} cursor={{ stroke: "hsl(var(--border))" }} />
            <Area
              type="monotone"
              dataKey="balance"
              stroke={positive ? "hsl(var(--up))" : "hsl(var(--down))"}
              strokeWidth={1.6}
              fill="url(#simEquity)"
              dot={false}
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>

      <div className="mt-1 flex items-center justify-between font-mono text-[9px] text-muted-foreground">
        <span>{fmtMoney(startBalance)}</span>
        <span className="tnum">{fmtMoney(curve[curve.length - 1].balance)}</span>
      </div>
    </section>
  );
}

function CurveTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload;
  return (
    <div className="rounded-lg border border-border bg-popover px-2 py-1 shadow-lg">
      <p className="tnum font-mono text-[10px] text-foreground">{fmtMoney(point.balance)}</p>
      <p className="font-mono text-[8.5px] text-muted-foreground">{fmtTime(point.t)}</p>
    </div>
  );
}