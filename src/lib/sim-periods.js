/**
 * Períodos do simulador: cada um usa a base de velas adequada para cobrir o
 * intervalo pedido com amostra suficiente (barras = velas do período, hold = 
 * máximo de velas dentro do trade).
 */
export const SIM_PERIODS = {
  "1d": { label: "1 dia", short: "1D", timeframe: "5m", bars: 288, hold: 24 },
  "7d": { label: "7 dias", short: "7D", timeframe: "1h", bars: 168, hold: 24 },
  "1m": { label: "1 mês", short: "1M", timeframe: "4h", bars: 180, hold: 12 },
  "6m": { label: "6 meses", short: "6M", timeframe: "1d", bars: 130, hold: 10 },
  "12m": { label: "12 meses", short: "12M", timeframe: "1d", bars: 250, hold: 10 },
};

export const SIM_PERIOD_KEYS = Object.keys(SIM_PERIODS);