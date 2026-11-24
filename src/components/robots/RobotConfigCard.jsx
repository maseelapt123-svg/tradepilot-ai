import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Play, Bot } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import LearnedBits from "@/components/robots/LearnedBits";
import PlanBits from "@/components/robots/PlanBits";
import { runRobotCycleFn, saveRobotFn } from "@/lib/server-fns";
import { decodePlan } from "@/lib/setup-plan";
import { fmtSigned } from "@/lib/format";

const ENTRY_TIMEFRAMES = ["auto", "5m", "15m", "30m", "1h", "4h"];

const TOGGLES = [
  { key: "enabled", label: "Ativo" },
  { key: "use_ai_filter", label: "Filtro IA" },
  { key: "partial_tp", label: "TP1 (15%)" },
  { key: "breakeven", label: "Break even (após TP1)" },
  { key: "remove_negatives", label: "Retirar negativos" },
];

export default function RobotConfigCard({ robot, stats }) {
  const [draft, setDraft] = useState({
    risk_per_trade: Math.min(robot.risk_per_trade ?? 1, 2),
    min_confirmations: robot.min_confirmations ?? 9,
    max_positions: robot.max_positions ?? 0,
  });
  const queryClient = useQueryClient();
  const plan = decodePlan(robot.setups_json);
  const planTimeframes = [...new Set(plan.map((entry) => entry.tf))];

  const save = useMutation({
    mutationFn: (patch) => saveRobotFn({ data: { key: robot.key, ...patch } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["portfolio"] }),
    onError: () => toast.error("Não foi possível guardar"),
  });

  const cycle = useMutation({
    mutationFn: () => runRobotCycleFn({ data: { key: robot.key } }),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["portfolio"] });
      toast.success(result.message);
    },
    onError: () => toast.error("O ciclo falhou"),
  });

  return (
    <div className="rounded-2xl border border-border bg-card/60 p-4">
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-2">
          <span className="grid h-8 w-8 place-items-center rounded-xl border border-border bg-secondary/60">
            <Bot className="h-4 w-4 text-primary" strokeWidth={1.9} />
          </span>
          <div>
            <p className="font-display text-[13.5px] font-medium text-foreground">{robot.name}</p>
            <p className="font-mono text-[9.5px] text-muted-foreground">
              {robot.max_positions > 0 ? `${robot.max_positions} posições máx.` : "sem limite de posições"}
            </p>
            {plan.length ? (
              <p className="mt-0.5 truncate font-mono text-[9px] text-primary">
                {plan.length} setups · {planTimeframes.map((tf) => tf.toUpperCase()).join(" ")} ·{" "}
                {(robot.pairs ?? []).length} pares
              </p>
            ) : robot.setup ? (
              <p className="mt-0.5 truncate font-mono text-[9px] text-primary">
                {robot.setup} · {(robot.setup_timeframe ?? "").toUpperCase()} · {(robot.pairs ?? []).length} pares
              </p>
            ) : null}
          </div>
        </div>
        <div className="text-right">
          <p className={`tnum font-mono text-[12px] ${(stats?.pnl ?? 0) >= 0 ? "text-up" : "text-down"}`}>
            {fmtSigned(stats?.pnl ?? 0)}
          </p>
          <p className="font-mono text-[9px] text-muted-foreground">
            {stats?.trades ?? 0} trades · {stats?.trades ? `${stats.winRate}%` : "—"}
          </p>
        </div>
      </div>

      <p className="mt-2.5 text-[11.5px] leading-relaxed text-muted-foreground">{robot.description}</p>

      <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2">
        {TOGGLES.map((toggle) => (
          <label key={toggle.key} className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">{toggle.label}</span>
            <Switch
              checked={!!robot[toggle.key]}
              onCheckedChange={(value) => save.mutate({ [toggle.key]: value })}
              className="scale-90"
            />
          </label>
        ))}
      </div>

      <PlanBits plan={plan} />
      <LearnedBits robot={robot} />

      <div className="mt-3">
        <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted-foreground">Velas de entrada</p>
        <div className="mt-1.5 flex gap-1.5">
          {ENTRY_TIMEFRAMES.map((tf) => {
            const active = (robot.entry_timeframe ?? "auto") === tf;
            return (
              <button
                key={tf}
                onClick={() => save.mutate({ entry_timeframe: tf })}
                className={`flex-1 rounded-lg border px-1.5 py-1 font-mono text-[10px] transition-colors ${
                  active
                    ? "border-primary/40 bg-primary/12 text-primary"
                    : "border-border text-muted-foreground hover:text-foreground"
                }`}
              >
                {tf === "auto" ? "Auto" : tf}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2">
        <Stepper
          label="Risco"
          value={`${draft.risk_per_trade.toFixed(1)}%`}
          onMinus={() => {
            const next = Math.max(0.1, Number((draft.risk_per_trade - 0.1).toFixed(1)));
            setDraft((d) => ({ ...d, risk_per_trade: next }));
            save.mutate({ risk_per_trade: next });
          }}
          onPlus={() => {
            const next = Math.min(2, Number((draft.risk_per_trade + 0.1).toFixed(1)));
            setDraft((d) => ({ ...d, risk_per_trade: next }));
            save.mutate({ risk_per_trade: next });
          }}
        />
        <Stepper
          label="Confirmações"
          value={`${draft.min_confirmations}/12`}
          onMinus={() => {
            const next = Math.max(1, draft.min_confirmations - 1);
            setDraft((d) => ({ ...d, min_confirmations: next }));
            save.mutate({ min_confirmations: next });
          }}
          onPlus={() => {
            const next = Math.min(12, draft.min_confirmations + 1);
            setDraft((d) => ({ ...d, min_confirmations: next }));
            save.mutate({ min_confirmations: next });
          }}
        />
      </div>

      <div className="mt-3 flex items-center justify-between gap-2">
        <span className="font-mono text-[9.5px] text-muted-foreground">
          {(robot.pairs ?? []).length ? `${robot.pairs.length} par(es) atribuído(s)` : "universo completo"}
        </span>
        <button
          onClick={() => cycle.mutate()}
          disabled={cycle.isPending || !robot.enabled}
          className="flex items-center gap-1.5 rounded-full border border-primary/35 bg-primary/12 px-3 py-1.5 font-display text-[11px] text-primary disabled:opacity-40"
        >
          <Play className="h-3 w-3" strokeWidth={2.4} />
          {cycle.isPending ? "A analisar…" : "Executar ciclo"}
        </button>
      </div>
    </div>
  );
}

function Stepper({ label, value, onMinus, onPlus }) {
  return (
    <div className="rounded-xl border border-border bg-secondary/30 px-3 py-2">
      <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted-foreground">{label}</p>
      <div className="mt-1 flex items-center justify-between">
        <button onClick={onMinus} className="text-muted-foreground transition-colors hover:text-foreground" aria-label={`Diminuir ${label}`}>
          −
        </button>
        <span className="tnum font-mono text-[11.5px] text-foreground">{value}</span>
        <button onClick={onPlus} className="text-muted-foreground transition-colors hover:text-foreground" aria-label={`Aumentar ${label}`}>
          +
        </button>
      </div>
    </div>
  );
}