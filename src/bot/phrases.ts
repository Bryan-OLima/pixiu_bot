// Frases fixas do messages.json (MESSAGES_BOT.md).
// {usuario} vira "@" + nome de exibição; {segundos} vira o tempo restante arredondado para cima.

export interface PhraseVars {
  displayName?: string;
  remainingMs?: number;
}

export function fillPhrase(template: string, vars: PhraseVars): string {
  let out = template;
  if (vars.displayName !== undefined) out = out.replaceAll("{usuario}", `@${vars.displayName}`);
  if (vars.remainingMs !== undefined) out = out.replaceAll("{segundos}", String(Math.max(1, Math.ceil(vars.remainingMs / 1000))));
  return out;
}

export function pickRandom<T>(items: readonly T[], rng: () => number = Math.random): T | undefined {
  if (items.length === 0) return undefined;
  return items[Math.floor(rng() * items.length)];
}
