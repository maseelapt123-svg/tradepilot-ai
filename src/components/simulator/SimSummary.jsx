import { fmtMoney, fmtPct, fmtSigned } from "@/lib/format";
import { SIM_MANAGE_LABELS } from "@/lib/sim-manage";

export default function SimSummary({ run }) {
  const positive = run.net_pnl >= 0;
  return (
    <section className="rounded-2xl border border-border bg-card/50 p-3.5">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-display text-[12.5px] font-medium tracking-tight text-foreground">Resultado</h2>
        <span className="font-mono text-[9px] text-muted-foreground">
          {run.period_label} · {run.trades} trades
        </span>
      </div>

      <div className="mt-3 flex items-end justify-between gap-3 rounded-xl border border-border/70 bg-secondary/25 p-3">
        <div>
          <p className="font-mono text-[8.5px] uppercase tracking-[0.12em] text-muted-foreground">Banca final</p>
          <p className="tnum mt-0.5 font-display text-[20px] font-medium tracking-tight text-foreground">
            {fmtMoney(run.final_balance)}
          </p>
        </div>
        <div className="text-right">
          <p className={`tnum font-mono text-[12px] ${positive ? "text-up" : "text-down"}`}>{fmtSigned(run.net_pnl)}</p>
          <p className={`tnum font-mono text-[10px] ${positive ? "text-up" : "text-down"}`}>{fmtPct(run.return_pct)}</p>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2.5">
        <Metric label="Acerto" value={run.trades ? `${run.win_rate}%` : "—"} hint={`${run.wins} de ${run.trades}`} />
        <Metric label="Profit factor" value={run.trades ? run.profit_factor.toFixed(2) : "—"} hint="ganhos / perdas" />
        <Metric label="Drawdown máximo" value={run.trades ? `${run.max_dd}%` : "—"} hint="pico até ao vale" />
        <Metric
          label="Melhor par"
          value={run.best ? run.best.symbol : "—"}
          hint={run.best ? fmtSigned(run.best.pnl) : "sem trades"}
          tone="text-up"
        />
      </div>

      {run.pairs.length ? (
        <div className="mt-3 border-t border-border/60 pt-2.5">
          <p className="font-mono text-[8.5px] uppercase tracking-[0.12em] text-muted-foreground">Pares que mais renderam</p>
          <div className="mt-1 space-y-1">
            {run.pairs.slice(0, 5).map((pair) => (
              <div key={pair.symbol} className="flex items-center justify-between gap-2">
                <span className="truncate font-mono text-[10px] text-foreground">
                  {pair.symbol}
                  <span className="ml-1.5 text-muted-foreground">{pair.trades}×</span>
                </span>
                <span className={`tnum font-mono text-[10px] ${pair.pnl >= 0 ? "text-up" : "text-down"}`}>
                  {fmtSigned(pair.pnl)}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <p className="mt-2.5 font-mono text-[9px] leading-relaxed text-muted-foreground">
        {run.setups_tested} setups · {run.timeframes.length} timeframes · {run.symbols} pares ·{" "}
        {(run.duration_ms / 1000).toFixed(1)}s
      </p>
      {run.removed_setups ? (
        <p className="mt-1 font-mono text-[9px] leading-relaxed text-muted-foreground">
          {run.removed_setups} setups negativas retiradas
          {run.targets_only ? " · só nos pares e timeframes em que dão lucro" : ""}.
        </p>
      ) : null}
      <p className="mt-1 font-mono text-[9px] leading-relaxed text-muted-foreground">
        {run.optimized ? "stop × ATR e R:R do otimizador" : "stop 1,5× ATR · R:R 2"} ·{" "}
        {run.settings.spread ? "com spreads" : "sem spreads"} ·{" "}
        {run.settings.compound ? "juro composto" : "risco fixo"} ·{" "}
        {run.settings.ai_filter ? "com filtro IA" : "sem filtro IA"} ·{" "}
        {(SIM_MANAGE_LABELS[run.settings.manage] ?? "sem gestão").toLowerCase()}
      </p>
      <p className="mt-1 font-mono text-[9px] leading-relaxed text-muted-foreground">
        risco 1% · máx. {run.settings.max_risk_pct ?? 6}% em aberto · travão diário{" "}
        {run.settings.max_daily_loss_pct ?? 10}% · objetivo diário {run.settings.daily_target_pct ?? 4}% · confirmações ≥{" "}
        {run.settings.min_votes ?? 10} · R:R com piso por mercado
      </p>
      {run.live_share < 100 ? (
        <p className="mt-1 font-mono text-[9px] leading-relaxed text-muted-foreground">
          {run.live_share}% das séries vieram de dados ao vivo; o resto correu sobre simulação.
        </p>
      ) : null}
    </section>
  );
}

function Metric({ label, value, hint, tone = "text-foreground" }) {
  return (
    <div>
      <p className="font-mono text-[8.5px] uppercase tracking-[0.12em] text-muted-foreground">{label}</p>
      <p className={`tnum mt-0.5 font-mono text-[12px] ${tone}`}>{value}</p>
      <p className="tnum font-mono text-[9px] text-muted-foreground">{hint}</p>
    </div>
  );
}