export const SIM_MANAGE = [
  { key: "none", label: "Sem gestão", hint: "sai no stop, no alvo ou no limite de tempo" },
  { key: "tp1", label: "TP1", hint: "fecha metade a 1R e deixa o resto correr" },
  { key: "be", label: "Break even", hint: "stop para a entrada depois de o TP1 ser atingido" },
  { key: "both", label: "TP1 + BE", hint: "fecha metade a 1R e depois põe o stop na entrada" },
];

export const SIM_MANAGE_LABELS = SIM_MANAGE.reduce((acc, item) => ({ ...acc, [item.key]: item.label }), {});