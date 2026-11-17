import { Check, Minus, X } from "lucide-react";
import { DirectionBadge, ScoreBar, StructureBadge } from "@/components/signals/SignalBits";
import { HTF_BY_TIMEFRAME, TF_SHORT } from "@/lib/timeframes";
import { fmtPrice } from "@/lib/format";

export default function SignalPanel({ signal, timeframe = "1h" }) {
  const [htfLabel, dailyLabel] = HTF_BY_TIMEFRAME[timeframe] ?? ["4h", "1d"];
  const rows = [
    { label: `Entrada · ${TF_SHORT[timeframe] ?? "1H"}`, value: signal.structure.entry },
    { label: `Maior · ${(TF_SHORT[htfLabel] ?? htfLabel).toUpperCase()}`, value: signal.structure.htf },
    { label: `Diário`, value: signal.structure.daily },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-[15px] font-medium tracking-tight text-foreground">Confirmação multi-timeframe</h2>
        <DirectionBadge direction={signal.direction} />
      </div>

      <div className="grid grid-cols-3 gap-2">
        {rows.map((row) => (
          <div key={row.label} className="rounded-2xl border border-border bg-card/60 px-3 py-2.5">
            <p className="font-mono text-[9px] uppercase tracking-[0.12em] text-muted-foreground">{row.label}</p>
            <div className="mt-1">
              <StructureBadge value={row.value} />
            </div>
          </div>
        ))}
      </div>

      <div className="space-y-3 rounded-2xl border border-border bg-card/60 p-4">
        <ScoreBar label="12 Confirmações" value={signal.twelve} max={12} />
        <ScoreBar label="Sniper 20" value={signal.sniper} max={20} tone="muted" />
        <div className="grid grid-cols-3 gap-2 border-t border-border/70 pt-3">
          <Metric label="Entrada" value={signal.entry ? fmtPrice(signal.entry, signal.digits) : "—"} />
          <Metric label="Stop" value={signal.stop_loss ? fmtPrice(signal.stop_loss, signal.digits) : "—"} tone="down" />
          <Metric label="Alvo" value={signal.take_profit ? fmtPrice(signal.take_profit, signal.digits) : "—"} tone="up" />
        </div>
        <p className="font-mono text-[10px] text-muted-foreground">
          Rácio risco/retorno {signal.rr > 0 ? `1 : ${signal.rr}` : "—"} · estratégia {signal.strategy}
        </p>
      </div>

      <div className="rounded-2xl border border-border bg-card/60 p-4">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-[13px] font-medium text-foreground">Smart Money</h3>
          <span className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">
            {signal.twelve}/{12} confirmações
          </span>
        </div>
        <ul className="mt-3 space-y-2">
          {signal.confirmations.map((check) => (
            <li key={check.key} className="flex items-start gap-2">
              <span
                className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full border ${
                  check.ok
                    ? "border-up/40 bg-up/15 text-up"
                    : check.verdict === "neutral"
                      ? "border-border bg-secondary text-muted-foreground"
                      : "border-down/30 bg-down/10 text-down"
                }`}
              >
                {check.ok ? <Check className="h-2.5 w-2.5" /> : check.verdict === "neutral" ? <Minus className="h-2.5 w-2.5" /> : <X className="h-2.5 w-2.5" />}
              </span>
              <div className="min-w-0 flex-1">
                <p className={`text-[12px] leading-tight ${check.ok ? "text-foreground" : "text-muted-foreground"}`}>{check.label}</p>
                <p className="mt-0.5 truncate font-mono text-[9.5px] text-muted-foreground">{check.detail}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Panel title="Order blocks">
          {signal.orderBlocks.length ? (
            signal.orderBlocks.map((block, i) => (
              <li key={i} className="flex items-center justify-between font-mono text-[10.5px]">
                <span className={block.type === "bull" ? "text-up" : "text-down"}>{block.type === "bull" ? "Compra" : "Venda"}</span>
                <span className="tnum text-foreground/80">
                  {fmtPrice(block.low, signal.digits)} – {fmtPrice(block.high, signal.digits)}
                </span>
              </li>
            ))
          ) : (
            <li className="font-mono text-[10.5px] text-muted-foreground">Nenhum em destaque</li>
          )}
        </Panel>
        <Panel title="Zonas de liquidez">
          {[...signal.liquidity.above, ...signal.liquidity.below].length ? (
            [...signal.liquidity.above, ...signal.liquidity.below].map((zone, i) => (
              <li key={i} className="flex items-center justify-between font-mono text-[10.5px]">
                <span className="text-muted-foreground">{i < signal.liquidity.above.length ? "Acima" : "Abaixo"}</span>
                <span className="tnum text-foreground/80">{fmtPrice(zone.price, signal.digits)}</span>
              </li>
            ))
          ) : (
            <li className="font-mono text-[10.5px] text-muted-foreground">Sem zonas relevantes</li>
          )}
        </Panel>
      </div>

      {signal.patterns.length ? (
        <div className="flex flex-wrap gap-1.5">
          {signal.patterns.map((pattern) => (
            <span
              key={pattern.key}
              className={`rounded-full border px-2 py-0.5 font-mono text-[9.5px] ${
                pattern.dir === "bull"
                  ? "border-up/25 text-up"
                  : pattern.dir === "bear"
                    ? "border-down/25 text-down"
                    : "border-border text-muted-foreground"
              }`}
            >
              {pattern.label}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function Metric({ label, value, tone = "neutral" }) {
  const color = tone === "up" ? "text-up" : tone === "down" ? "text-down" : "text-foreground";
  return (
    <div>
      <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted-foreground">{label}</p>
      <p className={`tnum mt-0.5 font-mono text-[11.5px] ${color}`}>{value}</p>
    </div>
  );
}

function Panel({ title, children }) {
  return (
    <div className="rounded-2xl border border-border bg-card/60 p-3.5">
      <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted-foreground">{title}</p>
      <ul className="mt-2 space-y-1.5">{children}</ul>
    </div>
  );
}