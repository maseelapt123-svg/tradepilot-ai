import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import Sparkline from "@/components/markets/Sparkline";
import { fmtPct, fmtPrice } from "@/lib/format";
import { logoFor, sampleSeries } from "@/lib/markets";

export default function AssetRow({ asset, spark = null }) {
  const up = (asset.change ?? 0) >= 0;
  const series = spark || sampleSeries(asset.symbol);

  const previousPrice = useRef(asset.price);
  const [flash, setFlash] = useState(null);

  useEffect(() => {
    const before = previousPrice.current;
    previousPrice.current = asset.price;
    if (!before || before === asset.price) return undefined;
    setFlash(asset.price > before ? "up" : "down");
    const timer = setTimeout(() => setFlash(null), 700);
    return () => clearTimeout(timer);
  }, [asset.price]);

  const priceTone = flash === "up" ? "text-up" : flash === "down" ? "text-down" : "text-foreground";

  return (
    <Link
      to="/ativo/$symbol"
      params={{ symbol: asset.symbol }}
      className="group flex items-center gap-3 rounded-2xl border border-transparent px-3 py-3 transition-colors hover:border-border hover:bg-card/70 active:bg-card"
    >
      <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-border/70 bg-secondary/60">
        <span className="font-mono text-[11px] font-medium tracking-tight text-foreground/80">{logoFor(asset.symbol)}</span>
      </div>

      <div className="min-w-0 flex-1">
        <p className="truncate font-display text-[15px] font-medium leading-tight text-foreground">{asset.name}</p>
        <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">{asset.symbol}</p>
      </div>

      <Sparkline data={series} positive={up} className="hidden h-[26px] w-[66px] shrink-0 sm:block" />

      <div className="shrink-0 text-right">
        <p className={`tnum font-mono text-[13px] font-medium transition-colors duration-200 ${priceTone}`}>
          {fmtPrice(asset.price, asset.digits ?? 2)}
        </p>
        <p className={`tnum mt-0.5 font-mono text-[11px] ${up ? "text-up" : "text-down"}`}>{fmtPct(asset.change)}</p>
      </div>
    </Link>
  );
}