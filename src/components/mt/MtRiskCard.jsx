import { useState } from "react";
import { Loader2, ShieldCheck } from "lucide-react";
import { Switch } from "@/components/ui/switch";

const FIELDS = [
  { key: "risk_per_trade", label: "Risco por trade (máx. 2%)", suffix: "%", step: "0.1", min: "0.1", max: "2" },
  { key: "max_lot", label: "Lote máximo", suffix: "lots", step: "0.01", min: "0.01", max: "100" },
  { key: "max_positions", label: "Máx. posições", suffix: "no MT5", step: "1", min: "1", max: "50" },
  { key: "max_daily_loss_pct", label: "Perda diária máx.", suffix: "%", step: "0.5", min: "0.5", max: "50" },
  { key: "daily_target_pct", label: "Objetivo diário (4 a 6, para ao atingir)", suffix: "%", step: "0.5", min: "4", max: "6" },
  { key: "max_spread_points", label: "Spread máximo", suffix: "pontos", step: "1", min: "1", max: "500" },
  { key: "min_rr", label: "R:R mínimo (1 para 2)", suffix: "×", step: "0.1", min: "2", max: "10" },
  { key: "fixed_lot", label: "Lote fixo", suffix: "lots", step: "0.01", min: "0.01", max: "100" },
  { key: "deviation_points", label: "Desvio aceite", suffix: "pontos", step: "1", min: "1", max: "300" },
];

export default function MtRiskCard({ account, onSave, saving }) {
  const [form, setForm] = useState({
    risk_per_trade: account.risk_per_trade ?? 1,
    lot_mode: account.lot_mode ?? "risk",
    fixed_lot: account.fixed_lot ?? 0.01,
    max_lot: account.max_lot ?? 1,
    max_positions: account.max_positions ?? 30,
    max_daily_loss_pct: account.max_daily_loss_pct ?? 3,
    daily_target_pct: account.daily_target_pct ?? 4,
    max_spread_points: account.max_spread_points ?? 30,
    adjust_for_spread: account.adjust_for_spread !== false,
    min_rr: account.min_rr ?? 2,
    deviation_points: account.deviation_points ?? 20,
  });

  const visible = FIELDS.filter((field) =>
    field.key === "fixed_lot" ? form.lot_mode === "fixed" : field.key === "risk_per_trade" ? form.lot_mode !== "fixed" : true,
  );

  const update = (key, value) => setForm((previous) => ({ ...previous, [key]: value }));

  return (
    <section className="rounded-2xl border border-border bg-card/50 p-3.5">
      <div className="flex items-center gap-2">
        <ShieldCheck className="h-[14px] w-[14px] text-primary" strokeWidth={1.9} />
        <h2 className="font-display text-[12.5px] font-medium tracking-tight text-foreground">Lotes e risco</h2>
      </div>

      <div className="mt-2.5 flex items-center gap-1.5">
        {[
          { key: "risk", label: "Risco por trade" },
          { key: "fixed", label: "Lote fixo" },
        ].map((option) => {
          const active = form.lot_mode === option.key;
          return (
            <button
              key={option.key}
              type="button"
              onClick={() => update("lot_mode", option.key)}
              className={`flex-1 rounded-full border px-2 py-1 font-mono text-[9.5px] uppercase tracking-[0.08em] transition-colors ${
                active ? "border-primary/40 bg-primary/10 text-primary" : "border-border text-muted-foreground"
              }`}
            >
              {option.label}
            </button>
          );
        })}
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2">
        {visible.map((field) => (
          <label key={field.key} className="block">
            <span className="font-mono text-[8.5px] uppercase tracking-[0.1em] text-muted-foreground">{field.label}</span>
            <span className="mt-1 flex items-center gap-1 rounded-xl border border-border/70 bg-secondary/40 px-2 py-1.5">
              <input
                type="number"
                inputMode="decimal"
                step={field.step}
                min={field.min}
                max={field.max}
                value={form[field.key]}
                onChange={(event) => update(field.key, Number(event.target.value))}
                className="tnum w-full bg-transparent font-mono text-[11.5px] text-foreground outline-none"
              />
              <span className="shrink-0 font-mono text-[8.5px] text-muted-foreground">{field.suffix}</span>
            </span>
          </label>
        ))}
      </div>

      <div className="mt-3 flex items-center justify-between gap-3 border-t border-border/60 pt-3">
        <div className="min-w-0">
          <p className="font-display text-[11.5px] font-medium text-foreground">Ajustar ao spread</p>
          <p className="mt-0.5 text-[10px] leading-snug text-muted-foreground">
            Espera pelo spread aceitável e recalcula o alvo para manter o R:R.
          </p>
        </div>
        <Switch checked={form.adjust_for_spread} onCheckedChange={(value) => update("adjust_for_spread", value)} />
      </div>

      <button
        type="button"
        onClick={() => onSave(form)}
        disabled={saving}
        className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-primary py-2.5 font-display text-[12.5px] font-semibold text-primary-foreground transition-opacity disabled:opacity-60"
      >
        {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={2.2} /> : null}
        Guardar regras
      </button>
    </section>
  );
}