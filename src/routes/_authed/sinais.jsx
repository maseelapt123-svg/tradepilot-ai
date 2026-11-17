import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import SignalCard from "@/components/signals/SignalCard";
import { getSignalFeed } from "@/lib/server-fns";
import { MARKET_TABS } from "@/lib/markets";

export const Route = createFileRoute("/_authed/sinais")({
  head: () => ({ meta: [{ title: "Sinais · Meridian" }] }),
  component: SignalsScreen,
});

const STRATEGIES = [
  { key: "all", label: "Todas" },
  { key: "Sniper 20", label: "Sniper 20" },
  { key: "12 Confirmações", label: "12 Confirmações" },
  { key: "Smart Money", label: "Smart Money" },
];

function SignalsScreen() {
  const [market, setMarket] = useState("all");
  const [strategy, setStrategy] = useState("all");

  const query = useQuery({
    queryKey: ["signals", market],
    queryFn: () => getSignalFeed({ data: { market } }),
    refetchInterval: 120_000,
  });

  const signals = (query.data?.signals ?? []).filter(
    (signal) => strategy === "all" || signal.strategy === strategy,
  );

  return (
    <div className="space-y-5">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-[19px] font-medium tracking-tight text-foreground">Sinais</h1>
          <p className="mt-0.5 font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
            smart money · multi-timeframe
          </p>
        </div>
        <button
          onClick={() => query.refetch()}
          className="grid h-9 w-9 place-items-center rounded-full border border-border text-muted-foreground"
          aria-label="Atualizar sinais"
        >
          <RefreshCw className={`h-4 w-4 ${query.isFetching ? "animate-spin" : ""}`} strokeWidth={1.8} />
        </button>
      </header>

      <div className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4">
        {MARKET_TABS.map((tab) => (
          <button
            key={tab.key}
            onClick={() => setMarket(tab.key)}
            className={`shrink-0 rounded-full border px-3.5 py-1.5 font-display text-[12px] transition-colors ${
              market === tab.key ? "border-primary/40 bg-primary/15 text-primary" : "border-border text-muted-foreground"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4">
        {STRATEGIES.map((item) => (
          <button
            key={item.key}
            onClick={() => setStrategy(item.key)}
            className={`shrink-0 rounded-full px-3 py-1 font-mono text-[10px] uppercase tracking-[0.1em] transition-colors ${
              strategy === item.key ? "bg-foreground/90 text-background" : "bg-secondary/60 text-muted-foreground"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="space-y-2.5">
        {query.isLoading
          ? Array.from({ length: 4 }).map((_, index) => (
              <div key={index} className="h-[150px] animate-pulse rounded-2xl border border-border bg-card/40" />
            ))
          : signals.map((signal) => <SignalCard key={signal.symbol} signal={signal} />)}

        {!query.isLoading && !signals.length ? (
          <p className="rounded-2xl border border-border bg-card/50 p-4 text-center font-mono text-[11px] text-muted-foreground">
            Sem sinais nesta combinação. Experimenta outro mercado ou estratégia.
          </p>
        ) : null}
      </div>
    </div>
  );
}