import { MARKETS } from "@/lib/markets";
import { OPTIMIZER, STRATEGY_COUNT, inOptimizer } from "@/lib/strategies";
import { ShieldCheck, Sparkles, Filter } from "lucide-react";

export default function OptimizerCard() {
  return (
    <section className="rounded-2xl border border-border bg-card/50 p-3.5">
      <div className="flex items-center gap-2">
        <Sparkles className="h-[14px] w-[14px] text-primary" strokeWidth={1.9} />
        <h2 className="font-display text-[12.5px] font-medium tracking-tight text-foreground">Como o otimizador testa</h2>
      </div>

      <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
        Testa as {STRATEGY_COUNT} estratégias nos {MARKETS.filter((asset) => inOptimizer(asset.market, "1d")).length} pares e {OPTIMIZER.timeframes.length} timeframes (
        <span className="font-mono text-foreground">{OPTIMIZER.timeframes.map((tf) => tf.toUpperCase()).join(" · ")}</span>
        ), com stop de{" "}
        <span className="font-mono text-foreground">{OPTIMIZER.stopAtr.join("× / ")}× o ATR</span> e R:R de{" "}
        <span className="font-mono text-foreground">{OPTIMIZER.rr.join(" / ")}</span>.
      </p>

      <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
        A configuração escolhida é depois validada no último terço de cada série, que não entra na escolha: um setup
        que só ganha no passado não é aprovado. Em seguida relê cada entrada e mede o acerto por padrão de vela e por
        condição de mercado — só os padrões que ganham em mais do que um timeframe passam a ser preferidos pelos
        robôs, e o que dá perdas fica de fora.
      </p>

      <div className="mt-3 flex items-center gap-2 border-t border-border/60 pt-2.5">
        <Filter className="h-[13px] w-[13px] text-muted-foreground" strokeWidth={1.8} />
        <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted-foreground">Filtros que pode juntar</span>
      </div>

      <ul className="mt-2 space-y-2">
        {OPTIMIZER.filters.map((filter) => (
          <li key={filter.name}>
            <p className="font-display text-[11.5px] font-medium text-foreground">{filter.name}</p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">{filter.rule}</p>
          </li>
        ))}
      </ul>

      <div className="mt-3 flex gap-2 rounded-xl border border-primary/25 bg-primary/[0.07] p-2.5">
        <ShieldCheck className="mt-0.5 h-[14px] w-[14px] shrink-0 text-primary" strokeWidth={1.9} />
        <p className="text-[11px] leading-relaxed text-foreground/90">{OPTIMIZER.rule}</p>
      </div>
    </section>
  );
}