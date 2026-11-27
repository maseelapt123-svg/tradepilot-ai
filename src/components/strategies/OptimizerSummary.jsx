import { fmtPct } from "@/lib/format";

const MARKET_LABEL = { forex: "Forex", metais: "Metais", indices: "Índices", cripto: "Cripto", acoes: "Ações" };

function Line({ label, row }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted-foreground">{label}</span>
      <span className="tnum font-mono text-[10.5px] text-foreground">
        {row.winRate}% acerto · <span className={row.netPct >= 0 ? "text-up" : "text-down"}>{fmtPct(row.netPct, 0)}</span>
        <span className="text-muted-foreground"> · {Number(row.trades ?? 0).toLocaleString("pt-PT")} trades</span>
      </span>
    </div>
  );
}

// Resultado conjunto dos setups aprovados: tudo, só a validação e por mercado.
export default function OptimizerSummary({ summary }) {
  return (
    <div className="space-y-1.5 rounded-xl border border-border bg-secondary/40 p-2.5">
      <Line label="Aprovados" row={summary} />
      <Line label="Validação" row={summary.oos} />
      <div className="space-y-1.5 border-t border-border/60 pt-1.5">
        {(summary.markets ?? []).map((row) => (
          <Line key={row.market} label={MARKET_LABEL[row.market] ?? row.market} row={row} />
        ))}
      </div>
      <p className="pt-0.5 text-[10px] leading-relaxed text-muted-foreground">
        Soma de todos os pares e timeframes aprovados no histórico, a 1% de risco por entrada e já com o spread. A
        validação é o último terço dos dados, que não entra na escolha. A conta só apanha uma parte destas entradas.
      </p>
    </div>
  );
}