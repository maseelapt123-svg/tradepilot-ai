import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import MtStatusCard from "@/components/mt/MtStatusCard";
import MtRiskCard from "@/components/mt/MtRiskCard";
import MtOrdersList from "@/components/mt/MtOrdersList";
import MtSetupCard from "@/components/mt/MtSetupCard";
import MtCloudCard from "@/components/mt/MtCloudCard";
import {
  cancelMtOrder,
  createMetaApiAccountFn,
  disconnectMetaApiAccount,
  linkMetaApiAccount,
  getMtState,
  resetBridgeTokenFn,
  retryMtOrder,
  saveMetaApiCredentials,
  saveMtSettings,
  syncMetaApiNow,
} from "@/lib/mt-fns";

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
  const connectCloud = useMutation({
    mutationFn: (data) => linkMetaApiAccount({ data }),
    onSuccess: () => {
      invalidate();
      toast.success("Conta MetaAPI ligada");
    },
    onError: (error) => toast.error(error?.message ?? "Não foi possível ligar a conta"),
  });
  const createCloud = useMutation({
    mutationFn: (data) => createMetaApiAccountFn({ data }),
    onSuccess: (saved) => {
      invalidate();
      if (saved?.metaapi_account_id) toast.success("Conta criada na MetaAPI, a ligar ao broker");
      else toast.error(saved?.metaapi_error ?? "A MetaAPI recusou a criação da conta");
    },
    onError: (error) => toast.error(error?.message ?? "Não foi possível criar a conta"),
  });
  const saveCredentials = useMutation({
    mutationFn: (data) => saveMetaApiCredentials({ data }),
    onSuccess: (saved) => {
      invalidate();
      if (saved?.metaapi_status === "CONNECTED") toast.success("Conta ligada ao broker");
      else toast.error("A MetaAPI ainda não consegue entrar no broker");
    },
    onError: (error) => toast.error(error?.message ?? "Não foi possível guardar a password"),
  });
  const disconnectCloud = useMutation({
    mutationFn: () => disconnectMetaApiAccount(),
    onSuccess: () => {
      invalidate();
      toast.success("Conta MetaAPI removida");
    },
    onError: () => toast.error("Não foi possível desligar a conta"),
  });
  const syncCloud = useMutation({
    mutationFn: (options) => syncMetaApiNow(),
    onSuccess: (data, options) => {
      invalidate();
      if (data?.result?.error) {
        if (!options?.silent) toast.error(data.result.error);
        return;
      }
      if (!options?.silent) toast.success("Conta sincronizada");
    },
    onError: (error, options) => {
      if (!options?.silent) toast.error(error?.message ?? "Não foi possível sincronizar");
    },
  });

  const state = query.data;
  const account = state?.account;
  const orders = state?.orders ?? [];
  const live = account?.last_seen_at
    ? Date.now() - new Date(account.last_seen_at).getTime() < 180_000
    : false;
  const origin = typeof window !== "undefined" ? window.location.origin : "";

  // Enquanto a conta não estiver ligada, tenta sozinha a cada 30 s.
  const lastAuto = useRef(0);
  const cloudPending =
    Boolean(account?.metaapi_account_id) &&
    account?.connection === "metaapi" &&
    account?.metaapi_status !== "CONNECTED";

  useEffect(() => {
    if (!cloudPending || syncCloud.isPending) return;
    const now = Date.now();
    if (now - lastAuto.current < 30_000) return;
    lastAuto.current = now;
    syncCloud.mutate({ silent: true });
  }, [cloudPending, syncCloud.isPending, syncCloud.mutate]);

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
          <MtCloudCard
            account={account}
            cloudReady={Boolean(state.cloudReady)}
            onConnect={connectCloud.mutate}
            connecting={connectCloud.isPending}
            onDisconnect={() => disconnectCloud.mutate()}
            disconnecting={disconnectCloud.isPending}
            onSaveCredentials={saveCredentials.mutate}
            savingCredentials={saveCredentials.isPending}
            onCreate={createCloud.mutate}
            creating={createCloud.isPending}
            onSync={() => syncCloud.mutate({})}
            syncing={syncCloud.isPending}
          />
          <MtRiskCard key={account.id} account={account} onSave={save.mutate} saving={save.isPending} />
          <MtOrdersList
            orders={orders}
            onCancel={cancel.mutate}
            onRetry={retry.mutate}
            busy={cancel.isPending || retry.isPending}
          />
          {account.connection === "metaapi" ? null : (
            <MtSetupCard
              token={account.bridge_token ?? ""}
              origin={origin}
              onReset={() => reset.mutate()}
              resetting={reset.isPending}
            />
          )}
          <p className="px-1 font-mono text-[9px] leading-relaxed text-muted-foreground">
            Os robôs continuam a correr na conta simulada e cada entrada aceite é espelhada no MT5 com os teus lotes e
            regras de risco.
          </p>
        </>
      )}
    </div>
  );
}