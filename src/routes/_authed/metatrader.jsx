import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import MtStatusCard from "@/components/mt/MtStatusCard";
import MtRiskCard from "@/components/mt/MtRiskCard";
import MtOrdersList from "@/components/mt/MtOrdersList";
import MtSetupCard from "@/components/mt/MtSetupCard";
import { cancelMtOrder, getMtState, resetBridgeTokenFn, retryMtOrder, saveMtSettings } from "@/lib/mt-fns";

export const Route = createFileRoute("/_authed/metatrader")({
  head: () => ({ meta: [{ title: "MetaTrader · Meridian" }] }),
  component: MetaTraderScreen,
});

function MetaTraderScreen() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["mt-state"],
    queryFn: () => getMtState(),
    refetchInterval: 15000,
  });
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["mt-state"] });

  const save = useMutation({
    mutationFn: (data) => saveMtSettings({ data }),
    onSuccess: () => {
      invalidate();
      toast.success("Regras guardadas");
    },
    onError: () => toast.error("Não foi possível guardar as regras"),
  });
  const cancel = useMutation({
    mutationFn: (id) => cancelMtOrder({ data: { id } }),
    onSuccess: invalidate,
  });
  const retry = useMutation({
    mutationFn: (id) => retryMtOrder({ data: { id } }),
    onSuccess: invalidate,
  });
  const reset = useMutation({
    mutationFn: () => resetBridgeTokenFn(),
    onSuccess: () => {
      invalidate();
      toast.success("Token novo gerado");
    },
  });

  const state = query.data;
  const account = state?.account;
  const orders = state?.orders ?? [];
  const live = account?.last_seen_at
    ? Date.now() - new Date(account.last_seen_at).getTime() < 180_000
    : false;
  const origin = typeof window !== "undefined" ? window.location.origin : "";

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display text-[19px] font-medium tracking-tight text-foreground">MetaTrader</h1>
        <p className="mt-0.5 font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
          sinais dos robôs · execução automática
        </p>
      </header>

      {!state || !account ? (
        <div className="space-y-3">
          <div className="h-[168px] animate-pulse rounded-2xl border border-border bg-card/40" />
          <div className="h-[220px] animate-pulse rounded-2xl border border-border bg-card/40" />
        </div>
      ) : (
        <>
          <MtStatusCard
            account={account}
            stats={state.stats}
            live={live}
            onSave={save.mutate}
            saving={save.isPending}
          />
          <MtRiskCard key={account.id} account={account} onSave={save.mutate} saving={save.isPending} />
          <MtOrdersList
            orders={orders}
            onCancel={cancel.mutate}
            onRetry={retry.mutate}
            busy={cancel.isPending || retry.isPending}
          />
          <MtSetupCard
            token={account.bridge_token ?? ""}
            origin={origin}
            onReset={() => reset.mutate()}
            resetting={reset.isPending}
          />
          <p className="px-1 font-mono text-[9px] leading-relaxed text-muted-foreground">
            Os robôs continuam a correr na conta simulada e cada entrada aceite é espelhada no MT5 com os teus lotes e
            regras de risco.
          </p>
        </>
      )}
    </div>
  );
}