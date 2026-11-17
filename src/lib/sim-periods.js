/**
 * Períodos do simulador: a duração de histórico que cada timeframe tenta cobrir.
 * Velas por timeframe = duração ÷ timeframes (mínimo 24, máximo 260).
 */
export const SIM_PERIODS = {
  "1d": { label: "1 dia", short: "1D", days: 1 },
  "7d": { label: "7 dias", short: "7D", days: 7 },
  "1m": { label: "1 mês", short: "1M", days: 30 },
  "6m": { label: "6 meses", short: "6M", days: 182 },
  "12m": { label: "12 meses", short: "12M", days: 365 },
};

export const SIM_PERIOD_KEYS = Object.keys(SIM_PERIODS);