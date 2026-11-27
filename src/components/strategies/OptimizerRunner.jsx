import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Bot, Loader2, Sparkles, Trophy } from "lucide-react";
import OptimizerResultRow from "@/components/strategies/OptimizerResultRow";
import OptimizerInsights from "@/components/strategies/OptimizerInsights";
import OptimizerSummary from "@/components/strategies/OptimizerSummary";
import ProfitLeaders from "@/components/strategies/ProfitLeaders";
import PairProfitCard from "@/components/strategies/PairProfitCard";
import { applyBestSetupFn, optimizeAllSetupsFn, getLastOptimizerRunFn } from "@/lib/server-fns";
import { MARKETS } from "@/lib/markets";
import { OPTIMIZER, STRATEGY_COUNT, inOptimizer } from "@/lib/strategies";
import { fmtDate, fmtPct, fmtTime } from "@/lib/format";

export default function OptimizerRunner() {
  const [onlyApproved, setOnlyApproved] = useState(false);
  const queryClient = useQueryClient();

  const query = useQuery({ queryKey: ["optimizer-run"], queryFn: () => getLastOptimizerRunFn() });
  const mutation = useMutation({
    mutationFn: () => optimizeAllSetupsFn(),
    onSuccess: (data) => {
      queryClient.setQueryData(["optimizer-run"], data);
      toast.success(`${data.approved} setup(s) aprovados na otimização`);
    },
    onError: () => toast.error("A otimização não terminou. Tenta outra vez."),
  });

  const apply = useMutation({
    mutationFn: () => applyBestSetupFn(),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["portfolio"] });
      toast.success(
        `${data.setups} setups aplicados aos robôs · ${data.strategies} estratégias · ${
          data.timeframes.length
        } timeframe(s) (${data.timeframes.map((tf) => tf.toUpperCase()).join(" ")}) · ${data.pairs} pares${
          data.patterns ? ` · ${data.patterns} padrões a favor` : ""
        }${data.avoided ? `, ${data.avoided} de fora` : ""}${data.hot ? ` · ${data.hot} pares a 20%+/semana` : ""}`,
      );
    },
    onError: () => toast.error("Corre o otimizador antes de aplicar aos robôs."),
  });

  const run = mutation.data ?? query.data;
  const results = run?.results ?? [];
  const visible = onlyApproved ? results.filter((item) => item.approved) : results;

  return (
    <section className="rounded-2xl border border-border bg-card/50 p-3.5">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-[14px] w-[14px] text-primary" strokeWidth={1.9} />
          <h2 className="font-display text-[12.5px] font-medium tracking-tight text-foreground">Otimizar todos os setups</h2>
        </div>
        {run ? (
          <span className="shrink-0 font-mono text-[9px] text-muted-foreground">
            {fmtDate(run.ran_at)} · {fmtTime(run.ran_at)}
          </span>
        ) : null}
      </div>

      <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
        Corre as {STRATEGY_COUNT} estratégias nos {MARKETS.filter((asset) => inOptimizer(asset.market, "1d")).length} pares e {OPTIMIZER.timeframes.length} timeframes, testa
        stop e R:R e fica só com o que passa a tua regra.
      </p>

      <button
        type="button"
        onClick={() => mutation.mutate()}
        disabled={mutation.isPending}
        className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-primary py-2.5 font-display text-[12.5px] font-semibold text-primary-foreground transition-opacity disabled:opacity-60"
      >
        {mutation.isPending ? (
          <>
            <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={2.2} />
            A testar as {STRATEGY_COUNT} estratégias…
          </>
        ) : (
          <>
            <Sparkles className="h-3.5 w-3.5" strokeWidth={2.2} />
            Otimizar todos os setups
          </>
        )}
      </button>

      {run ? (
        <div className="mt-3 space-y-3">
          <div className="grid grid-cols-3 gap-2 border-t border-border/60 pt-3">
            <Metric label="Aprovadas" value={`${run.approved}/${STRATEGY_COUNT}`} tone="text-primary" />
            <Metric label="Combinações" value={Number(run.combinations ?? 0).toLocaleString("pt-PT")} />
            <Metric label="Duração" value={`${((run.duration_ms ?? 0) / 1000).toFixed(1)}s`} />
          </div>

          {run.best ? (
            <div className="flex gap-2 rounded-xl border border-primary/25 bg-primary/[0.07] p-2.5">
              <Trophy className="mt-0.5 h-[13px] w-[13px] shrink-0 text-primary" strokeWidth={1.9} />
              <div className="min-w-0">
                <p className="truncate font-display text-[11px] font-medium text-foreground">{run.best.label}</p>
                <p className="tnum mt-0.5 font-mono text-[9.5px] text-muted-foreground">
                  {fmtPct(run.best.netPct, 1)} · {run.best.winRate}% de acerto
                </p>
              </div>
            </div>
          ) : null}

          {run.summary?.trades ? <OptimizerSummary summary={run.summary} /> : null}

          <PairProfitCard pairs={run.pairs_by_profit ?? []} />

          <button
            type="button"
            onClick={() => apply.mutate()}
            disabled={apply.isPending}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-primary/40 bg-primary/10 py-2.5 font-display text-[12px] font-semibold text-primary transition-opacity disabled:opacity-60"
          >
            {apply.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={2.2} />
            ) : (
              <Bot className="h-3.5 w-3.5" strokeWidth={2.2} />
            )}
            {apply.isPending ? "A aplicar aos robôs…" : "Aplicar aos robôs"}
          </button>

          <ProfitLeaders combos={run.combos ?? []} total={run.combos_total ?? 0} />

          <OptimizerInsights
            patterns={run.patterns ?? []}
            reasons={run.reasons ?? []}
            weakPatterns={run.weakPatterns ?? []}
          />

          {run.liveShare < 100 ? (
            <p className="font-mono text-[9px] leading-relaxed text-muted-foreground">
              {run.liveShare}% das séries vieram de dados ao vivo; o resto correu sobre simulação.
            </p>
          ) : null}

          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted-foreground">Resultados</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setOnlyApproved((value) => !value)}
                className={`rounded-full border px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.08em] transition-colors ${
                  onlyApproved ? "border-primary/40 bg-primary/10 text-primary" : "border-border text-muted-foreground"
                }`}
              >
                só aprovadas
              </button>
            </div>
          </div>

          <div className="divide-y divide-border/50">
            {visible.length ? (
              visible.map((result) => <OptimizerResultRow key={result.n} result={result} />)
            ) : (
              <p className="py-3 text-center font-mono text-[10px] text-muted-foreground">
                Nenhum setup passou a regra nesta corrida.
              </p>
            )}
          </div>
        </div>
      ) : null}
    </section>
  );
}

function Metric({ label, value, tone = "text-foreground", hint }) {
  return (
    <div>
      <p className="font-mono text-[8.5px] uppercase tracking-[0.12em] text-muted-foreground">{label}</p>
      <p className={`tnum mt-0.5 font-mono text-[11px] ${tone}`}>{value}</p>
      {hint ? <p className="mt-0.5 font-mono text-[8px] leading-tight text-muted-foreground">{hint}</p> : null}
    </div>
  );
}