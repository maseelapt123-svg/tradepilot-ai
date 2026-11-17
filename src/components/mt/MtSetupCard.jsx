import { useState } from "react";
import { Copy, Download, Eye, EyeOff, KeyRound, Loader2 } from "lucide-react";

const STEPS = [
  "Descarrega o ficheiro MeridianBridge.mq5 e abre-o no MetaEditor (F4) para compilar.",
  "Em Ferramentas › Opções › Expert Advisors, ativa «Permitir WebRequest» e adiciona o endereço abaixo à lista.",
  "Arrasta o MeridianBridge para um gráfico qualquer e confirma que o «Algo Trading» está ligado.",
  "Volta a este ecrã: o estado da ponte muda para «ligada» no primeiro contacto do EA.",
];

export default function MtSetupCard({ token, origin, onReset, resetting }) {
  const [reveal, setReveal] = useState(false);
  const endpoint = `${origin}/api/mt/orders`;
  const link = `${origin}/api/mt/bridge-ea?token=${encodeURIComponent(token)}`;
  const masked = token ? `${token.slice(0, 6)}…${token.slice(-4)}` : "—";

  const copy = (value) => navigator.clipboard?.writeText(value);

  return (
    <section className="rounded-2xl border border-border bg-card/50 p-3.5">
      <div className="flex items-center gap-2">
        <Download className="h-[14px] w-[14px] text-primary" strokeWidth={1.9} />
        <h2 className="font-display text-[12.5px] font-medium tracking-tight text-foreground">Instalar no MetaTrader 5</h2>
      </div>

      <ol className="mt-2.5 space-y-2">
        {STEPS.map((step, index) => (
          <li key={step} className="flex gap-2">
            <span className="mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full border border-border font-mono text-[8.5px] text-muted-foreground">
              {index + 1}
            </span>
            <p className="text-[10.5px] leading-relaxed text-muted-foreground">{step}</p>
          </li>
        ))}
      </ol>

      <a
        href={link}
        className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-primary/40 bg-primary/10 py-2.5 font-display text-[12px] font-semibold text-primary"
      >
        <Download className="h-3.5 w-3.5" strokeWidth={2.2} />
        Descarregar MeridianBridge.mq5
      </a>

      <div className="mt-3 space-y-2 border-t border-border/60 pt-3">
        <Line label="Endereço" value={endpoint} onCopy={() => copy(endpoint)} />
        <Line
          label="Token"
          value={reveal ? token : masked}
          onCopy={() => copy(token)}
          extra={
            <button
              type="button"
              onClick={() => setReveal((value) => !value)}
              className="text-muted-foreground hover:text-foreground"
              aria-label="Mostrar token"
            >
              {reveal ? <EyeOff className="h-3 w-3" strokeWidth={2} /> : <Eye className="h-3 w-3" strokeWidth={2} />}
            </button>
          }
        />
      </div>

      <button
        type="button"
        onClick={onReset}
        disabled={resetting}
        className="mt-3 inline-flex items-center gap-1 font-mono text-[9px] uppercase tracking-[0.08em] text-muted-foreground hover:text-foreground disabled:opacity-60"
      >
        {resetting ? <Loader2 className="h-3 w-3 animate-spin" strokeWidth={2} /> : <KeyRound className="h-3 w-3" strokeWidth={2} />}
        gerar novo token
      </button>
      <p className="mt-1 font-mono text-[9px] leading-relaxed text-muted-foreground">
        Um token novo invalida o EA atual: atualiza o InpEndpoint no gráfico.
      </p>
    </section>
  );
}

function Line({ label, value, onCopy, extra }) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-14 shrink-0 font-mono text-[8.5px] uppercase tracking-[0.1em] text-muted-foreground">{label}</span>
      <span className="min-w-0 flex-1 truncate rounded-lg border border-border/70 bg-secondary/40 px-2 py-1 font-mono text-[9.5px] text-foreground/90">
        {value}
      </span>
      {extra}
      <button type="button" onClick={onCopy} className="text-muted-foreground hover:text-foreground" aria-label={`Copiar ${label}`}>
        <Copy className="h-3 w-3" strokeWidth={2} />
      </button>
    </div>
  );
}