import { Loader2, Play } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { SIM_PERIODS, SIM_PERIOD_KEYS } from "@/lib/sim-periods";

const QUICK_BALANCES = [1000, 5000, 10000, 50000];

export default function SimForm({ form, onChange, onSubmit, pending }) {
  return (
    <section className="rounded-2xl border border-border bg-card/50 p-3.5">
      <h2 className="font-display text-[12.5px] font-medium tracking-tight text-foreground">Configurar simulação</h2>
      <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
        Corre os sinais de confluência em todos os pares e aplica os trades a uma banca única, com risco de 1% por entrada.
      </p>

      <p className="mt-3 font-mono text-[8.5px] uppercase tracking-[0.12em] text-muted-foreground">Banca inicial</p>
      <Input
        value={form.balance}
        onChange={(event) => onChange({ balance: event.target.value })}
        inputMode="decimal"
        className="tnum mt-1 h-10 rounded-xl border-border bg-secondary/40 font-mono text-[13px]"
        aria-label="Banca inicial"
      />
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {QUICK_BALANCES.map((value) => {
          const active = Number(form.balance) === value;
          return (
            <button
              key={value}
              type="button"
              onClick={() => onChange({ balance: String(value) })}
              className={`rounded-full border px-2.5 py-0.5 font-mono text-[9.5px] transition-colors ${
                active
                  ? "border-primary/40 bg-primary/15 text-primary"
                  : "border-border bg-card/40 text-muted-foreground hover:text-foreground"
              }`}
            >
              {value.toLocaleString("pt-PT")}
            </button>
          );
        })}
      </div>

      <p className="mt-3 font-mono text-[8.5px] uppercase tracking-[0.12em] text-muted-foreground">Período</p>
      <div className="mt-1.5 grid grid-cols-5 gap-1.5">
        {SIM_PERIOD_KEYS.map((key) => {
          const active = form.period === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => onChange({ period: key })}
              className={`rounded-lg border px-1 py-1.5 font-display text-[10px] transition-colors ${
                active
                  ? "border-primary/40 bg-primary/15 text-primary"
                  : "border-border bg-card/40 text-muted-foreground hover:text-foreground"
              }`}
            >
              {SIM_PERIODS[key].short}
            </button>
          );
        })}
      </div>
      <p className="mt-1.5 font-mono text-[9px] text-muted-foreground">
        base de velas: {SIM_PERIODS[form.period]?.timeframe?.toUpperCase()}
      </p>

      <div className="mt-3 divide-y divide-border/60 rounded-xl border border-border/70">
        <ToggleRow
          label="Spreads"
          hint="custo de execução em cada entrada"
          checked={form.spread}
          onCheckedChange={(value) => onChange({ spread: value })}
        />
        <ToggleRow
          label="Juro composto"
          hint="o risco acompanha o saldo a cada trade"
          checked={form.compound}
          onCheckedChange={(value) => onChange({ compound: value })}
        />
        <ToggleRow
          label="Filtro IA"
          hint="só entra com confluência forte e tendência alinhada"
          checked={form.aiFilter}
          onCheckedChange={(value) => onChange({ aiFilter: value })}
        />
      </div>

      <button
        type="button"
        onClick={onSubmit}
        disabled={pending}
        className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-primary py-2.5 font-display text-[12.5px] font-semibold text-primary-foreground transition-opacity disabled:opacity-60"
      >
        {pending ? (
          <>
            <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={2.2} />
            A simular…
          </>
        ) : (
          <>
            <Play className="h-3.5 w-3.5" strokeWidth={2.2} />
            Correr simulação
          </>
        )}
      </button>
    </section>
  );
}

function ToggleRow({ label, hint, checked, onCheckedChange }) {
  return (
    <div className="flex items-center justify-between gap-3 px-3 py-2.5">
      <div className="min-w-0">
        <p className="font-display text-[11.5px] text-foreground">{label}</p>
        <p className="truncate font-mono text-[9px] text-muted-foreground">{hint}</p>
      </div>
      <Switch checked={checked} onCheckedChange={onCheckedChange} />
    </div>
  );
}