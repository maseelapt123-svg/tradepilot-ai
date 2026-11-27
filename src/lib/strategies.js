export const STRATEGY_GROUPS = [
  {
    id: "smc",
    label: "Smart Money",
    icon: "brain",
    badge: "text-primary border-primary/30 bg-primary/10",
  },
  {
    id: "trend",
    label: "Tendência",
    icon: "trend",
    badge: "text-[hsl(var(--chart-3))] border-[hsl(var(--chart-3)/0.3)] bg-[hsl(var(--chart-3)/0.1)]",
  },
  {
    id: "breakout",
    label: "Rompimento",
    icon: "breakout",
    badge: "text-[hsl(var(--chart-4))] border-[hsl(var(--chart-4)/0.3)] bg-[hsl(var(--chart-4)/0.1)]",
  },
  {
    id: "reversal",
    label: "Reversão / Osciladores",
    icon: "reversal",
    badge: "text-[hsl(var(--chart-5))] border-[hsl(var(--chart-5)/0.3)] bg-[hsl(var(--chart-5)/0.1)]",
  },
  {
    id: "candles",
    label: "Padrões de velas",
    icon: "candle",
    badge: "text-up border-up/30 bg-up/10",
  },
  {
    id: "fibo",
    label: "Fibonacci",
    icon: "fibo",
    badge: "text-[hsl(var(--chart-1))] border-[hsl(var(--chart-1)/0.3)] bg-[hsl(var(--chart-1)/0.1)]",
  },
  {
    id: "combos",
    label: "Combinadas",
    icon: "combo",
    badge: "text-foreground border-border bg-secondary",
  },
];

const S = (n, name, entry, group) => ({ n, name, entry, group });

