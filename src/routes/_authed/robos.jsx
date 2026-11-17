import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import RobotConfigCard from "@/components/robots/RobotConfigCard";
import ScanPanel from "@/components/robots/ScanPanel";
import { getPortfolio } from "@/lib/server-fns";
import { STRATEGY_COUNT } from "@/lib/strategies";

export const Route = createFileRoute("/_authed/robos")({
  head: () => ({ meta: [{ title: "Robôs · Meridian" }] }),
  component: RobotsScreen,
});

function RobotsScreen() {
  const query = useQuery({ queryKey: ["portfolio"], queryFn: () => getPortfolio() });
  const robots = query.data?.robots ?? [];
  const stats = query.data?.stats;

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display text-[19px] font-medium tracking-tight text-foreground">Robôs</h1>
        <p className="mt-0.5 font-mono text-[9.5px] uppercase tracking-[0.16em] text-muted-foreground">
          simulação · conta demo
        </p>
      </header>

      {query.isLoading ? (
        <div className="space-y-3">
          <div className="h-[210px] animate-pulse rounded-2xl border border-border bg-card/40" />
          <div className="h-[210px] animate-pulse rounded-2xl border border-border bg-card/40" />
        </div>
      ) : (
        <div className="space-y-3">
          {robots.map((robot) => (
            <RobotConfigCard
              key={robot.key}
              robot={robot}
              stats={robot.key === "robo1" ? stats?.robot1 : stats?.robot2}
            />
          ))}
        </div>
      )}

      <ScanPanel robot2={robots.find((robot) => robot.key === "robo2")} />

      <p className="px-1 font-mono text-[9.5px] leading-relaxed text-muted-foreground">
        Os robôs executam sobre a conta simulada.{" "}
        <Link to="/estrategias" className="text-primary hover:underline">
          Ver as {STRATEGY_COUNT} estratégias e a regra do otimizador
        </Link>
        .
      </p>
    </div>
  );
}