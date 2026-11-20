/**
 * Código-fonte do Expert Advisor que faz a ponte com o MetaTrader 5.
 * É servido por /api/mt/bridge-ea com o token já preenchido.
 */

const EA_SOURCE = `//+------------------------------------------------------------------+
//| MeridianBridge.mq5                                               |
//| Ponte Meridian -> MetaTrader 5. Executa os sinais dos robôs.     |
//+------------------------------------------------------------------+
#property copyright "Meridian"
#property version   "1.00"
#property description "Executa no MT5 as ordens enviadas pelo Meridian (TradePilot AI)"

#include <Trade\\Trade.mqh>

input string InpEndpoint     = "__ENDPOINT__";  // URL da fila (já inclui o token)
input string InpSymbolSuffix = "";              // Sufixo dos símbolos no broker (ex.: .a)
input int    InpPollSeconds  = 20;              // Consultar a fila a cada N segundos
input bool   InpDemoOnly     = true;            // Só executar em conta demo
input bool   InpVerbose      = true;            // Escrever no diário

CTrade g_trade;
string g_results = "";
string g_spreads = "";
string g_tickets = "";
double g_balance = 0.0;
double g_equity  = 0.0;

string Q(const string value)
{
   return "\\"" + value + "\\"";
}

string JText(const string value)
{
   string text = value;
   StringReplace(text, "\\"", "'");
   StringReplace(text, "\\n", " ");
   return text;
}

string JNum(const double value, const int digits)
{
   string text = DoubleToString(value, digits);
   StringReplace(text, ",", ".");
   return text;
}

int Http(const string method, const string url, const string payload, string &response)
{
   char data[];
   int size = 0;
   if (StringLen(payload) > 0)
   {
      size = StringToCharArray(payload, data, 0, WHOLE_ARRAY, CP_UTF8) - 1;
      if (size < 0) size = 0;
   }
   char result[];
   string headers = "";
   if (method == "POST") headers = "Content-Type: application/json\\r\\n";
   string result_headers;
   ResetLastError();
   int code = WebRequest(method, url, headers, 15000, data, size, result, result_headers);
   if (code == -1)
   {
      Print("Meridian: WebRequest falhou (", GetLastError(), "). Permite o URL em Ferramentas > Opções > Expert Advisors.");
      response = "";
      return -1;
   }
   response = CharArrayToString(result, 0, WHOLE_ARRAY, CP_UTF8);
   return code;
}

string ResolveSymbol(const string base)
{
   if (SymbolSelect(base, true)) return base;
   if (StringLen(InpSymbolSuffix) > 0)
   {
      string withSuffix = base + InpSymbolSuffix;
      if (SymbolSelect(withSuffix, true)) return withSuffix;
   }
   return "";
}

void Report(const string id, const string status, const long ticket, const double volume, const double price,
            const double sl, const double tp, const int spreadPoints, const string message)
{
   if (StringLen(g_results) > 0) g_results += ",";
   g_results += "{" + Q("id") + ":" + Q(id)
      + "," + Q("status") + ":" + Q(status)
      + "," + Q("ticket") + ":" + IntegerToString(ticket)
      + "," + Q("volume") + ":" + JNum(volume, 2)
      + "," + Q("price") + ":" + JNum(price, 5)
      + "," + Q("sl") + ":" + JNum(sl, 5)
      + "," + Q("tp") + ":" + JNum(tp, 5)
      + "," + Q("spread_points") + ":" + IntegerToString(spreadPoints)
      + "," + Q("message") + ":" + Q(JText(message)) + "}";
   if (InpVerbose) Print("Meridian: ", id, " -> ", status, " ", message);
}

void ExecuteOrder(string &fields[])
{
   string id      = fields[0];
   string symbol  = ResolveSymbol(fields[1]);
   string side    = fields[2];
   double sl      = StringToDouble(fields[3]);
   double tp      = StringToDouble(fields[4]);
   double rr      = StringToDouble(fields[5]);
   double riskPct = StringToDouble(fields[6]);
   double fixed   = StringToDouble(fields[7]);
   double maxLot  = StringToDouble(fields[8]);
   int maxSpread  = (int)StringToInteger(fields[9]);
   int deviation  = (int)StringToInteger(fields[10]);
   long magic     = (long)StringToInteger(fields[11]);
   string mode    = fields[12];
   bool adjust    = (fields[13] == "1");

   if (symbol == "")
   {
      Report(id, "rejected", 0, 0, 0, 0, 0, 0, "símbolo " + fields[1] + " não existe no broker");
      return;
   }

   long tradeMode = AccountInfoInteger(ACCOUNT_TRADE_MODE);
   bool isDemo = (tradeMode == ACCOUNT_TRADE_MODE_DEMO);
   if (InpDemoOnly && !isDemo)
   {
      Report(id, "rejected", 0, 0, 0, 0, 0, 0, "o EA está limitado a conta demo");
      return;
   }
   if (mode == "demo" && !isDemo)
   {
      Report(id, "rejected", 0, 0, 0, 0, 0, 0, "a app espera conta demo, o terminal é real");
      return;
   }

   double point = SymbolInfoDouble(symbol, SYMBOL_POINT);
   double ask   = SymbolInfoDouble(symbol, SYMBOL_ASK);
   double bid   = SymbolInfoDouble(symbol, SYMBOL_BID);
   if (point <= 0.0 || ask <= 0.0 || bid <= 0.0)
   {
      Report(id, "rejected", 0, 0, 0, 0, 0, 0, "sem cotação para " + symbol);
      return;
   }

   int spreadPoints = (int)MathRound((ask - bid) / point);
   if (adjust && spreadPoints > maxSpread)
   {
      Report(id, "waiting", 0, 0, 0, 0, 0, spreadPoints,
             "spread " + IntegerToString(spreadPoints) + " pts (máx " + IntegerToString(maxSpread) + ")");
      return;
   }

   bool isLong = (side == "long");
   double entry = isLong ? ask : bid;
   if (sl <= 0.0 || (isLong && sl >= bid) || (!isLong && sl <= ask))
   {
      Report(id, "rejected", 0, 0, 0, 0, 0, spreadPoints, "stop inválido para o preço atual");
      return;
   }

   // O MetaTrader recusa stops mais perto do preço do que o stopsLevel do símbolo
   // (erro 10016 "Invalid stops"): antes de abrir, os níveis são afastados o mínimo
   // necessário e arredondados aos dígitos do par.
   int stopsLevel  = (int)SymbolInfoInteger(symbol, SYMBOL_TRADE_STOPS_LEVEL);
   int freezeLevel = (int)SymbolInfoInteger(symbol, SYMBOL_TRADE_FREEZE_LEVEL);
   int minPoints = MathMax(stopsLevel, freezeLevel);
   double minDistance = (minPoints > 0 ? minPoints * 1.2 : 10.0) * point;
   int digits = (int)SymbolInfoInteger(symbol, SYMBOL_DIGITS);

   if (isLong && sl > bid - minDistance) sl = bid - minDistance;
   if (!isLong && sl < ask + minDistance) sl = ask + minDistance;
   sl = NormalizeDouble(sl, digits);

   double stopDistance = MathAbs(entry - sl);
   double takePrice = tp;
   if (adjust || tp <= 0.0) takePrice = isLong ? entry + stopDistance * rr : entry - stopDistance * rr;
   if (isLong && takePrice < ask + minDistance) takePrice = ask + minDistance;
   if (!isLong && takePrice > bid - minDistance) takePrice = bid - minDistance;
   takePrice = NormalizeDouble(takePrice, digits);

   double tickSize = SymbolInfoDouble(symbol, SYMBOL_TRADE_TICK_SIZE);
   double tickValue = SymbolInfoDouble(symbol, SYMBOL_TRADE_TICK_VALUE_LOSS);
   if (tickValue <= 0.0) tickValue = SymbolInfoDouble(symbol, SYMBOL_TRADE_TICK_VALUE);
   if (tickSize <= 0.0 || tickValue <= 0.0)
   {
      Report(id, "rejected", 0, 0, 0, 0, 0, spreadPoints, "símbolo sem tick value utilizável");
      return;
   }

   double balance = g_balance > 0.0 ? g_balance : AccountInfoDouble(ACCOUNT_BALANCE);
   double volume = fixed;
   if (volume <= 0.0)
   {
      double riskMoney = balance * riskPct / 100.0;
      volume = riskMoney / ((stopDistance / tickSize) * tickValue);
   }

   double step   = SymbolInfoDouble(symbol, SYMBOL_VOLUME_STEP);
   double minLot = SymbolInfoDouble(symbol, SYMBOL_VOLUME_MIN);
   double maxBroker = SymbolInfoDouble(symbol, SYMBOL_VOLUME_MAX);
   if (step > 0.0) volume = MathFloor(volume / step) * step;
   if (maxLot > 0.0) maxBroker = MathMin(maxBroker, maxLot);
   if (volume > maxBroker) volume = maxBroker;
   volume = NormalizeDouble(volume, 2);
   if (volume < minLot)
   {
      Report(id, "rejected", 0, 0, 0, 0, 0, spreadPoints, "volume abaixo do mínimo do broker (risco demasiado baixo)");
      return;
   }

   g_trade.SetExpertMagicNumber(magic);
   g_trade.SetDeviationInPoints(deviation);
   bool ok = g_trade.PositionOpen(symbol, isLong ? ORDER_TYPE_BUY : ORDER_TYPE_SELL, volume, entry, sl, takePrice, "Meridian");
   if (ok)
   {
      Report(id, "filled", (long)g_trade.ResultOrder(), g_trade.ResultVolume(), g_trade.ResultPrice(), sl, takePrice, spreadPoints, "");
      return;
   }
   Report(id, "rejected", 0, volume, 0, sl, takePrice, spreadPoints,
          "erro " + IntegerToString((int)g_trade.ResultRetcode()) + " " + g_trade.ResultRetcodeDescription());
}

void ProcessQueue(const string payload)
{
   ushort lineSep = StringGetCharacter("\\n", 0);
   ushort fieldSep = StringGetCharacter("|", 0);
   string lines[];
   int total = StringSplit(payload, lineSep, lines);
   for (int i = 0; i < total; i++)
   {
      string line = lines[i];
      StringTrimLeft(line);
      StringTrimRight(line);
      if (StringLen(line) == 0) continue;
      if (StringGetCharacter(line, 0) == '#') continue;
      string fields[];
      if (StringSplit(line, fieldSep, fields) < 14) continue;
      ExecuteOrder(fields);
   }
}

void CollectState()
{
   int positions = PositionsTotal();
   for (int i = 0; i < positions; i++)
   {
      ulong ticket = PositionGetTicket(i);
      if (ticket == 0) continue;
      if (StringLen(g_tickets) > 0) g_tickets += ",";
      g_tickets += IntegerToString((long)ticket);
   }

   int total = SymbolsTotal(true);
   int count = 0;
   for (int i = 0; i < total && count < 40; i++)
   {
      string name = SymbolName(i, true);
      double point = SymbolInfoDouble(name, SYMBOL_POINT);
      if (point <= 0.0) continue;
      double ask = SymbolInfoDouble(name, SYMBOL_ASK);
      double bid = SymbolInfoDouble(name, SYMBOL_BID);
      int points = (int)MathRound((ask - bid) / point);
      if (StringLen(g_spreads) > 0) g_spreads += ",";
      g_spreads += Q(name) + ":" + IntegerToString(points);
      count++;
   }
}

void SendReport()
{
   string body = "{";
   body += Q("login") + ":" + IntegerToString((long)AccountInfoInteger(ACCOUNT_LOGIN)) + ",";
   body += Q("server") + ":" + Q(JText(AccountInfoString(ACCOUNT_SERVER))) + ",";
   body += Q("currency") + ":" + Q(JText(AccountInfoString(ACCOUNT_CURRENCY))) + ",";
   body += Q("balance") + ":" + JNum(g_balance, 2) + ",";
   body += Q("equity") + ":" + JNum(g_equity, 2) + ",";
   body += Q("mode") + ":" + Q(AccountInfoInteger(ACCOUNT_TRADE_MODE) == ACCOUNT_TRADE_MODE_DEMO ? "demo" : "real") + ",";
   body += Q("spreads") + ":{" + g_spreads + "},";
   body += Q("open_tickets") + ":[" + g_tickets + "],";
   body += Q("results") + ":[" + g_results + "]";
   body += "}";
   string response = "";
   Http("POST", InpEndpoint, body, response);
}

void Poll()
{
   g_results = "";
   g_spreads = "";
   g_tickets = "";
   g_balance = AccountInfoDouble(ACCOUNT_BALANCE);
   g_equity  = AccountInfoDouble(ACCOUNT_EQUITY);

   string response = "";
   int code = Http("GET", InpEndpoint, "", response);
   if (code == 200 && StringLen(response) > 0) ProcessQueue(response);
   CollectState();
   SendReport();
}

int OnInit()
{
   EventSetTimer(MathMax(5, InpPollSeconds));
   Print("Meridian: ponte iniciada. Endpoint configurado, intervalo ", InpPollSeconds, "s.");
   Poll();
   return(INIT_SUCCEEDED);
}

void OnDeinit(const int reason)
{
   EventKillTimer();
}

void OnTimer()
{
   Poll();
}

void OnTick()
{
}
`;

export function mountEa(endpoint) {
  return EA_SOURCE.replace("__ENDPOINT__", endpoint);
}