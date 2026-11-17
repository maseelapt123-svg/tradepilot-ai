import { fmtPrice } from "@/lib/format";

const W = 360;
const H = 208;
const PAD_T = 12;
const PAD_B = 24;
const PAD_R = 52;

export default function CandleChart({ candles = [], levels = { supports: [], resistances: [] }, vwap, digits = 2 }) {
  if (!candles || candles.length < 3) {
    return (
      <div className="grid h-[208px] place-items-center rounded-2xl border border-border bg-card/50">
        <span className="font-mono text-[11px] text-muted-foreground">A carregar gráfico…</span>
      </div>
    );
  }

  const innerW = W;
  const innerH = H - PAD_T - PAD_B;
  const overlay = [
    ...levels.supports.map((l) => l.price),
    ...levels.resistances.map((l) => l.price),
    ...(vwap ? [vwap] : []),
  ];
  const min = Math.min(...candles.map((c) => c.l), ...overlay);
  const max = Math.max(...candles.map((c) => c.h), ...overlay);
  const span = max - min || 1;
  const y = (price) => PAD_T + innerH - ((price - min) / span) * innerH;
  const step = innerW / candles.length;
  const bodyWidth = Math.max(step * 0.55, 1.4);

  const gridPrices = [0, 0.25, 0.5, 0.75, 1].map((ratio) => min + span * ratio);

  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card/50">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Gráfico de velas">
        {gridPrices.map((price) => (
          <g key={`grid-${price}`}>
            <line x1="0" x2={W - PAD_R + 6} y1={y(price)} y2={y(price)} stroke="hsl(var(--border))" strokeWidth="0.6" strokeDasharray="2 4" />
            <text x={W - PAD_R + 10} y={y(price) + 3} fill="hsl(var(--muted-foreground))" fontSize="7.5" fontFamily="JetBrains Mono, monospace">
              {fmtPrice(price, digits)}
            </text>
          </g>
        ))}

        {candles.map((c, index) => {
          const x = index * step + step / 2;
          const up = c.c >= c.o;
          const color = up ? "hsl(var(--up))" : "hsl(var(--down))";
          const top = y(Math.max(c.o, c.c));
          const bottom = y(Math.min(c.o, c.c));
          return (
            <g key={c.t ?? index}>
              <line x1={x} x2={x} y1={y(c.h)} y2={y(c.l)} stroke={color} strokeWidth="0.8" opacity="0.85" />
              <rect
                x={x - bodyWidth / 2}
                y={top}
                width={bodyWidth}
                height={Math.max(bottom - top, 0.8)}
                fill={color}
                opacity={up ? 0.9 : 0.95}
                rx="0.4"
              />
            </g>
          );
        })}

        {vwap ? (
          <g>
            <line x1="0" x2={W - PAD_R + 6} y1={y(vwap)} y2={y(vwap)} stroke="hsl(var(--foreground))" strokeWidth="0.9" strokeDasharray="5 3" opacity="0.5" />
            <text x="3" y={y(vwap) - 3} fill="hsl(var(--foreground))" fontSize="7" opacity="0.6" fontFamily="JetBrains Mono, monospace">
              VWAP
            </text>
          </g>
        ) : null}

        {levels.resistances.map((level, i) => (
          <g key={`r-${i}`}>
            <line x1="0" x2={W - PAD_R + 6} y1={y(level.price)} y2={y(level.price)} stroke="hsl(var(--down))" strokeWidth="0.7" strokeDasharray="3 3" opacity="0.65" />
            <text x="3" y={y(level.price) - 3} fill="hsl(var(--down))" fontSize="7" opacity="0.85" fontFamily="JetBrains Mono, monospace">
              R{level.touches > 1 ? ` ${level.touches}x` : ""}
            </text>
          </g>
        ))}

        {levels.supports.map((level, i) => (
          <g key={`s-${i}`}>
            <line x1="0" x2={W - PAD_R + 6} y1={y(level.price)} y2={y(level.price)} stroke="hsl(var(--up))" strokeWidth="0.7" strokeDasharray="3 3" opacity="0.65" />
            <text x="3" y={y(level.price) - 3} fill="hsl(var(--up))" fontSize="7" opacity="0.85" fontFamily="JetBrains Mono, monospace">
              S{level.touches > 1 ? ` ${level.touches}x` : ""}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}