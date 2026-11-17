/**
 * Catálogo de mercados do terminal. `yahoo` é o ticker usado na fonte de preços,
 * `binance` o par usado para cripto (preço e velas a cada minuto).
 * Os valores `sample` só servem para desenhar o ecrã inicial antes de existirem
 * cotações ao vivo; toda a app usa os preços do servidor.
 */
export const MARKETS = [
  // Forex — 17 pares
  { symbol: "EURUSD", yahoo: "EURUSD=X", name: "Euro / Dólar", market: "forex", digits: 4, sample: { price: 1.0842, change: 0.18 } },
  { symbol: "GBPUSD", yahoo: "GBPUSD=X", name: "Libra / Dólar", market: "forex", digits: 4, sample: { price: 1.2715, change: -0.09 } },
  { symbol: "USDJPY", yahoo: "USDJPY=X", name: "Dólar / Iene", market: "forex", digits: 3, sample: { price: 151.42, change: 0.32 } },
  { symbol: "USDCHF", yahoo: "USDCHF=X", name: "Dólar / Franco Suíço", market: "forex", digits: 4, sample: { price: 0.8842, change: -0.11 } },
  { symbol: "USDCAD", yahoo: "USDCAD=X", name: "Dólar / Dólar Canadiano", market: "forex", digits: 4, sample: { price: 1.3718, change: -0.07 } },
  { symbol: "AUDUSD", yahoo: "AUDUSD=X", name: "Dólar Australiano / Dólar", market: "forex", digits: 4, sample: { price: 0.6584, change: 0.11 } },
  { symbol: "NZDUSD", yahoo: "NZDUSD=X", name: "Dólar Neozelandês / Dólar", market: "forex", digits: 4, sample: { price: 0.6012, change: 0.06 } },
  { symbol: "EURGBP", yahoo: "EURGBP=X", name: "Euro / Libra", market: "forex", digits: 4, sample: { price: 0.8526, change: 0.04 } },
  { symbol: "EURJPY", yahoo: "EURJPY=X", name: "Euro / Iene", market: "forex", digits: 3, sample: { price: 164.25, change: 0.24 } },
  { symbol: "EURAUD", yahoo: "EURAUD=X", name: "Euro / Dólar Australiano", market: "forex", digits: 4, sample: { price: 1.6432, change: 0.09 } },
  { symbol: "EURCAD", yahoo: "EURCAD=X", name: "Euro / Dólar Canadiano", market: "forex", digits: 4, sample: { price: 1.4872, change: 0.12 } },
  { symbol: "EURCHF", yahoo: "EURCHF=X", name: "Euro / Franco Suíço", market: "forex", digits: 4, sample: { price: 0.9742, change: 0.03 } },
  { symbol: "GBPJPY", yahoo: "GBPJPY=X", name: "Libra / Iene", market: "forex", digits: 3, sample: { price: 190.42, change: 0.36 } },
  { symbol: "GBPCHF", yahoo: "GBPCHF=X", name: "Libra / Franco Suíço", market: "forex", digits: 4, sample: { price: 1.1142, change: 0.02 } },
  { symbol: "AUDJPY", yahoo: "AUDJPY=X", name: "Australiano / Iene", market: "forex", digits: 3, sample: { price: 99.72, change: 0.19 } },
  { symbol: "CADJPY", yahoo: "CADJPY=X", name: "Canadiano / Iene", market: "forex", digits: 3, sample: { price: 110.42, change: 0.14 } },
  { symbol: "CHFJPY", yahoo: "CHFJPY=X", name: "Franco Suíço / Iene", market: "forex", digits: 3, sample: { price: 171.24, change: 0.22 } },
  { symbol: "AUDCAD", yahoo: "AUDCAD=X", name: "Australiano / Canadiano", market: "forex", digits: 4, sample: { price: 0.9021, change: 0.05 } },
  { symbol: "AUDCHF", yahoo: "AUDCHF=X", name: "Australiano / Franco", market: "forex", digits: 4, sample: { price: 0.5824, change: 0.07 } },
  { symbol: "AUDNZD", yahoo: "AUDNZD=X", name: "Australiano / Neozelandês", market: "forex", digits: 4, sample: { price: 1.0942, change: 0.03 } },
  { symbol: "CADCHF", yahoo: "CADCHF=X", name: "Canadiano / Franco", market: "forex", digits: 4, sample: { price: 0.6442, change: -0.04 } },
  { symbol: "EURNZD", yahoo: "EURNZD=X", name: "Euro / Neozelandês", market: "forex", digits: 4, sample: { price: 1.7842, change: 0.13 } },
  { symbol: "GBPNZD", yahoo: "GBPNZD=X", name: "Libra / Neozelandês", market: "forex", digits: 4, sample: { price: 2.0924, change: 0.16 } },
  { symbol: "GBPAUD", yahoo: "GBPAUD=X", name: "Libra / Australiano", market: "forex", digits: 4, sample: { price: 1.9312, change: 0.08 } },
  { symbol: "GBPCAD", yahoo: "GBPCAD=X", name: "Libra / Canadiano", market: "forex", digits: 4, sample: { price: 1.7421, change: 0.11 } },

  // Metais
  { symbol: "XAUUSD", yahoo: "GC=F", name: "Ouro", market: "metais", digits: 2, sample: { price: 2384.6, change: 0.74 } },
  { symbol: "XAGUSD", yahoo: "SI=F", name: "Prata", market: "metais", digits: 3, sample: { price: 30.84, change: 0.92 } },
  { symbol: "XPTUSD", yahoo: "PL=F", name: "Platina", market: "metais", digits: 2, sample: { price: 998.4, change: 0.41 } },
  { symbol: "XPDUSD", yahoo: "PA=F", name: "Paládio", market: "metais", digits: 2, sample: { price: 1042.8, change: -0.63 } },

  // Índices
  { symbol: "US500", yahoo: "^GSPC", name: "S&P 500", market: "indices", digits: 1, sample: { price: 5432.1, change: 0.42 } },
  { symbol: "US100", yahoo: "^NDX", name: "Nasdaq 100", market: "indices", digits: 1, sample: { price: 19820.5, change: 0.61 } },
  { symbol: "US30", yahoo: "^DJI", name: "Dow Jones", market: "indices", digits: 1, sample: { price: 38940.2, change: -0.12 } },
  { symbol: "US2000", yahoo: "^RUT", name: "Russell 2000", market: "indices", digits: 1, sample: { price: 2142.3, change: 0.34 } },
  { symbol: "GER40", yahoo: "^GDAXI", name: "DAX 40", market: "indices", digits: 1, sample: { price: 18452.6, change: 0.28 } },
  { symbol: "UK100", yahoo: "^FTSE", name: "FTSE 100", market: "indices", digits: 1, sample: { price: 8214.3, change: -0.16 } },
  { symbol: "EU50", yahoo: "^STOXX50E", name: "Euro Stoxx 50", market: "indices", digits: 1, sample: { price: 4982.4, change: 0.21 } },
  { symbol: "FRA40", yahoo: "^FCHI", name: "CAC 40", market: "indices", digits: 1, sample: { price: 7624.8, change: 0.17 } },
  { symbol: "ES35", yahoo: "^IBEX", name: "IBEX 35", market: "indices", digits: 1, sample: { price: 11042.3, change: 0.09 } },
  { symbol: "JP225", yahoo: "^N225", name: "Nikkei 225", market: "indices", digits: 1, sample: { price: 38642.1, change: -0.44 } },
  { symbol: "HK50", yahoo: "^HSI", name: "Hang Seng", market: "indices", digits: 1, sample: { price: 17942.6, change: 0.52 } },
  { symbol: "AU200", yahoo: "^AXJO", name: "ASX 200", market: "indices", digits: 1, sample: { price: 7812.4, change: 0.23 } },
  { symbol: "BVSP", yahoo: "^BVSP", name: "Bovespa", market: "indices", digits: 1, sample: { price: 132480.2, change: -0.38 } },
  { symbol: "KR200", yahoo: "^KS11", name: "KOSPI", market: "indices", digits: 1, sample: { price: 2712.6, change: 0.41 } },

  // Cripto
  { symbol: "BTCUSD", yahoo: "BTC-USD", binance: "BTCUSDT", name: "Bitcoin", market: "cripto", digits: 1, sample: { price: 68420.5, change: 2.31 } },
  { symbol: "ETHUSD", yahoo: "ETH-USD", binance: "ETHUSDT", name: "Ethereum", market: "cripto", digits: 2, sample: { price: 3562.4, change: -0.87 } },
  { symbol: "SOLUSD", yahoo: "SOL-USD", binance: "SOLUSDT", name: "Solana", market: "cripto", digits: 2, sample: { price: 172.42, change: 4.12 } },
  { symbol: "XRPUSD", yahoo: "XRP-USD", binance: "XRPUSDT", name: "XRP", market: "cripto", digits: 4, sample: { price: 0.5231, change: -1.24 } },
  { symbol: "BNBUSD", yahoo: "BNB-USD", binance: "BNBUSDT", name: "BNB", market: "cripto", digits: 2, sample: { price: 585.2, change: 1.14 } },
  { symbol: "DOGEUSD", yahoo: "DOGE-USD", binance: "DOGEUSDT", name: "Dogecoin", market: "cripto", digits: 5, sample: { price: 0.34562, change: -2.41 } },
  { symbol: "ADAUSD", yahoo: "ADA-USD", binance: "ADAUSDT", name: "Cardano", market: "cripto", digits: 4, sample: { price: 0.4521, change: 1.62 } },
  { symbol: "AVAXUSD", yahoo: "AVAX-USD", binance: "AVAXUSDT", name: "Avalanche", market: "cripto", digits: 2, sample: { price: 28.42, change: 3.08 } },
  { symbol: "LINKUSD", yahoo: "LINK-USD", binance: "LINKUSDT", name: "Chainlink", market: "cripto", digits: 3, sample: { price: 13.86, change: -0.94 } },
  { symbol: "LTCUSD", yahoo: "LTC-USD", binance: "LTCUSDT", name: "Litecoin", market: "cripto", digits: 2, sample: { price: 72.14, change: 0.72 } },
  { symbol: "DOTUSD", yahoo: "DOT-USD", binance: "DOTUSDT", name: "Polkadot", market: "cripto", digits: 3, sample: { price: 6.142, change: -1.51 } },
  { symbol: "BCHUSD", yahoo: "BCH-USD", binance: "BCHUSDT", name: "Bitcoin Cash", market: "cripto", digits: 2, sample: { price: 386.42, change: 1.28 } },
  { symbol: "ATOMUSD", yahoo: "ATOM-USD", binance: "ATOMUSDT", name: "Cosmos", market: "cripto", digits: 3, sample: { price: 7.284, change: -1.12 } },
  { symbol: "NEARUSD", yahoo: "NEAR-USD", binance: "NEARUSDT", name: "NEAR Protocol", market: "cripto", digits: 3, sample: { price: 5.126, change: 1.87 } },
  { symbol: "APTUSD", yahoo: "APT-USD", binance: "APTUSDT", name: "Aptos", market: "cripto", digits: 3, sample: { price: 8.642, change: 2.04 } },

  // Ações
  { symbol: "AAPL", yahoo: "AAPL", name: "Apple", market: "acoes", digits: 2, sample: { price: 214.3, change: 0.88 } },
  { symbol: "NVDA", yahoo: "NVDA", name: "NVIDIA", market: "acoes", digits: 2, sample: { price: 126.4, change: 1.92 } },
  { symbol: "TSLA", yahoo: "TSLA", name: "Tesla", market: "acoes", digits: 2, sample: { price: 248.7, change: -2.14 } },
  { symbol: "META", yahoo: "META", name: "Meta Platforms", market: "acoes", digits: 2, sample: { price: 502.3, change: 1.05 } },
  { symbol: "AMZN", yahoo: "AMZN", name: "Amazon", market: "acoes", digits: 2, sample: { price: 186.42, change: 0.64 } },
  { symbol: "MSFT", yahoo: "MSFT", name: "Microsoft", market: "acoes", digits: 2, sample: { price: 428.6, change: 0.71 } },
  { symbol: "GOOGL", yahoo: "GOOGL", name: "Alphabet", market: "acoes", digits: 2, sample: { price: 178.24, change: 0.54 } },
  { symbol: "AMD", yahoo: "AMD", name: "AMD", market: "acoes", digits: 2, sample: { price: 152.8, change: 1.36 } },
];

export const MARKET_TABS = [
  { key: "all", label: "Todos" },
  { key: "forex", label: "Forex" },
  { key: "metais", label: "Metais" },
  { key: "indices", label: "Índices" },
  { key: "cripto", label: "Cripto" },
  { key: "acoes", label: "Ações" },
];

export const MARKET_LABELS = {
  forex: "Forex",
  metais: "Metais",
  indices: "Índices",
  cripto: "Cripto",
  acoes: "Ações",
};

export function getMarket(symbol) {
  return MARKETS.find((m) => m.symbol === symbol) || null;
}

export function logoFor(symbol) {
  return symbol.replace("USD", "").replace("^", "").slice(0, 3) || symbol.slice(0, 3);
}

// Série de demonstração estável (mesmo símbolo → mesma linha).
export function sampleSeries(symbol, points = 28) {
  let seed = 0;
  for (let i = 0; i < symbol.length; i += 1) seed += symbol.charCodeAt(i) * (i + 3);
  const out = [];
  let value = 100;
  for (let i = 0; i < points; i += 1) {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    value += ((seed / 2147483648) - 0.45) * 6;
    out.push(Number(value.toFixed(2)));
  }
  return out;
}