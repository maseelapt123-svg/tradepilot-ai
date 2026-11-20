import { Link, useRouterState } from "@tanstack/react-router";
import { CandlestickChart, Radio, Wallet, Bot, Brain, FlaskConical, Plug } from "lucide-react";

const TABS = [
  { to: "/", label: "Mercados", icon: CandlestickChart, exact: true },
  { to: "/sinais", label: "Sinais", icon: Radio },
  { to: "/estrategias", label: "Estratégias", icon: Brain },
  { to: "/robos", label: "Robôs", icon: Bot },
  { to: "/simulador", label: "Simulador", icon: FlaskConical },
  { to: "/metatrader", label: "MT5", icon: Plug },
  { to: "/portfolio", label: "Portfólio", icon: Wallet },
];

export default function AppShell({ children }) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });

  const isActive = (tab) =>
    tab.exact ? pathname === "/" : pathname === tab.to || pathname.startsWith(`${tab.to}/`);

  return (
    <div className="relative min-h-screen bg-background">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-72 glow-top" />
      <main className="relative mx-auto w-full max-w-[560px] px-4 pb-28 pt-5 sm:px-6">{children}</main>

      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-border/70 bg-background/85 backdrop-blur-xl">
        <div className="mx-auto flex w-full max-w-[560px] items-stretch justify-between px-3 pb-[max(env(safe-area-inset-bottom),0.5rem)] pt-2">
          {TABS.map((tab) => {
            const active = isActive(tab);
            const Icon = tab.icon;
            return (
              <Link
                key={tab.to}
                to={tab.to}
                className="group relative flex flex-1 flex-col items-center gap-1 rounded-xl py-2 transition-colors"
              >
                <Icon
                  className={`h-[19px] w-[19px] transition-colors ${active ? "text-primary" : "text-muted-foreground group-hover:text-foreground"}`}
                  strokeWidth={active ? 2.2 : 1.6}
                />
                <span
                  className={`font-display text-[10px] tracking-wide transition-colors ${active ? "text-foreground" : "text-muted-foreground"}`}
                >
                  {tab.label}
                </span>
                <span
                  className={`absolute -top-px h-[2px] w-8 rounded-full bg-primary transition-opacity ${active ? "opacity-100" : "opacity-0"}`}
                />
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}