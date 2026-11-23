import { Switch } from "@/components/ui/switch";
import { fmtDate, fmtMoney, fmtTime } from "@/lib/format";

export default function MtStatusCard({ account, stats, live, onSave, saving }) {
  const connected = Boolean(account.account_login);
  // A ponte recusa entradas novas quando a perda do dia passa do limite definido.
  const lossLimitPct = account.max_daily_loss_pct ?? 3;
  const dayStart = account.day_start_balance ?? account.balance;
  const lossBlocked = Boolean(dayStart && account.equity && account.equity <= dayStart * (1 - lossLimitPct / 100));
  const badge = !account.enabled
    ? "border-border bg-secondary/60 text-muted-foreground"
    : live
      ? "border-up/30 bg-up/10 text-up"
      : "border-[hsl(var(--chart-4)/0.35)] bg-[hsl(var(--chart-4)/0.12)] text-[hsl(var(--chart-4))]";

  return (
    <section className="rounded-2xl border border-border bg-card/50 p-3.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="font-display text-[12.5px] font-medium tracking-tight text-foreground">Ponte MetaTrader 5</h2>
          <p className="mt-0.5 truncate font-mono text-[9px] uppercase tracking-[0.14em] text-muted-foreground">
            {connected
              ? `conta ${account.account_login} · ${account.broker_server ?? "—"}${account.connection === "metaapi" ? " · nuvem" : ""}`
              : "conta ainda não ligada"}
          </p>
        </div>
        <span className={`shrink-0 rounded-full border px-1.5 py-0.5 font-mono text-[8.5px] uppercase tracking-[0.08em] ${badge}`}>
          {!account.enabled ? "desligada" : live ? "ligada" : "à espera"}
        </span>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2 border-t border-border/60 pt-3">
        <Metric label="Saldo" value={fmtMoney(account.balance)} />
        <Metric label="Equity" value={fmtMoney(account.equity)} />
        <Metric label="No MT5" value={`${stats.open} abertas`} tone="text-foreground" />
      </div>

      <p className="mt-2 font-mono text-[9px] leading-relaxed text-muted-foreground">
        {account.last_seen_at
          ? `último contacto ${fmtDate(account.last_seen_at)} · ${fmtTime(account.last_seen_at)}`
          : "sem contacto — instala o EA para ligar a conta"}
        {stats.waitingSpread ? ` · ${stats.waitingSpread} à espera de spread` : ""}
      </p>

      {lossBlocked ? (
        <p className="mt-2 rounded-xl border border-down/30 bg-down/10 px-2.5 py-2 font-mono text-[9px] leading-relaxed text-down">
          Perda diária de {lossLimitPct}% atingida ({fmtMoney(dayStart)} → {fmtMoney(account.equity)}): nenhuma
          entrada nova segue para o MT5 até ao próximo dia. Ajusta o limite em «Lotes e risco».
        </p>
      ) : null}

      <div className="mt-3 space-y-2.5 border-t border-border/60 pt-3">
        <ToggleRow
          label="Ponte ativa"
          hint="Aceita ordens novas dos robôs"
          checked={Boolean(account.enabled)}
          onChange={(value) => onSave({ enabled: value })}
          disabled={saving}
        />
        <ToggleRow
          label="Envio automático"
          hint="Cada entrada aceite é espelhada no MT5"
          checked={account.auto_send !== false}
          onChange={(value) => onSave({ auto_send: value })}
          disabled={saving}
        />
      </div>

      <div className="mt-3 flex items-center gap-1.5">
        {[
          { key: "demo", label: "Conta demo" },
          { key: "real", label: "Conta real" },
        ].map((option) => {
          const active = (account.mode ?? "demo") === option.key;
          return (
            <button
              key={option.key}
              type="button"
              disabled={saving}
              onClick={() => onSave({ mode: option.key })}
              className={`flex-1 rounded-full border px-2 py-1 font-mono text-[9.5px] uppercase tracking-[0.08em] transition-colors ${
                active
                  ? option.key === "real"
                    ? "border-down/40 bg-down/10 text-down"
                    : "border-primary/40 bg-primary/10 text-primary"
                  : "border-border text-muted-foreground"
              }`}
            >
              {option.label}
            </button>
          );
        })}
      </div>

      {account.mode === "real" ? (
        <p className="mt-2 font-mono text-[9px] leading-relaxed text-down">
          Conta real: as ordens executadas no MT5 movem dinheiro verdadeiro.
        </p>
      ) : null}
    </section>
  );
}

function Metric({ label, value, tone = "text-foreground" }) {
  return (
    <div>
      <p className="font-mono text-[8.5px] uppercase tracking-[0.12em] text-muted-foreground">{label}</p>
      <p className={`tnum mt-0.5 truncate font-mono text-[11px] ${tone}`}>{value}</p>
    </div>
  );
}

function ToggleRow({ label, hint, checked, onChange, disabled }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="font-display text-[11.5px] font-medium text-foreground">{label}</p>
        <p className="mt-0.5 text-[10px] leading-snug text-muted-foreground">{hint}</p>
      </div>
      <Switch checked={checked} onCheckedChange={onChange} disabled={disabled} />
    </div>
  );
}