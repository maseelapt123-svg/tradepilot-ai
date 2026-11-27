import { ensureRobots, MAX_RISK_PCT } from "@/lib/portfolio.server";
import { HIGH_WIN_RATE, MIN_TRADES_FOR_TRUST } from "@/lib/trusted-pairs";

// Aprendizagem automática diária: lê os trades fechados dos robôs, tira conclusões
// sobre pares, entradas, risco e estratégias, e aplica-as à configuração. Cada
// alteração fica registada em LearningRun — nada muda sem se saber porquê.
const MIN_TRADES_TO_LEARN = 10;
const LOW_WIN_RATE = 40;
// Com alvos de 3R a 10R a conta ganha com menos de 20% de acerto: um par ou um padrão
// só sai quando perde dinheiro numa amostra grande, não por acertar pouco.
const MIN_TRADES_TO_DROP = 30;
const MAX_AVOID = 12;
const MAX_PAIRS = 20;

function stats(rows, key) {
  const map = new Map();
  for (const row of rows) {
    const name = row[key];
    if (!name) continue;
    const pnl = Number(row.pnl) || 0;
    const item = map.get(name) ?? { trades: 0, wins: 0, pnl: 0 };
    item.trades += 1;
    if (pnl > 0) item.wins += 1;
    item.pnl += pnl;
    map.set(name, item);
  }
  for (const item of map.values()) item.rate = (item.wins / item.trades) * 100;
  return map;
}

function learnRobot(robot, rows) {
  const patch = {};
  const changes = [];
  const wins = rows.filter((row) => (Number(row.pnl) || 0) > 0).length;
  const pnl = rows.reduce((sum, row) => sum + (Number(row.pnl) || 0), 0);
  const rate = (wins / rows.length) * 100;
  const bySymbol = stats(rows, "symbol");

  // Pares: quem perde de forma consistente sai; quem prova acerto volta a entrar.
  const avoid = new Set(robot.avoid_pairs ?? []);
  for (const [symbol, item] of bySymbol) {
    const bad = item.trades >= MIN_TRADES_TO_DROP && item.pnl < 0;
    const good = item.trades >= MIN_TRADES_FOR_TRUST && item.pnl > 0;
    if (bad && !avoid.has(symbol)) {
      avoid.add(symbol);
      changes.push(`${symbol} fora (${Math.round(item.rate)}% em ${item.trades})`);
    }
    if (good && avoid.has(symbol)) {
      avoid.delete(symbol);
      changes.push(`${symbol} de volta (${Math.round(item.rate)}% em ${item.trades})`);
    }
  }
  if (avoid.size > MAX_AVOID) {
    const extra = [...avoid]
      .map((symbol) => [symbol, bySymbol.get(symbol) ?? { pnl: 0 }])
      .sort((a, b) => a[1].pnl - b[1].pnl)
      .slice(MAX_AVOID);
    for (const [symbol] of extra) avoid.delete(symbol);
  }
  const avoidList = [...avoid];
  if (JSON.stringify(avoidList) !== JSON.stringify(robot.avoid_pairs ?? [])) patch.avoid_pairs = avoidList;

  // Pares atribuídos: só cresce onde o robô já escolhe pares à mão.
  const pairs = robot.pairs ?? [];
  const kept = pairs.filter((symbol) => !avoid.has(symbol));
  if (kept.length) {
    for (const [symbol, item] of bySymbol) {
      const good = item.trades >= MIN_TRADES_FOR_TRUST && item.rate > HIGH_WIN_RATE && item.pnl > 0;
      if (good && !kept.includes(symbol) && kept.length < MAX_PAIRS) {
        kept.push(symbol);
        changes.push(`${symbol} juntou-se aos pares (${Math.round(item.rate)}% em ${item.trades})`);
      }
    }
  }
  if (JSON.stringify(kept) !== JSON.stringify(pairs)) patch.pairs = kept;

  // Entradas: com acerto baixo aperta o filtro; com acerto alto e amostra grande alivia.
  const minC = robot.min_confirmations ?? 9;
  if (rate < LOW_WIN_RATE && pnl < 0) {
    const next = Math.min(minC + 1, 14);
    if (next !== minC) {
      patch.min_confirmations = next;
      changes.push(`Confirmações mínimas ${minC} → ${next}`);
    }
    if (!robot.remove_negatives) {
      patch.remove_negatives = true;
      changes.push("Filtro de entradas negativas ligado");
    }
  } else if (rate > HIGH_WIN_RATE && rows.length >= 20) {
    const next = Math.max(minC - 1, 7);
    if (next !== minC) {
      patch.min_confirmations = next;
      changes.push(`Confirmações mínimas ${minC} → ${next}`);
    }
  }

  // Risco: sobe devagar onde o histórico ganha, desce onde perde. Teto de 2% mantém-se.
  const risk = Number(robot.risk_per_trade ?? 1);
  if (rate > HIGH_WIN_RATE && pnl > 0) {
    const next = Math.min(Number((risk + 0.25).toFixed(2)), MAX_RISK_PCT);
    if (next !== risk) {
      patch.risk_per_trade = next;
      changes.push(`Risco por trade ${risk}% → ${next}%`);
    }
  } else if (rate < LOW_WIN_RATE && pnl < 0) {
    const next = Math.max(Number((risk - 0.25).toFixed(2)), 0.25);
    if (next !== risk) {
      patch.risk_per_trade = next;
      changes.push(`Risco por trade ${risk}% → ${next}%`);
    }
  }

  // Estratégia: a que dá mais lucro com amostra decente passa a ser a preferida do robô.
  const best = [...stats(rows, "strategy")]
    .filter(([, item]) => item.trades >= 5 && item.rate >= 50 && item.pnl > 0)
    .sort((a, b) => b[1].pnl - a[1].pnl)[0];
  if (best && robot.setup !== best[0]) {
    patch.setup = best[0];
    changes.push(`Estratégia base: ${best[0]} (${Math.round(best[1].rate)}% em ${best[1].trades})`);
  }

  // Padrões de velas: cada padrão presente nas entradas fechadas conta para o acerto.
  const withPatterns = rows.filter((row) => Array.isArray(row.patterns) && row.patterns.length);
  if (withPatterns.length >= 5) {
    const byPattern = new Map();
    for (const row of withPatterns) {
      const tradePnl = Number(row.pnl) || 0;
      for (const label of row.patterns) {
        const item = byPattern.get(label) ?? { trades: 0, wins: 0, pnl: 0 };
        item.trades += 1;
        if (tradePnl > 0) item.wins += 1;
        item.pnl += tradePnl;
        byPattern.set(label, item);
      }
    }
    const ranked = [...byPattern]
      .map(([label, item]) => ({ label, ...item, rate: (item.wins / item.trades) * 100 }))
      .filter((item) => item.trades >= 5);
    const good = ranked
      .filter((item) => item.rate >= 60 && item.pnl > 0)
      .sort((a, b) => b.pnl - a.pnl)
      .slice(0, 8)
      .map((item) => item.label);
    const bad = ranked
      .filter((item) => item.trades >= MIN_TRADES_TO_DROP && item.pnl < 0)
      .sort((a, b) => a.pnl - b.pnl)
      .slice(0, 10)
      .map((item) => item.label);

    if (JSON.stringify(good) !== JSON.stringify(robot.prefer_patterns ?? [])) {
      patch.prefer_patterns = good;
      if (good.length) changes.push(`Padrões a favor: ${good.slice(0, 3).join(", ")}`);
    }
    if (JSON.stringify(bad) !== JSON.stringify(robot.avoid_patterns ?? [])) {
      patch.avoid_patterns = bad;
      if (bad.length) changes.push(`Padrões a evitar: ${bad.slice(0, 3).join(", ")}`);
    }
  }

  // Movimento: em que faixa de Sniper é que as entradas realmente ganham.
  const withSniper = rows.filter((row) => Number.isFinite(Number(row.sniper)));
  if (withSniper.length >= 10) {
    const bands = [
      [8, 12],
      [12, 14],
      [14, 16],
      [16, 21],
    ];
    let bestBand = null;
    for (const [from, to] of bands) {
      const inBand = withSniper.filter((row) => Number(row.sniper) >= from && Number(row.sniper) < to);
      if (inBand.length < 5) continue;
      const expectancy = inBand.reduce((sum, row) => sum + (Number(row.pnl) || 0), 0) / inBand.length;
      if (!bestBand || expectancy > bestBand.expectancy) bestBand = { from, to, expectancy };
    }
    const current = robot.min_sniper ?? 12;
    const next = bestBand ? Math.min(Math.max(bestBand.from, 8), 16) : current;
    if (next !== current) {
      patch.min_sniper = next;
      changes.push(`Sniper mínimo ${current} → ${next} (melhor faixa ${bestBand.from}-${bestBand.to})`);
    }
  }

  return { patch, changes, rate, trades: rows.length };
}

