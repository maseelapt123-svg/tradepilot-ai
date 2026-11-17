import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { getAssetInsight } from "@/lib/server-fns";

export default function InsightCard({ symbol }) {
  const [insight, setInsight] = useState(null);

  const mutation = useMutation({
    mutationFn: () => getAssetInsight({ data: { symbol } }),
    onSuccess: setInsight,
  });

  return (
    <div className="rounded-2xl border border-border bg-card/60 p-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <Sparkles className="h-3.5 w-3.5 text-primary" strokeWidth={2} />
          <h3 className="font-display text-[13px] font-medium text-foreground">Análise IA</h3>
        </div>
        {insight?.bias ? (
          <span className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted-foreground">viés {insight.bias}</span>
        ) : null}
      </div>

      {insight ? (
        <div className="mt-3 space-y-3">
          <p className="text-[12.5px] leading-relaxed text-foreground/85">{insight.summary}</p>
          {insight.levels?.length ? (
            <ul className="space-y-1">
              {insight.levels.map((level) => (
                <li key={level} className="flex gap-2 font-mono text-[10.5px] text-muted-foreground">
                  <span className="text-primary">›</span>
                  <span>{level}</span>
                </li>
              ))}
            </ul>
          ) : null}
          {insight.risk ? <p className="border-t border-border/70 pt-2 font-mono text-[10px] text-muted-foreground">Risco: {insight.risk}</p> : null}
        </div>
      ) : (
        <div className="mt-3">
          <p className="text-[12px] leading-relaxed text-muted-foreground">
            Comentário do analista sobre estrutura, níveis e cenário alternativo deste ativo.
          </p>
          <button
            onClick={() => mutation.mutate()}
            disabled={mutation.isPending}
            className="mt-3 rounded-full border border-primary/35 bg-primary/10 px-3.5 py-1.5 font-display text-[11.5px] text-primary transition-opacity disabled:opacity-50"
          >
            {mutation.isPending ? "A analisar…" : "Gerar análise"}
          </button>
          {mutation.isError ? <p className="mt-2 font-mono text-[10px] text-down">Não foi possível gerar agora.</p> : null}
        </div>
      )}
    </div>
  );
}