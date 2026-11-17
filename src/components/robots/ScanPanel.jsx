import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ScanLine } from "lucide-react";
import { scanPairsFn, saveRobotFn } from "@/lib/server-fns";
import { fmtPrice } from "@/lib/format";
import { MARKET_TABS } from "@/lib/markets";

export default function ScanPanel({ robot2 }) {
  const [market, setMarket] = useState("forex");
  const [selected, setSelected] = useState([]);
  const queryClient = useQueryClient();

  const scan = useMutation({
    mutationFn: () => scanPairsFn({ data: { market } }),
    onSuccess: () => setSelected([]),
    onError: () => toast.error("O varrimento falhou"),
  });

  const add = useMutation({
    mutationFn: () => {
      const merged = [...new Set([...(robot2?.pairs ?? []), ...selected])];
      return saveRobotFn({ data: { key: "robo2", pairs: merged } });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["portfolio"] });
      toast.success(`${selected.length} par(es) adicionado(s) ao Robô 2`);
      setSelected([]);
    },
    onError: () => toast.error("Não foi possível adicionar"),
  });

  const results = scan.data?.results ?? [];
  const toggle = (symbol) =>
    setSelected((prev) => (prev.includes(symbol) ? prev.filter((item) => item !== symbol) : [...prev, symbol]));

  return (
    <div className="rounded-2xl border border-border bg-card/60 p-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="font-display text-[13.5px] font-medium text-foreground">Vários pares</h2>
          <p className="mt-0.5 font-mono text-[9.5px] text-muted-foreground">testa todas as estratégias em cada par</p>
        </div>
        <button
          onClick={() => scan.mutate()}
          disabled={scan.isPending}
          className="flex items-center gap-1.5 rounded-full border border-primary/35 bg-primary/12 px-3 py-1.5 font-display text-[11px] text-primary disabled:opacity-40"
        >
          <ScanLine className="h-3 w-3" strokeWidth={2.2} />
          {scan.isPending ? "A varrer…" : "Varrer"}
        </button>
      </div>

      <div className="no-scrollbar -mx-1 mt-3 flex gap-1.5 overflow-x-auto px-1">
        {MARKET_TABS.filter((tab) => tab.key !== "all").map((tab) => (
          <button
            key={tab.key}
            onClick={() => {
              setMarket(tab.key);
              scan.reset();
            }}
            className={`shrink-0 rounded-full border px-3 py-1 font-display text-[11px] transition-colors ${
              market === tab.key ? "border-primary/40 bg-primary/12 text-primary" : "border-border text-muted-foreground"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {results.length ? (
        <>
          <ul className="mt-3 divide-y divide-border/60">
            {results.map((signal) => (
              <li key={signal.symbol}>
                <label className="flex cursor-pointer items-center gap-3 py-2.5">
                  <input
                    type="checkbox"
                    checked={selected.includes(signal.symbol)}
                    onChange={() => toggle(signal.symbol)}
                    className="h-4 w-4 accent-[hsl(var(--primary))]"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-display text-[12px] text-foreground">{signal.name}</p>
                    <p className="font-mono text-[9px] uppercase tracking-[0.1em] text-muted-foreground">
                      {signal.strategy} · 12C {signal.twelve}/12 · SN {signal.sniper}/20
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="tnum font-mono text-[10.5px] text-foreground">{fmtPrice(signal.price, signal.digits)}</p>
                    <p className={`font-mono text-[9px] ${signal.direction === "long" ? "text-up" : signal.direction === "short" ? "text-down" : "text-muted-foreground"}`}>
                      {signal.direction === "long" ? "compra" : signal.direction === "short" ? "venda" : "neutro"}
                    </p>
                  </div>
                </label>
              </li>
            ))}
          </ul>

          <button
            onClick={() => add.mutate()}
            disabled={!selected.length || add.isPending}
            className="mt-3 w-full rounded-xl bg-primary py-2.5 font-display text-[12px] font-semibold text-primary-foreground disabled:opacity-40"
          >
            {add.isPending ? "A adicionar…" : `Adicionar ao Robô 2${selected.length ? ` (${selected.length})` : ""}`}
          </button>
        </>
      ) : (
        <p className="mt-3 font-mono text-[10px] text-muted-foreground">
          {scan.isPending ? "A testar as estratégias de cada par…" : "Escolhe o mercado e carrega em Varrer."}
        </p>
      )}
    </div>
  );
}