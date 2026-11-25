import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import SimOptimizerCard from "@/components/simulator/SimOptimizerCard";
import SimForm from "@/components/simulator/SimForm";
import SimManageCompare from "@/components/simulator/SimManageCompare";
import SimSummary from "@/components/simulator/SimSummary";
import SimEquityChart from "@/components/simulator/SimEquityChart";
import SimTimeframeTable from "@/components/simulator/SimTimeframeTable";
import SimSetupTable from "@/components/simulator/SimSetupTable";
import SimTradesList from "@/components/simulator/SimTradesList";
import { runSimulationFn } from "@/lib/sim-fns";
import { applyBestSetupFn, getLastOptimizerRunFn, optimizeAllSetupsFn } from "@/lib/server-fns";
import { STRATEGY_COUNT } from "@/lib/strategies";
import { LIVE_TIMEFRAMES } from "@/lib/timeframes";

export const Route = createFileRoute("/_authed/simulador")({
  head: () => ({ meta: [{ title: "Simulador · Meridian" }] }),
  component: SimulatorScreen,
});

function SimulatorScreen() {
  const [form, setForm] = useState({
    balance: "10000",
    period: "1m",
    timeframes: [...LIVE_TIMEFRAMES],
    mode: "optimized",
    removeNegatives: true,
    spread: true,
    compound: true,
    aiFilter: false,
    manage: "none",
  });

  const call = useServerFn(runSimulationFn);
  const fetchLast = useServerFn(getLastOptimizerRunFn);
  const optimizeFn = useServerFn(optimizeAllSetupsFn);
  const applyFn = useServerFn(applyBestSetupFn);

  const last = useQuery({ queryKey: ["sim-optimizer"], queryFn: () => fetchLast(), staleTime: 30_000 });
  const queryClient = useQueryClient();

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
      removeNegatives: form.removeNegatives,
      spread: form.spread,
      compound: form.compound,
      aiFilter: form.aiFilter,
      manage: form.manage,
    });
  };

  const optimization = useMutation({
    mutationFn: () => optimizeFn(),
    onSuccess: async () => {
      await last.refetch();
      toast.success("Setups otimizadas com os pares onde dão lucro.");
      submit();
    },
    onError: () => toast.error("O otimizador não terminou. Tenta outra vez."),
  });

  const apply = useMutation({
    mutationFn: () => applyFn(),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["portfolio"] });
      toast.success(
        `${result.setup} aplicada aos robôs · ${result.pairs} pares e ${
          result.timeframe === "todos" ? `${result.timeframes} timeframes` : result.timeframe.toUpperCase()
        }`,
      );
    },
    onError: () => toast.error("Corre o otimizador antes de aplicar aos robôs."),
  });

  const pending = mutation.isPending || optimization.isPending;
  const run = mutation.data;

  return (
    <div className="space-y-5">
      <header>
        <div className="flex items-baseline justify-between gap-3">
          <h1 className="font-display text-[19px] font-medium tracking-tight text-foreground">Simulador</h1>
          <span className="font-mono text-[10px] text-muted-foreground">histórico real</span>
        </div>
        <p className="mt-0.5 font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
          setups otimizadas · sem negativas
        </p>
      </header>

      <SimOptimizerCard
        last={last.data ?? null}
        pending={optimization.isPending}
        onOptimize={() => optimization.mutate()}
        onApply={() => apply.mutate()}
        applying={apply.isPending}
      />

      <SimForm form={form} onChange={onChange} onSubmit={submit} pending={pending} />

      {!pending ? <SimManageCompare form={form} /> : null}

      {pending ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-border bg-card/50 px-4 py-10 text-center font-mono text-[10px] text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={2.2} />
          {optimization.isPending
            ? `A testar as ${STRATEGY_COUNT} setups em todos os pares e timeframes…`
            : `A correr as setups em ${form.timeframes.length} timeframe${form.timeframes.length > 1 ? "s" : ""}…`}
        </div>
      ) : null}

      {run && !pending ? (
        <div className="space-y-3">
          <SimSummary run={run} />
          <SimEquityChart curve={run.curve} startBalance={run.start_balance} />
          <SimTimeframeTable rows={run.timeframes} />
          <SimSetupTable rows={run.setups} total={run.setups_tested} />
          <SimTradesList trades={run.recent} />
        </div>
      ) : null}

      {!run && !pending ? (
        <section className="rounded-2xl border border-dashed border-border bg-card/30 p-3.5">
          <p className="text-[11.5px] leading-relaxed text-muted-foreground">
            Corre primeiro o otimizador: ele escolhe por setup o stop × ATR, o R:R e os pares e timeframes onde ela deu
            lucro. Depois a simulação usa só essas combinações e retira as setups negativas. Se preferires, escolhe
            «Stop padrão» para correr as {STRATEGY_COUNT} setups em todo o lado.
          </p>
        </section>
      ) : null}
    </div>
  );
}