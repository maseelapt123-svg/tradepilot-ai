export const HTF_BY_TIMEFRAME = {
  "1m": ["5m", "1h"],
  "3m": ["15m", "1h"],
  "5m": ["15m", "1h"],
  "15m": ["1h", "4h"],
  "30m": ["4h", "1d"],
  "1h": ["4h", "1d"],
  "2h": ["4h", "1d"],
  "4h": ["1d", "diário"],
  "6h": ["1d", "diário"],
  "1d": ["diário", "diário"],
  "1w": ["1w", "1w"],
};

export const TIMEFRAMES = ["1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "6h", "1d", "1w"];

// Timeframes em que os robôs podem operar: abaixo de 30 minutos o spread come a
// entrada antes de o alvo ter hipótese.
export const LIVE_TIMEFRAMES = ["30m", "1h", "2h", "4h", "6h", "1d", "1w"];

export const TF_SHORT = {
  "1m": "1M",
  "3m": "3M",
  "5m": "5M",
  "15m": "15M",
  "30m": "30M",
  "1h": "1H",
  "2h": "2H",
  "4h": "4H",
  "6h": "6H",
  "1d": "1D",
  "1w": "1S",
};
export const TF_LONG = {
  "1m": "1 minuto",
  "3m": "3 minutos",
  "5m": "5 minutos",
  "15m": "15 minutos",
  "30m": "30 minutos",
  "1h": "1 hora",
  "2h": "2 horas",
  "4h": "4 horas",
  "6h": "6 horas",
  "1d": "diário",
  "1w": "semanal",
};