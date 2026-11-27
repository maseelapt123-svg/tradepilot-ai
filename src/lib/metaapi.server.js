import { secrets } from "base44:runtime";
import { MAX_STOP_WIDEN, MT_MAX_PER_SYMBOL, loadMtAccount, mtDayKey, parseSpecs } from "@/lib/mt-bridge.server";
import { getMarket } from "@/lib/markets";

/**
 * Ponte MetaTrader através da MetaAPI (metaapi.cloud).
 * A conta corre na nuvem da MetaAPI, por isso não é preciso EA nem terminal ligado.
 * A chave METAAPI_TOKEN vive nos Secrets da app e nunca sai do servidor.
 */

const PROVISIONING = "https://mt-provisioning-api-v1.agiliumtrade.agiliumtrade.ai";
// Todas as ordens em fila são enviadas de cada vez: com um limite baixo as entradas
// mais antigas ficavam pendentes até expirarem e nunca chegavam ao MT5.
const MAX_ORDERS_PER_RUN = 20;

export function metaApiReady() {
  return Boolean(secrets.get("METAAPI_TOKEN"));
}

function apiToken() {
  const value = secrets.get("METAAPI_TOKEN");
  if (!value) {
    throw Object.assign(new Error("Falta a chave METAAPI_TOKEN nos Secrets da app"), { status: 400 });
  }
  return value;
}

function clientUrl(region, accountId, path) {
  return `https://mt-client-api-v1.${region || "new-york"}.agiliumtrade.ai/users/current/accounts/${accountId}/${path}`;
}

