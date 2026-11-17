import { Link } from "@tanstack/react-router";
import { ArrowUpRight, Sparkles } from "lucide-react";

export default function DailyBriefCard({ briefing, loading }) {
  const highlights = briefing?.highlights ?? [];

  return (
    <Link to="/sinais" className="group relative block overflow-hidden rounded-2xl border border-border bg-card p-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <Sparkles className="h-3.5 w-3.5 text-primary" strokeWidth={2} />
          <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Resumo IA · hoje</span>
        </div>
        <ArrowUpRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
      </div>

      {loading ? (
        <div className="mt-3 space-y-1.5">
          <div className="h-2.5 w-full animate-pulse rounded bg-secondary" />
          <div className="h-2.5 w-11/12 animate-pulse rounded bg-secondary" />
          <div className="h-2.5 w-8/12 animate-pulse rounded bg-secondary" />
          <p className="pt-1 font-mono text-[9.5px] text-muted-foreground">O analista está a escrever o resumo do dia…</p>
        </div>
      ) : (
        <>
          <p className="mt-2.5 font-display text-[13.5px] leading-relaxed text-foreground/85">
            {briefing?.summary ??
              "Abre a lista de sinais para ver as confirmações do dia por mercado, ou gera o resumo quando quiseres o comentário do analista."}
          </p>
          {highlights.length ? (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {highlights.map((tag) => {
                const down = tag.includes("↓");
                return (
                  <span
                    key={tag}
                    className={`rounded-full border px-2 py-0.5 font-mono text-[10px] ${
                      down ? "border-down/25 bg-down/10 text-down" : "border-up/25 bg-up/10 text-up"
                    }`}
                  >
                    {tag}
                  </span>
                );
              })}
            </div>
          ) : null}
        </>
      )}
    </Link>
  );
}