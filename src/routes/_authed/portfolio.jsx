import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { RotateCcw } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import PositionRow from "@/components/portfolio/PositionRow";
import RedAnalysisDialog from "@/components/portfolio/RedAnalysisDialog";
import RobotSummaryCard from "@/components/portfolio/RobotSummaryCard";
import PerformanceSummary from "@/components/portfolio/PerformanceSummary";
import { getPortfolio, closePositionFn, resetAccountFn } from "@/lib/server-fns";
import { getPerformanceSummary } from "@/lib/performance-fns";
import { fmtMoney, fmtSigned } from "@/lib/format";

export const Route = createFileRoute("/_authed/portfolio")({
  head: () => ({ meta: [{ title: "Portfólio · Meridian" }] }),
  component: PortfolioScreen,
});

const FILTERS = [
  { key: "all", label: "Todos" },
  { key: "robo1", label: "Robô 1" },
  { key: "robo2", label: "Robô 2" },
  { key: "manual", label: "Manual" },
];

function PortfolioScreen() {
  const [filter, setFilter] = useState("all");
  const [resetOpen, setResetOpen] = useState(false);
  const [analyzing, setAnalyzing] = useState(null);
  const queryClient = useQueryClient();

  const query = useQuery({ queryKey: ["portfolio"], queryFn: () => getPortfolio() });
  const performance = useQuery({ queryKey: ["performance"], queryFn: () => getPerformanceSummary() });
  const data = query.data;
  const stats = data?.stats;

  const closeMutation = useMutation({
    mutationFn: (position) => closePositionFn({ data: { id: position.id } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["portfolio"] });
      queryClient.invalidateQueries({ queryKey: ["performance"] });
      toast.success("Posição fechada");
    },
    onError: () => toast.error("Não foi possível fechar"),
  });

  const resetMutation = useMutation({
    mutationFn: () => resetAccountFn(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["portfolio"] });
      queryClient.invalidateQueries({ queryKey: ["performance"] });
      setResetOpen(false);
      toast.success("Conta simulada reiniciada");
    },
    onError: () => toast.error("Não foi possível reiniciar"),
  });

  const matches = (position) => filter === "all" || position.robot === filter;
  const open = (data?.open ?? []).filter(matches);
  const closed = (data?.closed ?? []).filter(matches);
  const robot1 = data?.robots?.find((robot) => robot.key === "robo1");
  const robot2 = data?.robots?.find((robot) => robot.key === "robo2");

  return (
    <div className="space-y-5">
      <header className="flex items-center justify-between">
        <h1 className="font-display text-[19px] font-medium tracking-tight text-foreground">Portfólio</h1>
        <Dialog open={resetOpen} onOpenChange={setResetOpen}>
          <DialogTrigger asChild>
            <button className="flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
              <RotateCcw className="h-3 w-3" strokeWidth={2} />
              Recomeçar
            </button>
          </DialogTrigger>
          <DialogContent className="max-w-[400px] border-border bg-card">
            <DialogHeader>
              <DialogTitle className="font-display text-[15px]">Recomeçar a conta simulada</DialogTitle>
            </DialogHeader>
            <p className="text-[12.5px] leading-relaxed text-muted-foreground">
              Todas as posições abertas e o histórico são apagados e o saldo volta a {fmtMoney(stats?.starting ?? 10000)}.
            </p>
            <div className="mt-4 flex gap-2">
              <button onClick={() => setResetOpen(false)} className="flex-1 rounded-xl border border-border py-2.5 font-display text-[12px] text-muted-foreground">
                Cancelar
              </button>
              <button
                onClick={() => resetMutation.mutate()}
                disabled={resetMutation.isPending}
                className="flex-1 rounded-xl bg-destructive py-2.5 font-display text-[12px] font-semibold text-destructive-foreground disabled:opacity-50"
              >
                {resetMutation.isPending ? "A reiniciar…" : "Recomeçar"}
              </button>
            </div>
          </DialogContent>
        </Dialog>
      </header>

      <section className="rounded-3xl border border-border bg-card/60 p-4">
        <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">Capital</p>
        <p className="tnum mt-1 font-display text-[30px] font-semibold leading-none tracking-tight text-foreground">
          {stats ? fmtMoney(stats.equity) : "—"}
        </p>
        <p className={`tnum mt-1.5 font-mono text-[11.5px] ${(stats?.profit ?? 0) >= 0 ? "text-up" : "text-down"}`}>
          {fmtSigned(stats?.profit ?? 0)} · {stats?.profitPct?.toFixed(2) ?? "0.00"}%
        </p>

        <div className="mt-4 grid grid-cols-4 gap-2 border-t border-border/70 pt-3">
          <Metric label="Saldo" value={stats ? fmtMoney(stats.starting) : "—"} />
          <Metric label="Acerto" value={stats?.trades ? `${stats.winRate}%` : "—"} />
          <Metric label="Trades" value={String(stats?.trades ?? 0)} />
          <Metric label="Drawdown" value={stats ? `${stats.maxDrawdown}%` : "—"} />
        </div>
      </section>

      <PerformanceSummary summary={performance.data} />

      <section className="grid grid-cols-2 gap-2">
        <RobotSummaryCard robot={robot1} stats={stats?.robot1} />
        <RobotSummaryCard robot={robot2} stats={stats?.robot2} />
      </section>

      <div className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4">
        {FILTERS.map((item) => (
          <button
            key={item.key}
            onClick={() => setFilter(item.key)}
            className={`shrink-0 rounded-full border px-3.5 py-1.5 font-display text-[12px] transition-colors ${
              filter === item.key ? "border-primary/40 bg-primary/15 text-primary" : "border-border text-muted-foreground"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <section>
        <div className="flex items-baseline justify-between">
          <h2 className="font-display text-[14px] font-medium text-foreground">Posições abertas</h2>
          <span className="font-mono text-[10px] text-muted-foreground">{open.length}</span>
        </div>
        <div className="mt-1 divide-y divide-border/60 rounded-2xl border border-border bg-card/40 px-3">
          {open.length ? (
            open.map((position) => (
              <PositionRow
                key={position.id}
                position={position}
                onClose={(item) => closeMutation.mutate(item)}
                closing={closeMutation.isPending}
              />
            ))
          ) : (
            <p className="py-5 text-center font-mono text-[10.5px] text-muted-foreground">
              Sem posições abertas neste filtro.
            </p>
          )}
        </div>
      </section>

      <section>
        <div className="flex items-baseline justify-between">
          <h2 className="font-display text-[14px] font-medium text-foreground">Histórico</h2>
          <span className="font-mono text-[10px] text-muted-foreground">{closed.length}</span>
        </div>
        <div className="mt-1 divide-y divide-border/60 rounded-2xl border border-border bg-card/40 px-3">
          {closed.length ? (
            closed.map((position) => (
              <PositionRow key={position.id} position={position} onAnalyze={setAnalyzing} />
            ))
          ) : (
            <p className="py-5 text-center font-mono text-[10.5px] text-muted-foreground">Ainda sem trades fechados.</p>
          )}
        </div>
      </section>

      {analyzing ? (
        <RedAnalysisDialog key={analyzing.id} position={analyzing} onClose={() => setAnalyzing(null)} />
      ) : null}
    </div>
  );
}

function Metric({ label, value }) {
  return (
    <div>
      <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted-foreground">{label}</p>
      <p className="tnum mt-0.5 font-mono text-[10.5px] text-foreground">{value}</p>
    </div>
  );
}