export async function runAutoLearn(sdk) {
  const robots = await ensureRobots(sdk);
  const page = await sdk.entities.Position.list({ sort: "-closed_at", limit: 400 });
  const closed = (page?.items ?? page ?? []).filter(
    (row) => row.status === "closed" && row.robot && row.robot !== "manual",
  );

  const changes = [];
  const notes = [];
  let updated = 0;

  for (const robot of robots) {
    // Só as entradas abertas depois de o plano atual ser aplicado: as anteriores usavam
    // outros stops e outros alvos e não dizem nada sobre este plano.
    const since = robot.applied_at ? new Date(robot.applied_at).getTime() : 0;
    const rows = closed
      .filter((row) => row.robot === robot.key && new Date(row.opened_at ?? row.created_date).getTime() >= since)
      .slice(0, 200);
    if (rows.length < MIN_TRADES_TO_LEARN) {
      notes.push(`${robot.name}: ${rows.length} trade(s) fechado(s), ainda a recolher`);
      continue;
    }
    const result = learnRobot(robot, rows);
    if (Object.keys(result.patch).length) {
      await sdk.entities.Robot.update(robot.id, result.patch);
      updated += 1;
    }
    notes.push(
      `${robot.name}: ${Math.round(result.rate)}% em ${result.trades} trades · ${
        result.changes.length ? result.changes.join("; ") : "sem alterações"
      }`,
    );
    changes.push(...result.changes.map((change) => `${robot.name}: ${change}`));
  }

  const run = await sdk.entities.LearningRun.create({
    ran_at: new Date().toISOString(),
    robots: updated,
    adjustments: changes.length,
    summary: notes.join(" | ").slice(0, 900),
    changes: changes.slice(0, 20),
  });

  return { id: run.id, updated, adjustments: changes.length, changes, summary: run.summary };
}