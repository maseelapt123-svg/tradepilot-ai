import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw, ScanLine } from "lucide-react";
import PatternRow from "@/components/tools/PatternRow";
import { scanPatternsFn } from "@/lib/server-fns";
import { MARKET_TABS } from "@/lib/markets";

export const Route = createFileRoute("/_authed/padroes")({
  head: () => ({ meta: [{ title: "Padrões · Meridian" }] }),
  component: PatternsScreen,
});

const TIMEFRAME_TABS = [
  { key: "5m", label: "5M" },
  { key: "15m", label: "15M" },
  { key: "1h", label: "1H" },
  { key: "4h", label: "4H" },
  { key: "1d", label: "1D" },
];

function PatternsScreen() {
  const [market, setMarket] = useState("all");
  const [timeframe, setTimeframe] = useState("1h");

  const query = useQuery({
    queryKey: ["patterns", market, timeframe],
    queryFn: () => scanPatternsFn({ data: { market, timeframe } }),
    refetchInterval: 120_000,
  });

  const rows = query.data?.rows ?? [];
  const scanned = query.data?.scanned ?? 0;

  return (
    <div className="space-y-5">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-[19px] font-medium tracking-tight text-foreground">Padrões</h1>
          <p className="mt-0.5 font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
            engolfo · martelo · doji · inside bar
          </p>
        </div>
        <button
          onClick={() => query.refetch()}
          className="grid h-9 w-9 place-items-center rounded-full border border-border text-muted-foreground"
          aria-label="Voltar a analisar"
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

      <div className="flex items-center justify-between gap-3">
        <div className="flex gap-1.5">
          {TIMEFRAME_TABS.map((tab) => (
            <button
              key={tab.key}
              onClick={() => setTimeframe(tab.key)}
              className={`rounded-lg border px-2.5 py-1 font-mono text-[10px] tracking-[0.08em] transition-colors ${
                timeframe === tab.key
                  ? "border-primary/40 bg-primary/10 text-primary"
                  : "border-border text-muted-foreground"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <span className="font-mono text-[9px] uppercase tracking-[0.1em] text-muted-foreground">
          {query.data ? `${rows.length} de ${scanned}` : "a analisar"}
        </span>
      </div>

      {query.isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, index) => (
            <div key={index} className="h-[76px] animate-pulse rounded-2xl border border-border bg-card/40" />
          ))}
        </div>
      ) : rows.length ? (
        <div className="space-y-2">
          {rows.map((row) => (
            <PatternRow key={row.symbol} row={row} />
          ))}
        </div>
      ) : (
        <div className="rounded-2xl border border-border bg-card/50 px-4 py-8 text-center">
          <ScanLine className="mx-auto h-5 w-5 text-muted-foreground" strokeWidth={1.7} />
          <p className="mt-2 font-display text-[12.5px] text-foreground">Sem padrões nas últimas velas</p>
          <p className="mt-1 font-mono text-[9.5px] uppercase tracking-[0.1em] text-muted-foreground">
            muda o mercado ou o timeframe
          </p>
        </div>
      )}

      <p className="px-1 font-mono text-[9.5px] leading-relaxed text-muted-foreground">
        Os padrões são lidos nas últimas velas fechadas e não são ordens de compra ou venda. Toca num ativo para ver a
        estrutura completa.
      </p>
    </div>
  );
}