export const STRATEGIES = [
  S(1, "Smart Money (SMC)", "Reteste de um order block na direção da quebra de estrutura (BOS ou CHoCH).", "smc"),
  S(2, "SMC · Fair Value Gap", "Reteste de um FVG ainda aberto, a favor da estrutura, com vela de rejeição.", "smc"),
  S(3, "SMC · Varrimento de Liquidez", "O pavio rompe o máximo ou mínimo anterior e a vela fecha de volta para dentro.", "smc"),
  S(4, "SMC · CHoCH", "Mudança de caráter: a estrutura quebra contra a tendência anterior.", "smc"),
  S(5, "SMC · OTE (Fibo 62–79%)", "Depois de um BOS, o preço recua para a zona 62–79% do impulso e rejeita.", "smc"),
  S(6, "SMC · Breaker Block", "Um order block que falhou muda de papel e é retestado do outro lado.", "smc"),
  S(7, "SMC · Raid EQH/EQL", "Topos ou fundos iguais (liquidez) são varridos e a vela fecha de volta para dentro.", "smc"),
  S(8, "SMC · Varrimento + CHoCH", "Captura de liquidez seguida de mudança de caráter na mesma direção.", "smc"),
  S(9, "SMC · Killzones", "Reteste de order block ou FVG só nas sessões de Londres (7–10h UTC) e Nova Iorque (12–15h UTC).", "smc"),

  S(10, "Cruzamento EMA", "A EMA 9 cruza a EMA 21.", "trend"),
  S(11, "Pullback na Tendência", "Com a EMA50 acima da EMA200, o preço recua até à EMA21 e rejeita a favor da tendência.", "trend"),
  S(12, "Supertrend", "O Supertrend (baseado no ATR) muda de direção.", "trend"),
  S(13, "ADX + DI", "O +DI cruza o −DI com o ADX acima de 22 (tendência forte).", "trend"),
  S(14, "MACD", "A linha MACD cruza a linha de sinal.", "trend"),
  S(15, "Ichimoku", "A Tenkan cruza a Kijun com o preço fora da nuvem.", "trend"),
  S(16, "Parabolic SAR", "O Parabolic SAR inverte.", "trend"),
  S(17, "VWAP", "O preço cruza a VWAP móvel.", "trend"),

  S(18, "Rompimento Donchian", "Fecho acima ou abaixo do canal das últimas 20 velas.", "breakout"),
  S(19, "Canal de Keltner", "Fecho fora do canal (EMA ± ATR).", "breakout"),

  S(20, "RSI Reversão", "O RSI sai das zonas 30 / 70.", "reversal"),
  S(21, "Stoch RSI", "A linha %K cruza a %D ao sair da zona extrema.", "reversal"),
  S(22, "Bandas de Bollinger", "O preço volta para dentro das bandas.", "reversal"),
  S(23, "Williams %R", "Saída das zonas −80 / −20.", "reversal"),
  S(24, "CCI", "O CCI sai de ±100.", "reversal"),

  S(25, "Pin Bar", "Pavio longo de rejeição, com fecho no extremo oposto.", "candles"),
  S(26, "Engolfo", "O corpo da vela engole todo o corpo da vela anterior.", "candles"),
  S(27, "Inside Bar", "Rompimento da vela-mãe depois de uma inside bar.", "candles"),

  S(28, "Combo plugins", "Os plugins que tens ligados têm de concordar na direção.", "combos"),
  S(
    29,
    "Confluência ponderada",
    "Votos das estratégias, dando mais peso às que mais acertaram no passado; pelo menos 2 votos e 55 pontos.",
    "combos",
  ),
  S(
    30,
    "12 Confirmações",
    "Entra quando pelo menos 10 de 12 confirmações concordam (o otimizador pode escolher 9, 10 ou 11).",
    "combos",
  ),
  S(
    31,
    "Sniper 20",
    "Entra quando pelo menos 16 de 20 confirmações concordam (14, 16 ou 18), com R:R de 5 ou 10.",
    "combos",
  ),

  S(
    32,
    "SMC · Premium / Discount",
    "Compra só na metade inferior do range (desconto) e vende na superior (prémio), depois de varrer liquidez e fechar de volta.",
    "smc",
  ),
  S(33, "SMC · Silver Bullet", "Reteste de um FVG das 10h às 11h59 UTC, a favor da estrutura.", "smc"),
  S(34, "SMC · Judas Swing", "Varredura do extremo da abertura de Londres (7h–10h UTC) seguida de reversão.", "smc"),

  S(35, "Rompimento do Dia Anterior", "Fecho acima do máximo ou abaixo do mínimo do dia anterior.", "breakout"),
  S(36, "Donchian 55", "Fecho fora do canal das últimas 55 velas.", "breakout"),
  S(37, "Rompimento de Volatilidade", "Movimento maior que 1,2× o ATR numa única vela, a favor do impulso.", "breakout"),

  S(38, "Tripla EMA Alinhada", "EMA 9 acima da 21 e a 21 acima da 50, com o preço a recuperar a EMA 9.", "trend"),
  S(39, "Momentum ROC", "O momentum de 10 velas cruza zero com o ADX acima de 20.", "trend"),

  S(40, "Divergência RSI", "O preço faz um novo extremo e o RSI não o acompanha.", "reversal"),

  S(
    41,
    "Três Soldados / Corvos",
    "Três velas seguidas na mesma direção, com fechos progressivos e pouco pavio no fecho.",
    "candles",
  ),

  S(42, "Donchian 100", "Fecho fora do canal das últimas 100 velas, só nos pares com tendência definida.", "breakout"),
  S(
    43,
    "Squeeze de Bollinger",
    "Depois da largura das bandas tocar no mínimo de 20 velas, o preço fecha fora da banda.",
    "breakout",
  ),
  S(
    44,
    "Retração à EMA200",
    "O preço volta à EMA200 na direção da tendência e fecha de volta a favor.",
    "trend",
  ),
  S(45, "MACD Histograma", "O histograma do MACD cruza a linha zero.", "trend"),
  S(
    46,
    "Stoch com Tendência",
    "O Stochastic cruza em zona extrema e a favor da EMA50.",
    "reversal",
  ),
  S(
    47,
    "Desvio 2 ATR da VWAP",
    "O preço afasta-se 2 ATR da VWAP e fecha de volta em direção a ela.",
    "reversal",
  ),
  S(
    48,
    "Doji + Rompimento",
    "Vela de indecisão seguida de uma vela decidida que fecha fora do seu range.",
    "candles",
  ),
  S(
    49,
    "Momentum de 3 Velas",
    "Três fechos seguidos na mesma direção com rompimento do máximo ou mínimo de 10 velas.",
    "breakout",
  ),
  S(50, "RSI Extremos", "O RSI sai de 30 ou de 70 com a vela a fechar a favor.", "reversal"),

  S(
    51,
    "SMC · Order Block Mitigado",
    "O order block original já foi tocado e o preço volta a ele depois de um deslocamento forte, fechando na direção do impulso.",
    "smc",
  ),
  S(
    52,
    "SMC · Varrimento do Dia Anterior",
    "O preço fura o máximo ou o mínimo do dia anterior e fecha de volta para dentro — stop hunt sobre liquidez diária.",
    "smc",
  ),
  S(
    53,
    "Rompimento de Range com Reteste",
    "Rompe um range de 12 velas e volta a testar o topo ou o fundo do range antes de continuar.",
    "breakout",
  ),
  S(
    54,
    "Compressão de Médias",
    "As EMA 9, 21 e 50 comprimem-se e voltam a abrir alinhadas na mesma direção, com o preço a acompanhar.",
    "trend",
  ),
  S(
    55,
    "RSI 2 (Connors)",
    "RSI de 2 períodos em exaustão (abaixo de 10 ou acima de 90) a favor da EMA50 — compra em recuo de tendência.",
    "reversal",
  ),
  S(
    56,
    "Marubozu de Continuidade",
    "Vela de corpo grande (mais de 1,2 ATR) e quase sem pavios, a favor da tendência de fundo.",
    "candles",
  ),
  S(
    57,
    "Tendência com Volatilidade",
    "ADX acima de 22 com o ATR a expandir e o preço do lado certo da EMA50 — continuação de impulso.",
    "combos",
  ),
  S(
    58,
    "Gap de Abertura",
    "Abertura com gap superior a 0,4 ATR e fecho na direção do gap, fora do range da vela anterior.",
    "breakout",
  ),

  S(
    59,
    "Fibonacci 38–50%",
    "Impulso definido com a tendência: o preço recua à zona 38,2–50% e fecha de volta para fora dela.",
    "fibo",
  ),
  S(
    60,
    "Fibonacci 61,8% (Zona Dourada)",
    "Recuo profundo à zona 55–68% do impulso, sem quebrar a estrutura, e rejeição a fechar de volta para fora da zona.",
    "fibo",
  ),
  S(
    61,
    "Fibonacci Extensão 1,618",
    "Rompimento do extremo do impulso com o alvo da extensão 1,618 ainda por atingir — continuação da tendência.",
    "fibo",
  ),
  S(
    62,
    "Order Block Detalhado",
    "Último candle contrário antes de um impulso que quebra a estrutura e deixa desequilíbrio (FVG). Entra no reteste da zona, com fecho de volta a favor e a tendência do lado certo.",
    "smc",
  ),
  S(
    63,
    "Blend · Liquidez + Volume",
    "Varrimento de stops acima do topo ou abaixo do fundo, com volume acima da média, fecho de volta no terço a favor e espaço livre até à liquidez do outro lado.",
    "combos",
  ),
  S(
    64,
    "Blend · Tendência + Volume",
    "EMA20, 50 e 200 alinhadas, ADX acima de 20 e Supertrend a favor. Entra no recuo à EMA20 quando a vela rompe a anterior com volume.",
    "combos",
  ),
  S(
    65,
    "Blend · Rompimento + Volume",
    "Quebra do range de 20 velas a favor da tendência, com volume 1,5× a média e volatilidade a expandir, sem estar esticado da EMA20.",
    "combos",
  ),
  S(
    66,
    "Blend · Consenso de Estratégias",
    "Três estratégias de pelo menos duas famílias apontam para o mesmo lado nas últimas três velas, nenhuma contra, com volume na entrada e espaço até à liquidez.",
    "combos",
  ),
];

