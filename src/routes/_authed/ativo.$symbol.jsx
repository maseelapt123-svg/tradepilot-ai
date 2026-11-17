import { useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, RefreshCw } from "lucide-react";
import CandleChart from "@/components/chart/CandleChart";
import SignalPanel from "@/components/asset/SignalPanel";
import InsightCard from "@/components/asset/InsightCard";
import TradeSheet from "@/components/asset/TradeSheet";
import { DirectionBadge } from "@/components/signals/SignalBits";
import { getAssetBundle } from "@/lib/server-fns";
import { fmtPct, fmtPrice } from "@/lib/format";
import { TF_SHORT } from "@/lib/timeframes";

export const Route = createFileRoute("/_authed/ativo/$symbol")({
  head: () => ({ meta: [{ title: "Ativo · Meridian" }] }),
  component: AssetScreen,
});

const TIMEFRAMES = ["5m", "15m", "30m", "1h", "4h", "1d", "1w"];

function AssetScreen() {
  const { symbol } = Route.useParams();
  const [timeframe, setTimeframe] = useState("1h");

  const query = useQuery({
    queryKey: ["asset", symbol, timeframe],
    queryFn: () => getAssetBundle({ data: { symbol, timeframe } }),
    refetchInterval: 60_000,
  });

  const data = query.data;
  const signal = data?.signal;
  const previous = data?.candles?.length ? data.candles[data.candles.length - 2]?.c : null;
  const change = signal && previous ? ((signal.price - previous) / previous) * 100 : 0;

  return (
    <div className="space-y-5">
      <header className="flex items-center justify-between">
        <Link to="/" className="grid h-9 w-9 place-items-center rounded-full border border-border text-muted-foreground">
          <ArrowLeft className="h-4 w-4" strokeWidth={1.8} />
        </Link>
        <div className="text-center">
          <p className="font-display text-[13px] font-medium text-foreground">{data?.asset?.name ?? symbol}</p>
          <p className="font-mono text-[9.5px] uppercase tracking-[0.18em] text-muted-foreground">{symbol}</p>
        </div>
        <button
          onClick={() => query.refetch()}
          className="grid h-9 w-9 place-items-center rounded-full border border-border text-muted-foreground"
          aria-label="Atualizar"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${query.isFetching ? "animate-spin" : ""}`} strokeWidth={1.8} />
        </button>
      </header>

      {query.isLoading ? (
        <div className="space-y-3">
          <div className="h-8 w-40 animate-pulse rounded bg-secondary" />
          <div className="h-[208px] animate-pulse rounded-2xl bg-secondary/60" />
          <div className="h-24 animate-pulse rounded-2xl bg-secondary/40" />
        </div>
      ) : query.isError || !signal ? (
        <p className="rounded-2xl border border-border bg-card p-4 text-center font-mono text-[11px] text-muted-foreground">
          Não foi possível carregar este ativo.
        </p>
      ) : (
        <>
          <section className="space-y-2">
            <div className="flex items-end justify-between">
              <p className="tnum font-display text-[28px] font-semibold leading-none tracking-tight text-foreground">
                {fmtPrice(signal.price, signal.digits)}
              </p>
              <p className={`tnum font-mono text-[12px] ${change >= 0 ? "text-up" : "text-down"}`}>{fmtPct(change)}</p>
            </div>
            <div className="flex items-center gap-2">
              <DirectionBadge direction={signal.direction} />
              <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">{signal.strategy}</span>
              {!data.live ? (
                <span className="rounded-full border border-border px-1.5 py-0.5 font-mono text-[9px] text-muted-foreground">simulado</span>
              ) : null}
            </div>
          </section>

          <div className="no-scrollbar -mx-4 flex gap-1 overflow-x-auto px-4">
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf}
                onClick={() => setTimeframe(tf)}
                className={`shrink-0 rounded-lg border px-3 py-1.5 font-mono text-[10.5px] transition-colors ${
                  timeframe === tf ? "border-primary/40 bg-primary/12 text-primary" : "border-border text-muted-foreground"
                }`}
              >
                {TF_SHORT[tf]}
              </button>
            ))}
          </div>

          <CandleChart
            candles={data.candles}
            levels={signal.levels}
            vwap={signal.vwap}
            digits={signal.digits}
          />

          <div className="flex items-center justify-between gap-2 rounded-2xl border border-border bg-card/40 px-3.5 py-2.5">
            <div className="flex gap-3 font-mono text-[10px] text-muted-foreground">
              <span className="text-up">S {signal.levels.supports.map((l) => fmtPrice(l.price, signal.digits)).join(" · ") || "—"}</span>
              <span className="text-down">R {signal.levels.resistances.map((l) => fmtPrice(l.price, signal.digits)).join(" · ") || "—"}</span>
            </div>
            <span className="font-mono text-[10px] text-muted-foreground">VWAP {fmtPrice(signal.vwap, signal.digits)}</span>
          </div>

          <SignalPanel signal={signal} timeframe={timeframe} />

          <InsightCard symbol={symbol} />

          <TradeSheet
            signal={signal}
            robotOptions={[
              { value: "manual", label: "Manual" },
              { value: "robo1", label: "Robô 1" },
              { value: "robo2", label: "Robô 2" },
            ]}
          />
        </>
      )}
    </div>
  );
}