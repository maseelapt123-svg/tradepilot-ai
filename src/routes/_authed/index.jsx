import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { Calculator, RefreshCw, ScanLine, Search } from "lucide-react";
import AssetRow from "@/components/markets/AssetRow";
import AccountStrip from "@/components/markets/AccountStrip";
import DailyBriefCard from "@/components/markets/DailyBriefCard";
import { getDailyBriefing, getPortfolio, getQuotes } from "@/lib/server-fns";
import { MARKET_TABS } from "@/lib/markets";
import { useAuth } from "@/lib/AuthContext";

export const Route = createFileRoute("/_authed/")({
  head: () => ({ meta: [{ title: "Mercados · Meridian" }] }),
  component: MarketsScreen,
});

function MarketsScreen() {
  const { user } = useAuth();
  const [tab, setTab] = useState("all");

  const quotesQuery = useQuery({ queryKey: ["quotes"], queryFn: () => getQuotes(), refetchInterval: 15_000 });
  const portfolioQuery = useQuery({ queryKey: ["portfolio"], queryFn: () => getPortfolio() });
  const briefingQuery = useQuery({
    queryKey: ["briefing"],
    queryFn: () => getDailyBriefing(),
    staleTime: 3_600_000,
    retry: false,
  });

  const quotes = quotesQuery.data?.quotes ?? [];
  const rows = tab === "all" ? quotes : quotes.filter((quote) => quote.market === tab);
  const stats = portfolioQuery.data?.stats;
  const initials = (user?.full_name || user?.email || "ME")
    .split(" ")
    .map((part) => part[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="font-display text-[15px] font-semibold tracking-[0.22em] text-foreground">MERIDIAN</span>
          <span className={`h-1.5 w-1.5 rounded-full ${quotesQuery.data?.live ? "bg-up live-dot" : "bg-muted-foreground"}`} />
        </div>
        <Link
          to="/portfolio"
          className="grid h-9 w-9 place-items-center rounded-full border border-border bg-card font-mono text-[11px] text-foreground/80"
        >
          {initials}
        </Link>
      </header>

      <section className="space-y-4 rounded-3xl border border-border bg-card/60 p-4">
        <AccountStrip
          equity={stats?.equity ?? 0}
          dayPnl={stats?.profit ?? 0}
          dayPct={stats?.profitPct ?? 0}
          loading={portfolioQuery.isLoading}
        />
        <div className="h-px bg-border/70" />
        <div className="grid grid-cols-3 gap-2">
          <Stat label="Posições" value={stats ? String(stats.openCount) : "—"} />
          <Stat label="Acerto" value={stats?.trades ? `${stats.winRate}%` : "—"} />
          <Stat label="Trades" value={stats ? String(stats.trades) : "—"} />
        </div>
      </section>

      <DailyBriefCard briefing={briefingQuery.data} loading={briefingQuery.isLoading} />

      <section className="grid grid-cols-2 gap-2">
        <Link
          to="/padroes"
          className="rounded-2xl border border-border bg-card/50 px-3.5 py-3 transition-colors hover:border-primary/30 hover:bg-card"
        >
          <ScanLine className="h-4 w-4 text-primary" strokeWidth={1.9} />
          <p className="mt-2 font-display text-[12.5px] font-medium text-foreground">Scanner de padrões</p>
          <p className="font-mono text-[9px] uppercase tracking-[0.1em] text-muted-foreground">velas · 5m a 1D</p>
        </Link>
        <Link
          to="/calculadora"
          className="rounded-2xl border border-border bg-card/50 px-3.5 py-3 transition-colors hover:border-primary/30 hover:bg-card"
        >
          <Calculator className="h-4 w-4 text-primary" strokeWidth={1.9} />
          <p className="mt-2 font-display text-[12.5px] font-medium text-foreground">Calculadora</p>
          <p className="font-mono text-[9px] uppercase tracking-[0.1em] text-muted-foreground">tamanho · risco</p>
        </Link>
      </section>

      <section>
        <div className="flex items-center justify-between">
          <h1 className="font-display text-[17px] font-medium tracking-tight text-foreground">Mercados</h1>
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-muted-foreground">
              {quotesQuery.data?.updated_at
                ? `ao vivo · ${new Date(quotesQuery.data.updated_at).toLocaleTimeString("pt-PT", { timeZone: "Europe/Lisbon", hour12: false })}`
                : "a ligar"}
            </span>
            {quotesQuery.data?.partial ? (
              <span className="rounded-full border border-border px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.1em] text-muted-foreground">
                parcial
              </span>
            ) : null}
            <button
              onClick={() => quotesQuery.refetch()}
              className="grid h-8 w-8 place-items-center rounded-full border border-border text-muted-foreground transition-colors hover:text-foreground"
              aria-label="Atualizar cotações"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${quotesQuery.isFetching ? "animate-spin" : ""}`} strokeWidth={1.8} />
            </button>
          </div>
        </div>

        <div className="no-scrollbar -mx-4 mt-3 flex gap-1.5 overflow-x-auto px-4">
          {MARKET_TABS.map((item) => (
            <button
              key={item.key}
              onClick={() => setTab(item.key)}
              className={`shrink-0 rounded-full border px-3.5 py-1.5 font-display text-[12px] transition-all ${
                tab === item.key
                  ? "border-primary/40 bg-primary/15 text-primary"
                  : "border-border text-muted-foreground hover:text-foreground"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="mt-2 divide-y divide-border/60">
          {quotesQuery.isLoading
            ? Array.from({ length: 6 }).map((_, index) => (
                <div key={index} className="flex items-center gap-3 px-3 py-3.5">
                  <div className="h-10 w-10 animate-pulse rounded-xl bg-secondary" />
                  <div className="flex-1 space-y-1.5">
                    <div className="h-2.5 w-24 animate-pulse rounded bg-secondary" />
                    <div className="h-2 w-16 animate-pulse rounded bg-secondary/70" />
                  </div>
                  <div className="h-3 w-16 animate-pulse rounded bg-secondary" />
                </div>
              ))
            : rows.map((quote) => <AssetRow key={quote.symbol} asset={quote} spark={quote.spark} />)}
          {quotesQuery.isError ? (
            <p className="px-3 py-6 text-center font-mono text-[11px] text-muted-foreground">
              Sem cotações neste momento. Tenta atualizar.
            </p>
          ) : null}
        </div>
      </section>
    </div>
  );
}

function Stat({ label, value }) {
  return (
    <div>
      <p className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">{label}</p>
      <p className="tnum mt-0.5 font-display text-[13px] text-foreground">{value}</p>
    </div>
  );
}