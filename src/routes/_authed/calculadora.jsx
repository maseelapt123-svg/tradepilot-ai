import { createFileRoute } from "@tanstack/react-router";
import PositionCalculator from "@/components/tools/PositionCalculator";

export const Route = createFileRoute("/_authed/calculadora")({
  head: () => ({ meta: [{ title: "Calculadora · Meridian" }] }),
  component: CalculatorScreen,
});

function CalculatorScreen() {
  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display text-[19px] font-medium tracking-tight text-foreground">Calculadora de posição</h1>
        <p className="mt-0.5 font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
          capital · risco · stop
        </p>
      </header>

      <PositionCalculator />

      <p className="px-1 font-mono text-[9.5px] leading-relaxed text-muted-foreground">
        O tamanho sai do risco em dólares dividido pela distância até ao stop. O acerto mínimo é a taxa de trades
        vencedores a partir da qual a relação risco:retorno fica positiva.
      </p>
    </div>
  );
}