export const STRATEGY_COUNT = STRATEGIES.length;

export const OPTIMIZER = {
  // Todos os timeframes que a conta opera: o histórico mostra que o lucro vem dos
  // curtos (1m, 3m, 5m) e que cortá-los esvazia os robôs.
  timeframes: ["1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "6h", "1d", "1w"],
  stopAtr: [1, 2, 3],
  // Alvos longos: 3R, 5R e 10R. O acerto fica entre 13% e 18%, mas cada entrada certa
  // paga várias erradas. Com a grelha toda (0,75R a 10R) o lucro escolheu 10R em nove
  // de cada dez casos, por isso os alvos curtos saíram.
  rr: [3, 5, 10],
  // Confirmações mínimas a favor (em 20) para um sinal contar, no teste e nos robôs.
  minVotes: 12,
  filters: [
    {
      name: "Tendência EMA200",
      rule: "Só compra com o preço e a EMA50 acima da EMA200 e só vende com ambos abaixo. Vale para todos os setups.",
    },
    { name: "Timeframe maior", rule: "O timeframe acima tem de confirmar a direção." },
    { name: "Filtro IA (opcional)", rule: "A IA aprova ou recusa cada entrada." },
  ],
  rule:
    "Entra nos robôs o setup que dá lucro, primeiro na parte dos dados que serve para escolher e outra vez no último terço, que a escolha não viu. Não há mínimo de acerto: com alvos de 3R, 5R e 10R poucas entradas certas pagam as erradas. O teste só conta sinais com 12 ou mais confirmações e a favor da tendência, usa o stop mínimo do mercado e desconta o spread, como na conta. O forex e as ações abaixo do diário ficam de fora: perderam em todos os testes.",
};

// Onde o teste cego perdeu sempre, com qualquer filtro e qualquer alvo: o forex em
// todos os timeframes (o spread come a vantagem) e as ações abaixo do diário.
export function inOptimizer(market, timeframe) {
  if (market === "forex") return false;
  return market !== "acoes" || timeframe === "1d" || timeframe === "1w";
}

export function countByGroup(groupId) {
  return STRATEGIES.filter((strategy) => strategy.group === groupId).length;
}