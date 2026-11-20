import { useState } from "react";
import { Cloud, Loader2, Plug, RefreshCw, Unplug } from "lucide-react";

const INPUT =
  "mt-1 h-10 w-full rounded-xl border border-border bg-secondary/40 px-3 font-mono text-[12px] text-foreground outline-none transition-colors focus:border-primary/50";

const STATUS = {
  CONNECTED: { label: "ligada", chip: "border-up/30 bg-up/10 text-up" },
  CONNECTING: { label: "a ligar", chip: "border-[hsl(var(--chart-4)/0.35)] bg-[hsl(var(--chart-4)/0.12)] text-[hsl(var(--chart-4))]" },
  DISCONNECTED: { label: "sem ligação", chip: "border-down/30 bg-down/10 text-down" },
};

export default function MtCloudCard({
  account,
  cloudReady,
  onConnect,
  connecting,
  onDisconnect,
  disconnecting,
  onReconnect,
  onSync,
  syncing,
}) {
  const [accountId, setAccountId] = useState("");

  const linked = Boolean(account?.metaapi_account_id);
  const status = STATUS[account?.metaapi_status] ?? null;
  const failed = account?.metaapi_status === "DISCONNECTED" || Boolean(account?.metaapi_error);

  const submit = () => {
    const value = accountId.trim();
    if (value.length < 20) return;
    onConnect({ accountId: value });
  };

  return (
    <section className="rounded-2xl border border-border bg-card/50 p-3.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Cloud className="h-[14px] w-[14px] text-primary" strokeWidth={1.9} />
            <h2 className="font-display text-[12.5px] font-medium tracking-tight text-foreground">
              Ligar pela MetaAPI
            </h2>
          </div>
          <p className="mt-0.5 font-mono text-[9px] uppercase tracking-[0.14em] text-muted-foreground">
            nuvem · sem EA nem terminal aberto
          </p>
        </div>
        {linked ? (
          <span
            className={`shrink-0 rounded-full border px-1.5 py-0.5 font-mono text-[8.5px] uppercase tracking-[0.08em] ${
              status?.chip ?? "border-border bg-secondary/60 text-muted-foreground"
            }`}
          >
            {status?.label ?? "a ligar"}
          </span>
        ) : null}
      </div>

      {!cloudReady ? (
        <p className="mt-3 rounded-xl border border-border/70 bg-secondary/30 px-3 py-2 font-mono text-[9.5px] leading-relaxed text-muted-foreground">
          Falta a chave da MetaAPI. Cria uma conta em metaapi.cloud, copia o token em app.metaapi.cloud/token e guarda-o
          nos Secrets da app com o nome METAAPI_TOKEN.
        </p>
      ) : linked ? (
        <>
          <div className="mt-3 grid grid-cols-3 gap-2 border-t border-border/60 pt-3">
            <Cell label="Conta" value={account.account_login ?? "—"} />
            <Cell label="Servidor" value={account.broker_server ?? "—"} />
            <Cell label="Região" value={account.metaapi_region || "—"} />
          </div>

          {failed ? (
            <div className="mt-2 rounded-xl border border-down/30 bg-down/[0.07] px-3 py-2">
              <p className="font-mono text-[9px] leading-relaxed text-down">
                {account.metaapi_error || "A conta não ficou ligada. Confirma o login, a password e o servidor."}
              </p>
              <button
                type="button"
                onClick={onReconnect}
                disabled={disconnecting}
                className="mt-2 w-full rounded-lg border border-down/40 py-1.5 font-display text-[11px] font-semibold text-down disabled:opacity-60"
              >
                Ligar conta
              </button>
            </div>
          ) : account.metaapi_status && account.metaapi_status !== "CONNECTED" ? (
            <p className="mt-2 font-mono text-[9px] leading-relaxed text-muted-foreground">
              A MetaAPI está a ligar a conta, isto leva 1 a 2 minutos. A ligação é tentada automaticamente.
            </p>
          ) : null}

          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={onSync}
              disabled={syncing}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-primary/40 bg-primary/10 py-2 font-display text-[11.5px] font-semibold text-primary disabled:opacity-60"
            >
              {syncing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={2.2} />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" strokeWidth={2.2} />
              )}
              Sincronizar agora
            </button>
            <button
              type="button"
              onClick={onDisconnect}
              disabled={disconnecting}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-border px-3 py-2 font-display text-[11.5px] text-muted-foreground disabled:opacity-60"
            >
              {disconnecting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={2.2} />
              ) : (
                <Unplug className="h-3.5 w-3.5" strokeWidth={2.2} />
              )}
              Desligar
            </button>
          </div>

          <p className="mt-2 font-mono text-[9px] leading-relaxed text-muted-foreground">
            As ordens dos robôs são executadas na nuvem da MetaAPI com os lotes e o risco definidos abaixo.
          </p>
        </>
      ) : (
        <>
          <label className="mt-3 block">
            <span className="font-mono text-[8.5px] uppercase tracking-[0.14em] text-muted-foreground">
              ID da conta MetaAPI
            </span>
            <input
              value={accountId}
              onChange={(event) => setAccountId(event.target.value.trim())}
              placeholder="63f949a3-021b-4b4f-9596-15356d2645af"
              className={INPUT}
            />
          </label>

          <button
            type="button"
            onClick={submit}
            disabled={connecting || accountId.length < 20}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-primary/40 bg-primary/10 py-2.5 font-display text-[12px] font-semibold text-primary disabled:opacity-50"
          >
            {connecting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={2.2} />
            ) : (
              <Plug className="h-3.5 w-3.5" strokeWidth={2.2} />
            )}
            {connecting ? "A ligar conta" : "Ligar conta"}
          </button>

          <p className="mt-2 font-mono text-[9px] leading-relaxed text-muted-foreground">
            Cria a conta em app.metaapi.cloud com o login, a password e o servidor do MT5 e copia o ID da conta para
            aqui. A MetaAPI trata da ligação ao broker; a app só recebe saldo e envia ordens.
          </p>
        </>
      )}
    </section>
  );
}

function Cell({ label, value }) {
  return (
    <div>
      <p className="font-mono text-[8.5px] uppercase tracking-[0.12em] text-muted-foreground">{label}</p>
      <p className="tnum mt-0.5 truncate font-mono text-[11px] text-foreground">{value}</p>
    </div>
  );
}