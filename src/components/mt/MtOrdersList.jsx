import { ArrowDownRight, ArrowUpRight, RotateCcw, X } from "lucide-react";
import { fmtPrice } from "@/lib/format";

const STATUS = {
  pending: { label: "na fila", tone: "border-[hsl(var(--chart-4)/0.35)] bg-[hsl(var(--chart-4)/0.12)] text-[hsl(var(--chart-4))]" },
  sent: { label: "enviada", tone: "border-[hsl(var(--chart-3)/0.35)] bg-[hsl(var(--chart-3)/0.12)] text-[hsl(var(--chart-3))]" },
  filled: { label: "aberta", tone: "border-up/30 bg-up/10 text-up" },
  closed: { label: "fechada", tone: "border-border bg-secondary/60 text-muted-foreground" },
  rejected: { label: "recusada", tone: "border-down/30 bg-down/10 text-down" },
  expired: { label: "expirada", tone: "border-border text-muted-foreground/70" },
  cancelled: { label: "cancelada", tone: "border-border text-muted-foreground/70" },
};

export default function MtOrdersList({ orders, onCancel, onRetry, busy }) {
  const visible = orders.slice(0, 20);

  return (
    <section className="rounded-2xl border border-border bg-card/50 p-3.5">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-[12.5px] font-medium tracking-tight text-foreground">Ordens no MT5</h2>
        <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted-foreground">{orders.length}</span>
      </div>

      {visible.length ? (
        <div className="mt-2 divide-y divide-border/50">
          {visible.map((order) => {
            const status = STATUS[order.status] ?? STATUS.pending;
            const long = order.side === "long";
            const Arrow = long ? ArrowUpRight : ArrowDownRight;
            return (
              <div key={order.id} className="py-2">
                <div className="flex items-center gap-2.5">
                  <Arrow className={`h-[13px] w-[13px] shrink-0 ${long ? "text-up" : "text-down"}`} strokeWidth={2} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-display text-[11.5px] font-medium leading-tight text-foreground">
                      {order.symbol} · {long ? "compra" : "venda"}
                    </p>
                    <p className="truncate font-mono text-[9px] uppercase tracking-[0.1em] text-muted-foreground">
                      {order.strategy ?? "—"} · {order.volume ? `${fmtPrice(order.volume, 2)} lots` : "volume no MT"}
                      {order.ticket ? ` · #${order.ticket}` : ""}
                    </p>
                  </div>
                  <span className={`shrink-0 rounded-full border px-1.5 py-0.5 font-mono text-[8.5px] uppercase tracking-[0.08em] ${status.tone}`}>
                    {status.label}
                  </span>
                </div>

                {order.message ? (
                  <p className="mt-1 pl-[23px] font-mono text-[9px] leading-relaxed text-muted-foreground">{order.message}</p>
                ) : null}

                {["pending", "sent"].includes(order.status) || ["rejected", "expired", "cancelled"].includes(order.status) ? (
                  <div className="mt-1 pl-[23px]">
                    {["pending", "sent"].includes(order.status) ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onCancel(order.id)}
                        className="inline-flex items-center gap-1 font-mono text-[9px] uppercase tracking-[0.08em] text-muted-foreground hover:text-foreground"
                      >
                        <X className="h-3 w-3" strokeWidth={2} /> cancelar
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onRetry(order.id)}
                        className="inline-flex items-center gap-1 font-mono text-[9px] uppercase tracking-[0.08em] text-primary hover:underline"
                      >
                        <RotateCcw className="h-3 w-3" strokeWidth={2} /> reenviar
                      </button>
                    )}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : (
        <p className="py-4 text-center font-mono text-[10px] leading-relaxed text-muted-foreground">
          Sem ordens ainda. Quando um robô abrir uma entrada, aparece aqui.
        </p>
      )}
    </section>
  );
}