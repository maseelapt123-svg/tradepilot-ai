/**
 * Catálogo de mercados do terminal. `yahoo` é o ticker usado na fonte de preços,
 * `binance` o par usado para cripto (preço e velas a cada minuto).
 * Os valores `sample` só servem para desenhar o ecrã inicial antes de existirem
 * cotações ao vivo; toda a app usa os preços do servidor.
 */
export const MARKETS = [
  { symbol: "EURUSD", yahoo: "EURUSD=X", name: "Euro / Dólar", market: "forex", digits: 4, sample: { price: 1.0842, change: 0.18 } },
  { symbol: "GBPUSD", yahoo: "GBPUSD=X", name: "Libra / Dólar", market: "forex", digits: 4, sample: { price: 1.2715, change: -0.09 } },
  { symbol: "USDJPY", yahoo: "USDJPY=X", name: "Dólar / Iene", market: "forex", digits: 3, sample: { price: 151.42, change: 0.32 } },
  { symbol: "XAUUSD", yahoo: "GC=F", name: "Ouro", market: "forex", digits: 2, sample: { price: 2384.6, change: 0.74 } },
  { symbol: "BTCUSD", yahoo: "BTC-USD", binance: "BTCUSDT", name: "Bitcoin", market: "cripto", digits: 1, sample: { price: 68420.5, change: 2.31 } },
  { symbol: "ETHUSD", yahoo: "ETH-USD", binance: "ETHUSDT", name: "Ethereum", market: "cripto", digits: 2, sample: { price: 3562.4, change: -0.87 } },
  { symbol: "SOLUSD", yahoo: "SOL-USD", binance: "SOLUSDT", name: "Solana", market: "cripto", digits: 2, sample: { price: 172.42, change: 4.12 } },
  { symbol: "XRPUSD", yahoo: "XRP-USD", binance: "XRPUSDT", name: "XRP", market: "cripto", digits: 4, sample: { price: 0.5231, change: -1.24 } },
  { symbol: "US500", yahoo: "^GSPC", name: "S&P 500", market: "indices", digits: 1, sample: { price: 5432.1, change: 0.42 } },
  { symbol: "US100", yahoo: "^NDX", name: "Nasdaq 100", market: "indices", digits: 1, sample: { price: 19820.5, change: 0.61 } },
  { symbol: "US30", yahoo: "^DJI", name: "Dow Jones", market: "indices", digits: 1, sample: { price: 38940.2, change: -0.12 } },
  { symbol: "AAPL", yahoo: "AAPL", name: "Apple", market: "acoes", digits: 2, sample: { price: 214.3, change: 0.88 } },
  { symbol: "NVDA", yahoo: "NVDA", name: "NVIDIA", market: "acoes", digits: 2, sample: { price: 126.4, change: 1.92 } },
  { symbol: "TSLA", yahoo: "TSLA", name: "Tesla", market: "acoes", digits: 2, sample: { price: 248.7, change: -2.14 } },
  { symbol: "META", yahoo: "META", name: "Meta Platforms", market: "acoes", digits: 2, sample: { price: 502.3, change: 1.05 } },
  { symbol: "AUDUSD", yahoo: "AUDUSD=X", name: "Dólar Australiano / Dólar", market: "forex", digits: 4, sample: { price: 0.6584, change: 0.11 } },
  { symbol: "USDCAD", yahoo: "USDCAD=X", name: "Dólar / Dólar Canadiano", market: "forex", digits: 4, sample: { price: 1.3718, change: -0.07 } },
  { symbol: "EURJPY", yahoo: "EURJPY=X", name: "Euro / Iene", market: "forex", digits: 3, sample: { price: 164.25, change: 0.24 } },
  { symbol: "GBPJPY", yahoo: "GBPJPY=X", name: "Libra / Iene", market: "forex", digits: 3, sample: { price: 190.42, change: 0.36 } },
  { symbol: "XAGUSD", yahoo: "SI=F", name: "Prata", market: "forex", digits: 3, sample: { price: 30.84, change: 0.92 } },
  { symbol: "BNBUSD", yahoo: "BNB-USD", binance: "BNBUSDT", name: "BNB", market: "cripto", digits: 2, sample: { price: 585.2, change: 1.14 } },
  { symbol: "DOGEUSD", yahoo: "DOGE-USD", binance: "DOGEUSDT", name: "Dogecoin", market: "cripto", digits: 5, sample: { price: 0.34562, change: -2.41 } },
  { symbol: "GER40", yahoo: "^GDAXI", name: "DAX 40", market: "indices", digits: 1, sample: { price: 18452.6, change: 0.28 } },
  { symbol: "UK100", yahoo: "^FTSE", name: "FTSE 100", market: "indices", digits: 1, sample: { price: 8214.3, change: -0.16 } },
  { symbol: "AMZN", yahoo: "AMZN", name: "Amazon", market: "acoes", digits: 2, sample: { price: 186.42, change: 0.64 } },
];

export const MARKET_TABS = [
  { key: "all", label: "Todos" },
  { key: "forex", label: "Forex" },
  { key: "cripto", label: "Cripto" },
  { key: "indices", label: "Índices" },
  { key: "acoes", label: "Ações" },
];

export const MARKET_LABELS = {
  forex: "Forex",
  cripto: "Cripto",
  indices: "Índices",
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