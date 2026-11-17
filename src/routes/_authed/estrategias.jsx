import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import StrategyGroupCard from "@/components/strategies/StrategyGroupCard";
import OptimizerCard from "@/components/strategies/OptimizerCard";
import OptimizerRunner from "@/components/strategies/OptimizerRunner";
import { STRATEGIES, STRATEGY_COUNT, STRATEGY_GROUPS } from "@/lib/strategies";

export const Route = createFileRoute("/_authed/estrategias")({
  head: () => ({ meta: [{ title: "Estratégias · Meridian" }] }),
  component: StrategiesScreen,
});

function StrategiesScreen() {
  const [filter, setFilter] = useState("all");
  const groups = STRATEGY_GROUPS.filter((group) => filter === "all" || group.id === filter);

  return (
    <div className="space-y-5">
      <header>
        <div className="flex items-baseline justify-between gap-3">
          <h1 className="font-display text-[19px] font-medium tracking-tight text-foreground">Estratégias</h1>
          <span className="font-mono text-[10px] text-muted-foreground">{STRATEGY_COUNT} no motor</span>
        </div>
        <p className="mt-0.5 font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
          o otimizador testa todas, em cada par e timeframe
        </p>
      </header>

      <div className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5">
        {[{ id: "all", label: "Todas" }, ...STRATEGY_GROUPS].map((group) => {
          const active = filter === group.id;
          return (
            <button
              key={group.id}
              type="button"
              onClick={() => setFilter(group.id)}
              className={`shrink-0 rounded-full border px-2.5 py-1 font-display text-[10.5px] transition-colors ${
                active
                  ? "border-primary/40 bg-primary/15 text-primary"
                  : "border-border bg-card/40 text-muted-foreground hover:text-foreground"
              }`}
            >
              {group.label}
            </button>
          );
        })}
      </div>

      <OptimizerCard />

      <OptimizerRunner />

      <div className="space-y-3">
        {groups.map((group) => (
          <StrategyGroupCard
            key={group.id}
            group={group}
            strategies={STRATEGIES.filter((strategy) => strategy.group === group.id)}
          />
        ))}
      </div>
    </div>
  );
}