async function call(url, { method = "GET", body } = {}) {
  const headers = { "auth-token": apiToken(), accept: "application/json" };
  if (body) {
    headers["content-type"] = "application/json";
    headers["transaction-id"] = (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}`).replace(/-/g, "");
  }

  const response = await fetch(url, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }

  if (response.status === 202) {
    throw Object.assign(
      new Error(data?.message ?? "A MetaAPI está a preparar a conta, tenta outra vez em 60 segundos"),
      { status: 409 },
    );
  }
  if (!response.ok) {
    throw Object.assign(new Error(data?.message ?? `A MetaAPI respondeu ${response.status}`), {
      status: response.status,
    });
  }
  return data;
}

export function createCloudAccount({ platform, login, password, server, name, magic }) {
  return call(`${PROVISIONING}/users/current/accounts`, {
    method: "POST",
    body: { login, password, server, name, platform, magic, keywords: [name] },
  });
}

export function deployCloudAccount(accountId) {
  return call(`${PROVISIONING}/users/current/accounts/${accountId}/deploy`, { method: "POST" });
}

export function undeployCloudAccount(accountId) {
  return call(`${PROVISIONING}/users/current/accounts/${accountId}/undeploy`, { method: "POST" });
}

/**
 * Depois de trocar login, servidor ou password, a MetaAPI só volta a autenticar no
 * broker se a conta for retirada e publicada outra vez. Ficamos a aguardar o estado.
 */
export async function reconnectCloudAccount(accountId) {
  await undeployCloudAccount(accountId).catch(() => null);
  await new Promise((resolve) => setTimeout(resolve, 1200));
  await deployCloudAccount(accountId);

  let last = null;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 4000));
    last = await readCloudAccount(accountId).catch(() => last);
    if (last?.connectionStatus === "CONNECTED") return last;
  }
  return last;
}

export function readCloudAccount(accountId) {
  return call(`${PROVISIONING}/users/current/accounts/${accountId}`);
}

export function removeCloudAccount(accountId) {
  return call(`${PROVISIONING}/users/current/accounts/${accountId}`, { method: "DELETE" });
}

/** Procura no espaço do token uma conta já criada com este login. */
export async function findCloudAccount(login) {
  const list = await call(`${PROVISIONING}/users/current/accounts`);
  const match = (Array.isArray(list) ? list : []).find((item) => String(item.login) === String(login));
  if (!match) return null;
  return {
    id: match._id ?? match.id,
    region: match.region ?? "",
    state: match.state ?? "",
    connectionStatus: match.connectionStatus ?? "",
    server: match.server ?? "",
  };
}

/** Atualiza login, password e servidor de uma conta existente, para a MetaAPI voltar a tentar a ligação. */
export function updateCloudAccountCredentials(accountId, { login, password, server }) {
  const body = { password };
  if (login) body.login = String(login);
  if (server) body.server = server;
  return call(`${PROVISIONING}/users/current/accounts/${accountId}`, { method: "PUT", body });
}

export function readAccountInfo(region, accountId) {
  return call(clientUrl(region, accountId, "account-information"));
}

export function readPositions(region, accountId) {
  return call(clientUrl(region, accountId, "positions"));
}

export function readSymbolSpecification(region, accountId, symbol) {
  return call(clientUrl(region, accountId, `symbols/${encodeURIComponent(symbol)}/specification`));
}

export function readSymbolPrice(region, accountId, symbol) {
  return call(clientUrl(region, accountId, `symbols/${encodeURIComponent(symbol)}/current-price`));
}

/** Lista de símbolos do broker, guardada uns minutos por conta. */
const SYMBOL_TTL = 5 * 60 * 1000;
const symbolCache = new Map();

export async function readSymbols(region, accountId) {
  const cached = symbolCache.get(accountId);
  if (cached && Date.now() - cached.at < SYMBOL_TTL) return cached.list;

  const list = await call(clientUrl(region, accountId, "symbols")).catch(() => []);
  const names = Array.isArray(list) ? list.filter((name) => typeof name === "string") : [];
  symbolCache.set(accountId, { at: Date.now(), list: names });
  return names;
}

function normalizeSymbol(value) {
  return String(value ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

// O mesmo instrumento tem nomes diferentes em cada broker: ouro é XAUUSD ou GOLD,
// o índice alemão é GER40, DE40 ou DAX40, a prata é XAGUSD ou SILVER.
const SYMBOL_ALIASES = {
  XAUUSD: ["GOLD", "XAU"],
  XAGUSD: ["SILVER", "XAG"],
  XPTUSD: ["PLATINUM", "XPT"],
  XPDUSD: ["PALLADIUM", "XPD"],
  US500: ["SPX500", "SP500", "SPX"],
  US100: ["NAS100", "USTEC", "NDX100"],
  US30: ["DJ30", "DOW30", "WS30"],
  US2000: ["RUSSELL2000", "RUT"],
  GER40: ["DE40", "DAX40", "GER30", "DAX30", "DE30"],
  UK100: ["FTSE100", "GB100"],
  EU50: ["STOXX50", "ESX50"],
  FRA40: ["CAC40", "FR40"],
  ES35: ["ESP35", "IBEX35"],
  JP225: ["JPN225", "NIKKEI"],
  HK50: ["HSI", "HKG33"],
  AU200: ["AUS200", "ASX200"],
  KR200: ["KOSPI"],
  BTCUSD: ["BTC"],
  ETHUSD: ["ETH"],
  SOLUSD: ["SOL"],
  XRPUSD: ["XRP"],
  BNBUSD: ["BNB"],
  DOGEUSD: ["DOGE", "DOG"],
  ADAUSD: ["ADA"],
  AVAXUSD: ["AVAX", "AVA"],
  LINKUSD: ["LINK", "LNK"],
  LTCUSD: ["LTC"],
  DOTUSD: ["DOT"],
  BCHUSD: ["BCH"],
  ATOMUSD: ["ATOM", "ATM"],
  NEARUSD: ["NEAR", "NER"],
  APTUSD: ["APT"],
};

/**
 * Encontra o nome que o broker usa para o par. Muitos brokers põem prefixos ou
 * sufixos (EURUSD.a, EURUSDm, mEURUSD, US500.cash) e o nome do sinal não existe
 * tal e qual — sem isto a ordem é recusada por símbolo inexistente.
 * Devolve null quando o broker não tem nada parecido.
 */
export async function resolveSymbol(region, accountId, symbol) {
  const names = await readSymbols(region, accountId);
  if (!names.length) return symbol;

  const exact = names.find((name) => name === symbol) ?? names.find((name) => normalizeSymbol(name) === normalizeSymbol(symbol));
  if (exact) return exact;

  const wanted = String(symbol).toUpperCase();
  const normWanted = normalizeSymbol(wanted);
  const bases = [normWanted, ...(SYMBOL_ALIASES[wanted] ?? []).map(normalizeSymbol)];
  // A moeda de cotação evita trocar ADAUSD por ADAJPY.
  const quote = normWanted.match(/(USD|EUR|JPY|GBP|CHF|AUD|CAD|NZD)$/)?.[0] ?? "";

  for (const base of bases) {
    const matches = names.filter((name) => {
      const norm = normalizeSymbol(name);
      return norm.startsWith(base) || norm.endsWith(base);
    });
    if (matches.length) {
      // Preferir a mesma moeda de cotação, depois o nome mais próximo (NAS100 antes de NAS100ft).
      matches.sort((a, b) => {
        const na = normalizeSymbol(a);
        const nb = normalizeSymbol(b);
        const qa = quote && na.endsWith(quote) ? 0 : 1;
        const qb = quote && nb.endsWith(quote) ? 0 : 1;
        return qa - qb || na.length - nb.length || a.localeCompare(b);
      });
      return matches[0];
    }
  }
  return null;
}

export function sendTrade(region, accountId, trade) {
  return call(clientUrl(region, accountId, "trade"), { method: "POST", body: trade });
}

function decimalsOf(step) {
  const text = String(step);
  return text.includes(".") ? text.split(".")[1].length : 0;
}

// Teto absoluto de risco por entrada, sobre o capital da conta.
const MAX_RISK_PCT = 2;
// Índices: o lote mínimo do broker costuma ficar acima dos 2% em contas pequenas,
// por isso aí o mínimo é aceite — mas nunca acima deste teto.
const INDEX_MAX_RISK_PCT = 4;
// Teto de risco agregado: a soma do que todas as posições abertas arriscam até aos
// seus stops. Com lote fixo de 0,01 em muitos pares, cada entrada parecia pequena
// mas o conjunto chegava a arriscar metade da conta de uma só vez. O lote mínimo do
// broker obriga cada posição a arriscar ~1% numa conta pequena, por isso 6% só
// deixava três posições abertas: o teto enchia e a conta deixava de receber entradas
// durante dias, porque as posições antigas não fechavam.
const MAX_TOTAL_RISK_PCT = 20;
/** Arredonda sempre para baixo, ao passo do broker: nunca subir o lote. */
function stepDown(value, spec) {
  const step = Number(spec?.volumeStep) || 0.01;
  const min = Number(spec?.minVolume) || step;
  const max = Number(spec?.maxVolume) || 100;
  const stepped = Math.floor(Number(value) / step + 1e-9) * step;
  return {
    volume: Number(Math.min(stepped, max).toFixed(Math.max(2, decimalsOf(step)))),
    min,
  };
}

/** Dígitos de cotação do símbolo: o broker pode não devolver `digits`. */
function priceDigits(spec) {
  const digits = Number(spec?.digits);
  if (Number.isFinite(digits) && digits >= 0) return digits;
  const tick = Number(spec?.tickSize);
  if (tick > 0) return Math.max(0, Math.round(-Math.log10(tick)));
  return 5;
}

/**
 * «Invalid stops»: o MetaTrader recusa a ordem quando o stop ou o alvo ficam mais
 * perto do preço do que o stopsLevel do símbolo, quando vão do lado errado do preço
 * ou quando trazem mais decimais do que o par. Antes de enviar, cada nível é afastado
 * o mínimo necessário e arredondado aos dígitos do broker.
 * Devolve { sl, tp, adjusted } ou { reason }.
 */
export function adaptStops(order, spec, price, widen = 1) {
  const bid = Number(price?.bid);
  const ask = Number(price?.ask);
  if (!(bid > 0) || !(ask > 0)) return { reason: "o broker não devolveu preço atual" };

  const long = order.side === "long";
  const digits = priceDigits(spec);
  const point = Number(spec?.tickSize) > 0 ? Number(spec.tickSize) : 10 ** -digits;
  const level = Math.max(Number(spec?.stopsLevel) || 0, Number(spec?.freezeLevel) || 0);
  // Sem stopsLevel no símbolo fica um pip de folga: stops colados ao preço são recusados.
  // O spread ao vivo também conta: um stop dentro do spread é recusado como inválido.
  const spread = Math.abs(ask - bid);
  const minDistance = Math.max((level > 0 ? level * 1.2 : 10) * point, spread * 2) * widen;
  const round = (value) => Number(value.toFixed(digits));

  let sl = Number(order.sl) || 0;
  let tp = Number(order.tp) || 0;
  let adjusted = false;

  // Distância de risco do sinal: do preço de entrada até ao stop. O sinal vem de
  // outra fonte de cotações e tem alguns minutos, por isso o preço do broker pode
  // já ter passado o stop ou o alvo. Nesse caso os níveis são reancorados ao preço
  // atual com a mesma distância de risco e o mesmo R:R, em vez de recusar a ordem.
  const hint = Number(order.entry_hint) || 0;
  const rr = Number(order.rr) > 0 ? Number(order.rr) : 1.5;
  const risk = Math.max(Math.abs((hint > 0 ? hint : sl || bid) - sl), minDistance);

  const slPassed = sl <= 0 || (long ? sl >= bid : sl <= ask);
  if (slPassed) {
    sl = round(long ? bid - risk : ask + risk);
    adjusted = true;
  } else {
    const limit = long ? bid - minDistance : ask + minDistance;
    const next = round(long ? Math.min(sl, limit) : Math.max(sl, limit));
    if (next !== round(sl)) adjusted = true;
    sl = next;
  }

  const tpPassed = tp <= 0 || (long ? tp <= ask : tp >= bid);
  if (tpPassed) {
    tp = round(long ? ask + risk * rr : bid - risk * rr);
    adjusted = true;
  } else {
    const limit = long ? ask + minDistance : bid - minDistance;
    const next = round(long ? Math.max(tp, limit) : Math.min(tp, limit));
    if (next !== round(tp)) adjusted = true;
    tp = next;
  }

  return { sl, tp, adjusted };
}

/**
 * Lote a partir do risco: valor de um tick × ticks até ao stop. Quando o broker
 * não devolve tick value, cai para o tamanho do contrato.
 *
 * O teto de 2% é absoluto: se o mínimo do broker já arrisca mais do que isso a ordem
 * é recusada. Nos índices o mínimo do broker é aceite até 4% (JPN225ft, FRA40), porque
 * abaixo disso o lote mínimo não existe e o robô nunca entrava no índice.
 * Devolve { volume } ou { reason }.
 */
function volumeFor(account, order, spec, price, indexLike = false) {
  const equity = Number(account.equity ?? account.balance) || 0;
  const entry = Number(order.side === "long" ? price?.ask : price?.bid);
  const distance = Math.abs(entry - Number(order.sl));
  if (!(equity > 0) || !(distance > 0) || !Number.isFinite(entry)) {
    return { reason: "sem preço ou stop para calcular o lote" };
  }

  const tickSize = Number(spec?.tickSize) || 0;
  const tickValue = Number(price?.lossTickValue ?? price?.profitTickValue) || 0;
  const contractSize = Number(spec?.contractSize) || 0;
  // Perda, em moeda da conta, de 1 lote até ao stop.
  const perLot =
    tickSize > 0 && tickValue > 0
      ? (distance / tickSize) * tickValue
      : contractSize > 0
        ? distance * contractSize
        : 0;
  if (!(perLot > 0)) return { reason: "o broker não devolveu o valor do tick" };

  const ceiling = indexLike ? INDEX_MAX_RISK_PCT : MAX_RISK_PCT;
  // Lote máximo que respeita o teto sobre o capital.
  const capVolume = (equity * ceiling) / 100 / perLot;
  const riskPct = Math.min(Number(account.risk_per_trade ?? 1), MAX_RISK_PCT);
  const wanted =
    account.lot_mode === "fixed"
      ? Math.min(Number(account.fixed_lot) || Number(spec?.minVolume) || 0.01, capVolume)
      : (equity * riskPct) / 100 / perLot;

  const minLot = Number(spec?.minVolume) || 0;
  const { volume } = stepDown(Math.min(wanted, capVolume, Number(account.max_lot) || wanted), spec);
  if (volume > 0 && volume >= minLot) return { volume };

  // O lote calculado ficou abaixo do mínimo do broker. Se o próprio mínimo ainda cabe no
  // teto, entra o mínimo com o stop original.
  const room = (equity * ceiling) / 100;
  if (minLot > 0 && minLot * perLot <= room) return { volume: Number(minLot.toFixed(2)) };

  // Não há lote abaixo do mínimo: aqui o risco passa a ser controlado pelo stop. O stop é
  // afastado até o lote mínimo caber no teto e o alvo acompanha na mesma proporção, para o
  // R:R não se perder. Sem isto, um terço das entradas (XAGUSD, XPTUSD, BVSP, CHFJPY)
  // nunca chegava ao MT5. Um stop mais largo também apanha menos ruído.
  if (minLot > 0) {
    const perUnit = perLot / distance;
    const needed = room / (minLot * perUnit);
    const factor = needed / distance;
    if (factor <= MAX_STOP_WIDEN) {
      const long = order.side === "long";
      const digits = priceDigits(spec);
      // O alvo fica ao R:R da ordem. Medir a distância do stop ao alvo somava 1R a
      // cada ordem alargada: um setup de 0,75R ia para o MT5 a 1,75R.
      const target = Number(order.rr) > 0 ? Number(order.rr) : 1.5;
      return {
        volume: Number(minLot.toFixed(2)),
        sl: Number((long ? entry - needed : entry + needed).toFixed(digits)),
        tp: Number((long ? entry + needed * target : entry - needed * target).toFixed(digits)),
        widened: Number(factor.toFixed(2)),
      };
    }
  }

  return {
    reason: `lote mínimo do broker (${minLot}) precisaria de um stop ${((minLot * perLot) / room).toFixed(1)}× mais largo`,
  };
}

/** Envia para a nuvem as ordens em fila que os robôs criaram. */
export async function dispatchCloudOrders(sdk, account) {
  if (!account || account.connection !== "metaapi" || !account.metaapi_account_id) return { sent: 0, failed: 0 };
  if (!account.enabled || !account.auto_send) return { sent: 0, failed: 0 };
  if (account.metaapi_status && account.metaapi_status !== "CONNECTED") return { sent: 0, failed: 0 };

  const region = account.metaapi_region || "new-york";
  const accountId = account.metaapi_account_id;
  const mt4 = account.metaapi_platform === "mt4";

  const [info, positions] = await Promise.all([
    readAccountInfo(region, accountId),
    readPositions(region, accountId),
  ]);
  const equity = Number(info?.equity ?? account.equity) || 0;
  // Várias entradas no mesmo par são permitidas até ao limite; conta-se o que já está aberto.
  const openSymbols = new Map();
  (positions ?? []).forEach((position) => {
    openSymbols.set(position.symbol, (openSymbols.get(position.symbol) ?? 0) + 1);
  });

  const pending = await sdk.entities.MtOrder.filter({
    status: "pending",
    created_by_id: account.created_by_id,
  });
  const now = Date.now();
  const isExpired = (order) => order.expires_at && new Date(order.expires_at).getTime() <= now;
  // Uma ordem pendente que expirou sem ser enviada continuava «na fila» para sempre e
  // ocupava lugar nos limites do par e da conta: novos sinais no mesmo par ficavam de fora.
  const expired = pending.filter(isExpired);
  if (expired.length) {
    await Promise.all(
      expired.map((order) =>
        sdk.entities.MtOrder
          .update(order.id, { status: "expired", message: "expirou antes do envio" })
          .catch(() => null),
      ),
    );
  }
  const queue = pending.filter((order) => !isExpired(order)).slice(0, MAX_ORDERS_PER_RUN);

  // O que já se sabe do broker fica guardado na conta: símbolos que não existem e o
  // lote mínimo de cada um. É com isto que a fila evita ordens que nunca passariam.
  const blocked = new Set(account.unavailable_symbols ?? []);
  const specs = parseSpecs(account.symbol_specs_json);
  let cacheDirty = false;

  // Risco já em aberto: conta-se o que está realmente aberto na conta, ou seja as
  // posições que a nuvem devolve. Contar só as ordens que a app enviou deixava de fora
  // as posições abertas à mão ou antes do registo, e uma ordem fechada continuava a
  // ocupar o teto para sempre — era isso que impedia qualquer entrada nova.
  const riskOf = (pct) => (equity * Math.min(Math.max(Number(pct) || 0, 0), MAX_RISK_PCT)) / 100;
  const perTradeRisk = riskOf(account.risk_per_trade ?? 1);
  let totalRisk;
  if (Array.isArray(positions)) {
    totalRisk = positions.length * perTradeRisk;
  } else {
    const filled = await sdk.entities.MtOrder.filter({
      status: "filled",
      created_by_id: account.created_by_id,
    });
    totalRisk = filled.reduce((sum, order) => sum + riskOf(order.risk_percent), 0);
  }
  const riskCap = (equity * MAX_TOTAL_RISK_PCT) / 100;

  let sent = 0;
  let failed = 0;
  let skipped = 0;

  for (const order of queue) {
    try {
      // O par pode existir no broker com outro nome (sufixo/prefixo).
      const brokerSymbol = await resolveSymbol(region, accountId, order.symbol).catch(() => order.symbol);
      if (!brokerSymbol) {
        blocked.add(order.symbol);
        cacheDirty = true;
        await sdk.entities.MtOrder.update(order.id, {
          status: "rejected",
          message: `${order.symbol} não existe neste broker`,
        });
        failed += 1;
        continue;
      }

      const openOnSymbol = openSymbols.get(brokerSymbol) ?? 0;
      if (openOnSymbol >= MT_MAX_PER_SYMBOL) {
        await sdk.entities.MtOrder.update(order.id, {
          status: "rejected",
          message: `${brokerSymbol} já tem ${openOnSymbol} posições na conta`,
        });
        failed += 1;
        continue;
      }

      const spec = await readSymbolSpecification(region, accountId, brokerSymbol);
      specs[order.symbol] = {
        minVolume: Number(spec?.minVolume) || 0,
        contractSize: Number(spec?.contractSize) || 0,
        tickSize: Number(spec?.tickSize) || 0,
      };
      cacheDirty = true;
      let price = await readSymbolPrice(region, accountId, brokerSymbol);
      // O stop e o alvo vêm do sinal; o broker só aceita os que respeitam o stopsLevel
      // e os dígitos do par, por isso são encaixados no preço real antes de enviar.
      let stops = adaptStops(order, spec, price);
      if (stops.reason) {
        await sdk.entities.MtOrder.update(order.id, {
          status: "rejected",
          message: `não enviada: ${stops.reason}`.slice(0, 160),
        });
        failed += 1;
        continue;
      }

      // O sinal tem minutos: se o preço já correu metade do risco a favor, o alvo fica
      // colado e o stop longe. Entrar aqui é comprar o topo — não se persegue.
      const hint = Number(order.entry_hint) || 0;
      const nowPrice = Number(order.side === "long" ? price?.ask : price?.bid);
      const hintRisk = Math.abs(hint - Number(order.sl));
      const drift = hint > 0 ? (order.side === "long" ? nowPrice - hint : hint - nowPrice) : 0;
      if (hintRisk > 0 && drift > hintRisk * 0.5) {
        await sdk.entities.MtOrder.update(order.id, {
          status: "cancelled",
          message: "não enviada: o preço já correu a favor do sinal (entrada atrasada)",
        });
        skipped += 1;
        continue;
      }

      const indexLike = getMarket(order.symbol)?.market === "indices";
      // O lote sai do stop já adaptado, senão o risco real ficava diferente do calculado.
      const sizeFor = (adapted, reference) =>
        volumeFor({ ...account, equity }, { ...order, sl: adapted.sl }, spec, reference, indexLike);
      const tradeFor = (adapted, volume) => {
        const trade = {
          actionType: order.side === "long" ? "ORDER_TYPE_BUY" : "ORDER_TYPE_SELL",
          symbol: brokerSymbol,
          volume,
          stopLoss: adapted.sl ?? undefined,
          takeProfit: adapted.tp ?? undefined,
          // A MT4 só aceita comentários em latin1: travessões e sinais exóticos são removidos.
          comment: String(order.strategy ?? "Meridian")
            .replace(/[^\x20-\x7E\xA0-\xFF]/g, "")
            .trim()
            .slice(0, 26),
          magic: Number(account.magic) || 730045,
          slippage: Number(account.deviation_points) || 20,
        };
        // A MT4 recusa o clientId; a posição é depois casada pelo ticket devolvido.
        if (!mt4) trade.clientId = order.id;
        return trade;
      };
      const acceptedOf = (value) => {
        // MT5 devolve TRADE_RETCODE_DONE; a MT4 devolve ERR_NO_ERROR.
        const code = String(value?.stringCode ?? "");
        return code.includes("DONE") || code === "ERR_NO_ERROR" || Boolean(value?.orderId);
      };

      let sized = sizeFor(stops, price);
      let volume = sized.volume;
      // O lote mínimo obrigou a afastar o stop: a ordem segue com os níveis ajustados.
      if (volume && sized.sl) stops = { ...stops, sl: sized.sl, tp: sized.tp, adjusted: true };
      if (!volume) {
        // O lote mínimo acima do teto não é uma falha de envio: a ordem não pode ser
        // executada com o capital da conta e fica registada como ignorada.
        const tooBig = /lote mínimo/.test(String(sized.reason ?? ""));
        await sdk.entities.MtOrder.update(order.id, {
          status: tooBig ? "cancelled" : "rejected",
          message: `não enviada: ${sized.reason}`.slice(0, 160),
        });
        if (tooBig) skipped += 1;
        else failed += 1;
        continue;
      }

      // Risco do conjunto: uma entrada nova só passa se a soma do risco em aberto
      // continuar dentro do teto. É isto que impede vinte posições a arriscar a conta.
      const orderRisk = perTradeRisk;
      if (riskCap > 0 && totalRisk + orderRisk > riskCap) {
        await sdk.entities.MtOrder.update(order.id, {
          status: "cancelled",
          message: `não enviada: risco em aberto chegaria a ${(((totalRisk + orderRisk) / equity) * 100).toFixed(0)}% (máx. ${MAX_TOTAL_RISK_PCT}%)`.slice(
            0,
            160,
          ),
        });
        skipped += 1;
        continue;
      }

      let result = await sendTrade(region, accountId, tradeFor(stops, volume));
      let accepted = acceptedOf(result);

      // O preço mexe entre a leitura e a execução e o broker recusa os níveis. Nesse
      // caso os stops são refeitos com a cotação atual e mais folga, e tenta-se outra vez.
      // Cada tentativa afasta mais os níveis do preço: há brokers que não publicam o
      // stopsLevel do símbolo, e aí só uma folga maior passa a validação da MT4.
      for (const widen of [3, 12]) {
        if (accepted || !/stop/i.test(String(result?.message ?? ""))) break;
        const fresh = await readSymbolPrice(region, accountId, brokerSymbol).catch(() => price);
        const wider = adaptStops(order, spec, fresh, widen);
        const second = wider.reason ? { reason: wider.reason } : sizeFor(wider, fresh);
        if (!second.reason && second.volume) {
          const useStops = second.sl ? { ...wider, sl: second.sl, tp: second.tp } : wider;
          const retry = await sendTrade(region, accountId, tradeFor(useStops, second.volume));
          if (acceptedOf(retry)) {
            result = retry;
            accepted = true;
            stops = useStops;
            price = fresh;
            sized = second;
            volume = second.volume;
          }
        }
      }

      if (!accepted) {
        await sdk.entities.MtOrder.update(order.id, {
          status: "rejected",
          message: String(result?.message ?? result?.stringCode ?? "ordem recusada").slice(0, 160),
        });
        failed += 1;
        continue;
      }

      const entry = Number(order.side === "long" ? price?.ask : price?.bid);
      await sdk.entities.MtOrder.update(order.id, {
        status: "filled",
        ticket: Number(result?.orderId) || null,
        volume,
        filled_price: Number.isFinite(entry) && entry > 0 ? Number(entry.toFixed(6)) : null,
        sent_at: new Date().toISOString(),
        attempts: Number(order.attempts ?? 0) + 1,
        ...(stops.sl ? { sl: stops.sl } : {}),
        ...(stops.tp ? { tp: stops.tp } : {}),
        message: [
          brokerSymbol === order.symbol ? "executada na nuvem" : `executada na nuvem como ${brokerSymbol}`,
          stops.adjusted ? "stops ajustados ao broker" : "",
        ]
          .filter(Boolean)
          .join(" · "),
      });
      openSymbols.set(brokerSymbol, openOnSymbol + 1);
      totalRisk += orderRisk;
      sent += 1;
    } catch (error) {
      failed += 1;
      await sdk.entities.MtOrder.update(order.id, {
        status: "rejected",
        message: String(error?.message ?? "falha na MetaAPI").slice(0, 160),
      });
    }
  }

  if (cacheDirty) {
    await sdk.entities.MtAccount.update(account.id, {
      unavailable_symbols: [...blocked].slice(0, 200),
      symbol_specs_json: JSON.stringify(specs).slice(0, 8000),
    }).catch(() => null);
  }

  return { sent, failed, skipped };
}

/** Traz saldo, equity e estado das posições da conta na nuvem. */
export async function syncCloudAccount(sdk, account) {
  if (!account || account.connection !== "metaapi" || !account.metaapi_account_id) return account;

  const accountId = account.metaapi_account_id;
  const cloud = await readCloudAccount(accountId);
  const region = cloud?.region || account.metaapi_region || "new-york";
  const nowIso = new Date().toISOString();

  const patch = {
    metaapi_region: region,
    metaapi_status: cloud?.connectionStatus ?? "DESCONHECIDO",
    metaapi_last_sync: nowIso,
  };
  // O erro só desaparece quando a conta liga; assim o motivo fica visível na app.
  if (cloud?.connectionStatus === "CONNECTED") patch.metaapi_error = "";

  if (cloud?.connectionStatus === "CONNECTED") {
    const [info, positions] = await Promise.all([
      readAccountInfo(region, accountId),
      readPositions(region, accountId),
    ]);

    patch.balance = Number(info?.balance) || 0;
    patch.equity = Number(info?.equity) || 0;

    // O ponto de partida do dia é o capital com que o dia abriu, não o que os trades
    // fizeram. Um depósito mudava o saldo sem ser ganho: a conta aparecia a «+126%» e o
    // robô parava com o dia a render 3% no MT5. Quando o saldo salta assim, o ponto de
    // partida acompanha a diferença e só os trades contam para o objetivo do dia.
    const prevBalance = Number(account.balance) || 0;
    const nextBalance = Number(info?.balance) || 0;
    const prevStart = Number(account.day_start_balance) || 0;
    if (account.day_key !== mtDayKey()) {
      patch.day_key = mtDayKey();
      patch.day_start_balance = nextBalance || null;
    } else if (prevStart > 0 && prevBalance > 0 && nextBalance > 0) {
      const delta = nextBalance - prevBalance;
      if (Math.abs(delta) > prevBalance * 0.15) {
        patch.day_start_balance = Number((prevStart + delta).toFixed(2));
      }
    }
    if (info?.currency) patch.currency = String(info.currency).slice(0, 8);
    if (Number.isFinite(Number(info?.login))) patch.account_login = Number(info.login);
    if (info?.server) patch.broker_server = String(info.server).slice(0, 60);
    patch.last_seen_at = nowIso;

    const open = positions ?? [];
    const filled = await sdk.entities.MtOrder.filter({
      status: "filled",
      created_by_id: account.created_by_id,
    });

    for (const order of filled) {
      const match =
        open.find((position) => position.clientId === order.id) ??
        open.find((position) => String(position.id) === String(order.ticket));

      if (match) {
        if (String(match.id) !== String(order.ticket)) {
          await sdk.entities.MtOrder.update(order.id, {
            ticket: Number(match.id) || null,
            volume: Number(match.volume) || order.volume,
          });
        }
        continue;
      }

      await sdk.entities.MtOrder.update(order.id, {
        status: "closed",
        closed_at: nowIso,
        message: "fechada no MT5",
      });
    }
  }

  return sdk.entities.MtAccount.update(account.id, patch);
}

/** Sincroniza a conta e envia a fila — usado pelo ciclo dos robôs e pelo botão. */
export async function runCloudBridge(sdk) {
  const account = await loadMtAccount(sdk).catch(() => null);
  if (!account || account.connection !== "metaapi" || !account.metaapi_account_id) {
    return { skipped: "sem conta MetaAPI ligada" };
  }

  try {
    const synced = await syncCloudAccount(sdk, account);
    const result = await dispatchCloudOrders(sdk, synced);
    return { ...result, status: synced.metaapi_status };
  } catch (error) {
    const message = String(error?.message ?? "falha na ponte MetaAPI").slice(0, 200);
    await sdk.entities.MtAccount.update(account.id, { metaapi_error: message }).catch(() => null);
    return { error: message };
  }
}