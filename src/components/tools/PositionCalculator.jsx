import { useState } from "react";
import { fmtMoney, fmtPrice } from "@/lib/format";

function toNumber(value) {
  const parsed = Number(String(value).replace(",", "."));
  return Number.isFinite(parsed) ? parsed : 0;
}

const INPUT =
  "tnum mt-1 h-11 w-full rounded-xl border border-border bg-secondary/40 px-3 font-mono text-[13px] text-foreground outline-none transition-colors focus:border-primary/50";

export default function PositionCalculator() {
  const [capital, setCapital] = useState("10000");
  const [risk, setRisk] = useState("1");
  const [entry, setEntry] = useState("");
  const [stop, setStop] = useState("");
  const [target, setTarget] = useState("");

  const cap = toNumber(capital);
  const riskPct = toNumber(risk);
  const entryPrice = toNumber(entry);
  const stopPrice = toNumber(stop);
  const targetPrice = toNumber(target);

  const valid = cap > 0 && riskPct > 0 && entryPrice > 0 && stopPrice > 0 && entryPrice !== stopPrice;
  const riskAmount = valid ? (cap * riskPct) / 100 : null;
  const distance = valid ? Math.abs(entryPrice - stopPrice) : null;
  const quantity = valid ? riskAmount / distance : null;
  const notional = valid ? quantity * entryPrice : null;
  const leverage = valid ? notional / cap : null;
  const isLong = valid ? stopPrice < entryPrice : false;
  const hasTarget =
    valid && targetPrice > 0 && (isLong ? targetPrice > entryPrice : targetPrice < entryPrice);
  const reward = hasTarget ? Math.abs(targetPrice - entryPrice) * quantity : null;
  const ratio = hasTarget ? Math.abs(targetPrice - entryPrice) / distance : null;
  const breakeven = hasTarget ? 100 / (1 + ratio) : null;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2">
        <Field label="Capital (USD)" value={capital} onChange={setCapital} />
        <Field label="Risco (%)" value={risk} onChange={setRisk} />
      </div>
      <Field label="Preço de entrada" value={entry} onChange={setEntry} />
      <div className="grid grid-cols-2 gap-2">
        <Field label="Stop loss" value={stop} onChange={setStop} />
        <Field label="Alvo (opcional)" value={target} onChange={setTarget} />
      </div>

      <div className="rounded-2xl border border-primary/25 bg-primary/[0.06] p-4">
        <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted-foreground">Quantidade a abrir</p>
        <p className="tnum mt-1 font-display text-[32px] font-medium leading-none text-foreground">
          {valid ? fmtPrice(quantity, quantity >= 100 ? 2 : 6) : "—"}
        </p>
        <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.12em] text-primary">
          {valid ? (isLong ? "compra (long)" : "venda (short)") : "define entrada e stop"}
        </p>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <Cell label="Risco em USD" value={valid ? fmtMoney(riskAmount) : "—"} tone="text-down" />
          <Cell label="Valor nocional" value={valid ? fmtMoney(notional) : "—"} />
          <Cell label="Alavancagem" value={valid ? `${fmtPrice(leverage, 2)}x` : "—"} />
          <Cell label="Ganho no alvo" value={hasTarget ? fmtMoney(reward) : "—"} tone="text-up" />
          <Cell label="Risco:Retorno" value={hasTarget ? `1:${fmtPrice(ratio, 2)}` : "—"} />
          <Cell label="Acerto mínimo" value={hasTarget ? `${fmtPrice(breakeven, 1)}%` : "—"} />
        </div>

        {valid && leverage > 10 ? (
          <p className="mt-3 font-mono text-[9.5px] leading-relaxed text-muted-foreground">
            Alavancagem acima de 10x: um stop mais largo ou menos risco aproxima o tamanho da posição ao capital.
          </p>
        ) : null}
      </div>
    </div>
  );
}

function Field({ label, value, onChange }) {
  return (
    <label className="block">
      <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted-foreground">{label}</span>
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        inputMode="decimal"
        placeholder="0"
        className={INPUT}
      />
    </label>
  );
}

function Cell({ label, value, tone }) {
  return (
    <div className="rounded-xl border border-border/70 bg-secondary/30 px-3 py-2">
      <p className="font-mono text-[8.5px] uppercase tracking-[0.14em] text-muted-foreground">{label}</p>
      <p className={`tnum mt-0.5 font-mono text-[12px] ${tone ?? "text-foreground"}`}>{value}</p>
    </div>
  );
}