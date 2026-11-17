import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import SimForm from "@/components/simulator/SimForm";
import SimSummary from "@/components/simulator/SimSummary";
import SimEquityChart from "@/components/simulator/SimEquityChart";
import SimTimeframeTable from "@/components/simulator/SimTimeframeTable";
import SimSetupTable from "@/components/simulator/SimSetupTable";
import SimTradesList from "@/components/simulator/SimTradesList";
import { runSimulationFn } from "@/lib/sim-fns";
import { TIMEFRAMES } from "@/lib/timeframes";

export const Route = createFileRoute("/_authed/simulador")({
  head: () => ({ meta: [{ title: "Simulador · Meridian" }] }),
  component: SimulatorScreen,
});

function SimulatorScreen() {
  const [form, setForm] = useState({
    balance: "10000",
    period: "1m",
    timeframes: [...TIMEFRAMES],
    mode: "optimized",
    spread: true,
    compound: true,
    aiFilter: false,
  });

  const call = useServerFn(runSimulationFn);
  const mutation = useMutation({
    mutationFn: (payload) => call({ data: payload }),
    onError: () => toast.error("A simulação não terminou. Tenta outra vez."),
  });

  const onChange = (patch) => setForm((current) => ({ ...current, ...patch }));

  const submit = () => {
    const balance = Number(String(form.balance).replace(",", "."));
    if (!Number.isFinite(balance) || balance < 100) {
      toast.error("Indica uma banca de pelo menos 100.");
      return;
    }
    mutation.mutate({
      period: form.period,
      balance,
      timeframes: form.timeframes,
      mode: form.mode,
      spread: form.spread,
      compound: form.compound,
      aiFilter: form.aiFilter,
    });
  };

  const run = mutation.data;

  return (
    <div className="space-y-5">
      <header>
        <div className="flex items-baseline justify-between gap-3">
          <h1 className="font-display text-[19px] font-medium tracking-tight text-foreground">Simulador</h1>
          <span className="font-mono text-[10px] text-muted-foreground">histórico real</span>
        </div>
        <p className="mt-0.5 font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
          todas as setups · todos os timeframes
        </p>
      </header>

      <SimForm form={form} onChange={onChange} onSubmit={submit} pending={mutation.isPending} />

      {mutation.isPending ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-border bg-card/50 px-4 py-10 text-center font-mono text-[10px] text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={2.2} />
          A correr 41 setups em {form.timeframes.length} timeframe{form.timeframes.length > 1 ? "s" : ""}…
        </div>
      ) : null}

      {run && !mutation.isPending ? (
        <div className="space-y-3">
          <SimSummary run={run} />
          <SimEquityChart curve={run.curve} startBalance={run.start_balance} />
          <SimTimeframeTable rows={run.timeframes} />
          <SimSetupTable rows={run.setups} total={run.setups_tested} />
          <SimTradesList trades={run.recent} />
        </div>
      ) : null}

      {!run && !mutation.isPending ? (
        <section className="rounded-2xl border border-dashed border-border bg-card/30 p-3.5">
          <p className="text-[11.5px] leading-relaxed text-muted-foreground">
            O simulador pega nas 41 setups com o stop × ATR e o R:R que passaram no otimizador e corre-as em todos os
            pares, timeframe a timeframe, com stop, alvo e risco de 1% da banca por entrada. Se nunca correste o
            otimizador, escolhe «Stop padrão» ou corre primeiro o otimizador em Estratégias.
          </p>
        </section>
      ) : null}
    </div>
  );
}