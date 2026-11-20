import { useState } from "react";
import { KeyRound, Loader2 } from "lucide-react";

const INPUT =
  "mt-1 h-10 w-full rounded-xl border border-border bg-secondary/40 px-3 font-mono text-[12px] text-foreground outline-none transition-colors focus:border-primary/50";

export default function MtCredentialsForm({ error, onSave, saving }) {
  const [password, setPassword] = useState("");
  const submit = () => {
    const value = password.trim();
    if (!value) return;
    onSave({ password: value });
  };

  return (
    <div className="mt-2 rounded-xl border border-border/70 bg-secondary/30 px-3 py-2.5">
      {error ? (
        <p className="mb-2 font-mono text-[9px] leading-relaxed text-down">{error}</p>
      ) : (
        <p className="mb-2 font-mono text-[9px] leading-relaxed text-muted-foreground">
          A conta ainda não está ligada na MetaAPI. Confirma o login e o servidor e coloca a password do MT5.
        </p>
      )}

      <label className="block">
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
        disabled={saving || !password.trim()}
        className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-primary/40 bg-primary/10 py-2 font-display text-[11.5px] font-semibold text-primary disabled:opacity-50"
      >
        {saving ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={2.2} />
        ) : (
          <KeyRound className="h-3.5 w-3.5" strokeWidth={2.2} />
        )}
        {saving ? "A ligar conta" : "Guardar password e ligar"}
      </button>

      <p className="mt-2 font-mono text-[8.5px] leading-relaxed text-muted-foreground">
        A password vai direto para a MetaAPI e não fica guardada na app. A ligação leva 1 a 2 minutos.
      </p>
    </div>
  );
}