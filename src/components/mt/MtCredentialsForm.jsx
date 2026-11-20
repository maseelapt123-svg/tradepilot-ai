import { useState } from "react";
import { KeyRound, Loader2 } from "lucide-react";

const INPUT =
  "mt-1 h-10 w-full rounded-xl border border-border bg-secondary/40 px-3 font-mono text-[12px] text-foreground outline-none transition-colors focus:border-primary/50";

export default function MtCredentialsForm({ account, error, onSave, saving, submitLabel, hint, blankLogin }) {
  const [login, setLogin] = useState(
    !blankLogin && account?.account_login ? String(account.account_login) : "",
  );
  const [server, setServer] = useState(account?.broker_server ?? "");
  const [password, setPassword] = useState("");
  const [platform, setPlatform] = useState(account?.metaapi_platform === "mt4" ? "mt4" : "mt5");

  const ready = /^\d{3,12}$/.test(login.trim()) && server.trim().length >= 3 && password.trim().length > 0;

  const submit = () => {
    if (!ready) return;
    onSave({
      login: login.trim(),
      server: server.trim(),
      password: password.trim(),
      ...(blankLogin ? { platform } : {}),
    });
  };

  return (
    <div className="mt-2 rounded-xl border border-border/70 bg-secondary/30 px-3 py-2.5">
      {error ? (
        <div className="mb-2">
          <p className="font-mono text-[9px] leading-relaxed text-down">{error}</p>
          <p className="mt-1 font-mono text-[8.5px] leading-relaxed text-muted-foreground">
            Alternativa sem MetaAPI: carrega em Desligar e usa a ponte EA dentro do MT5.
          </p>
        </div>
      ) : (
        <p className="mb-2 font-mono text-[9px] leading-relaxed text-muted-foreground">
          {hint ?? "A conta ainda não está ligada. Confirma o login, o servidor do MT5 e a password principal."}
        </p>
      )}

      {blankLogin ? (
        <div className="mb-2 grid grid-cols-2 gap-1 rounded-lg border border-border/70 bg-background/40 p-1">
          {["mt4", "mt5"].map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setPlatform(value)}
              className={`rounded-md py-1.5 font-mono text-[10px] uppercase tracking-[0.12em] transition-colors ${
                platform === value ? "bg-primary/15 text-primary" : "text-muted-foreground"
              }`}
            >
              {value.toUpperCase()}
            </button>
          ))}
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          <span className="font-mono text-[8.5px] uppercase tracking-[0.14em] text-muted-foreground">Login</span>
          <input
            inputMode="numeric"
            value={login}
            onChange={(event) => setLogin(event.target.value.replace(/\D/g, ""))}
            placeholder="26455358"
            className={INPUT}
          />
        </label>
        <label className="block">
          <span className="font-mono text-[8.5px] uppercase tracking-[0.14em] text-muted-foreground">Servidor</span>
          <input
            value={server}
            onChange={(event) => setServer(event.target.value)}
            placeholder="VantageMarkets-Demo"
            className={INPUT}
          />
        </label>
      </div>

      <label className="mt-2 block">
        <span className="font-mono text-[8.5px] uppercase tracking-[0.14em] text-muted-foreground">
          Password do MT5
        </span>
        <input
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder="••••••••"
          className={INPUT}
        />
      </label>

      <button
        type="button"
        onClick={submit}
        disabled={saving || !ready}
        className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-primary/40 bg-primary/10 py-2 font-display text-[11.5px] font-semibold text-primary disabled:opacity-50"
      >
        {saving ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={2.2} />
        ) : (
          <KeyRound className="h-3.5 w-3.5" strokeWidth={2.2} />
        )}
        {saving ? "A ligar conta" : (submitLabel ?? "Guardar e ligar")}
      </button>

      <p className="mt-2 font-mono text-[8.5px] leading-relaxed text-muted-foreground">
        A password vai direto para a MetaAPI e não fica guardada na app. A ligação leva 1 a 2 minutos.
      </p>
    </div>
  );
}