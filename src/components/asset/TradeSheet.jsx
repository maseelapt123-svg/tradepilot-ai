import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { openPositionFn } from "@/lib/server-fns";
import { fmtPrice } from "@/lib/format";

export default function TradeSheet({ signal, robotOptions }) {
  const [open, setOpen] = useState(false);
  const [side, setSide] = useState(signal.direction === "short" ? "short" : "long");
  const [risk, setRisk] = useState(1);
  const [robot, setRobot] = useState("manual");
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: () =>
      openPositionFn({
        data: {
          symbol: signal.symbol,
          side,
          risk_percent: risk,
          stop_loss: side === "long" ? signal.stop_loss ?? undefined : signal.stop_loss ?? undefined,
          take_profit: signal.take_profit ?? undefined,
          robot,
          strategy: signal.strategy,
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["portfolio"] });
      toast.success("Posição aberta na conta simulada");
      setOpen(false);
    },
    onError: () => toast.error("Não foi possível abrir a posição"),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button className="w-full rounded-2xl bg-primary py-3 font-display text-[13px] font-semibold text-primary-foreground transition-opacity hover:opacity-90">
          Abrir posição
        </button>
      </DialogTrigger>
      <DialogContent className="max-w-[420px] border-border bg-card">
        <DialogHeader>
          <DialogTitle className="font-display text-[15px]">Abrir posição · {signal.symbol}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            {["long", "short"].map((option) => (
              <button
                key={option}
                onClick={() => setSide(option)}
                className={`rounded-xl border py-2 font-display text-[12.5px] transition-colors ${
                  side === option
                    ? option === "long"
                      ? "border-up/50 bg-up/12 text-up"
                      : "border-down/50 bg-down/12 text-down"
                    : "border-border text-muted-foreground"
                }`}
              >
                {option === "long" ? "Compra" : "Venda"}
              </button>
            ))}
          </div>

          <div>
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">Risco por trade</span>
              <span className="tnum font-mono text-[11.5px] text-foreground">{risk.toFixed(1)}%</span>
            </div>
            <input
              type="range"
              min="0.2"
              max="3"
              step="0.1"
              value={risk}
              onChange={(e) => setRisk(Number(e.target.value))}
              className="mt-2 w-full accent-[hsl(var(--primary))]"
            />
          </div>

          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">Atribuir a</p>
            <div className="mt-1.5 flex gap-1.5">
              {robotOptions.map((option) => (
                <button
                  key={option.value}
                  onClick={() => setRobot(option.value)}
                  className={`flex-1 rounded-full border px-2 py-1.5 font-display text-[11px] transition-colors ${
                    robot === option.value ? "border-primary/40 bg-primary/12 text-primary" : "border-border text-muted-foreground"
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-border bg-secondary/30 px-3 py-2.5 font-mono text-[10.5px] text-muted-foreground">
            <div className="flex justify-between">
              <span>Entrada a mercado</span>
              <span className="tnum text-foreground">{fmtPrice(signal.price, signal.digits)}</span>
            </div>
            <div className="mt-1 flex justify-between">
              <span>Stop sugerido</span>
              <span className="tnum text-down">{signal.stop_loss ? fmtPrice(signal.stop_loss, signal.digits) : "—"}</span>
            </div>
            <div className="mt-1 flex justify-between">
              <span>Alvo sugerido</span>
              <span className="tnum text-up">{signal.take_profit ? fmtPrice(signal.take_profit, signal.digits) : "—"}</span>
            </div>
          </div>

          <button
            onClick={() => mutation.mutate()}
            disabled={mutation.isPending}
            className="w-full rounded-2xl bg-primary py-3 font-display text-[13px] font-semibold text-primary-foreground disabled:opacity-50"
          >
            {mutation.isPending ? "A abrir…" : "Confirmar"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}