// Interpretação das mensagens (ARCHITECTURE_BOT.md, seção 7; PERSONAS_BOT.md, "Escolha da persona").
// Lógica pura: sem rede e sem log. A config chega já normalizada (minúsculas, sem acento).
import type { Actions, Personas } from "../config/types.js";
import { normalize } from "../text.js";

export interface InterpretOptions {
  botUsername: string;
  actions: Actions;
  personas: Personas;
  /** Janela de busca da palavra-chave, em palavras (settings.keywordWindowWords). */
  windowWords: number;
  /** Corte do pedido enviado à IA (settings.text.requestMaxChars). */
  requestMaxChars: number;
}

export type Interpretation =
  | { kind: "noMention" }
  | { kind: "noAction" }
  | {
      kind: "request";
      action: string;
      personaId: string;
      /** true quando a mensagem pediu a persona (nome ou com/como + tag). */
      personaRequested: boolean;
      /** Pedido limpo: sem marcações do bot e sem o pedido de persona do fim, cortado. */
      request: string;
    };

const WORD = /[\p{L}\p{N}_]+/gu;
/** "com"/"como" + palavra no fim, ignorando a pontuação final. */
const TRAILING_PERSONA = /(^|\s)(com|como)\s+([\p{L}\p{N}_]+)([\s\p{P}\p{S}]*)$/iu;

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function words(text: string): string[] {
  return normalize(text).match(WORD) ?? [];
}

/** Remove todas as marcações do bot (em qualquer posição). Devolve null se não havia nenhuma. */
export function stripBotMentions(text: string, botUsername: string): string | null {
  const re = new RegExp(`@${escapeRegex(botUsername)}(?![A-Za-z0-9_])`, "giu");
  if (!re.test(text)) return null;
  return text.replace(re, " ").replace(/\s+/g, " ").trim();
}

/** Primeira ação cuja palavra-chave aparece nas N primeiras palavras; senão "pergunta" com "?"; senão null. */
export function findAction(request: string, actions: Actions, windowWords: number, fullText: string): string | null {
  const keywordToAction = new Map<string, string>();
  for (const [id, a] of Object.entries(actions)) for (const k of a.keywords) if (!keywordToAction.has(k)) keywordToAction.set(k, id);
  for (const w of words(request).slice(0, windowWords)) {
    const id = keywordToAction.get(w);
    if (id) return id;
  }
  if (fullText.includes("?") && "pergunta" in actions) return "pergunta";
  return null;
}

/** Escolhe a persona e tira o pedido de persona do fim do texto, se houver. */
export function findPersona(request: string, personas: Personas): { personaId: string; requested: boolean; cleaned: string } {
  const byName = new Map(personas.personas.map((p) => [p.properName, p.id]));
  const byTagOrName = new Map<string, string>();
  for (const p of personas.personas) {
    for (const t of p.tags) if (!byTagOrName.has(t)) byTagOrName.set(t, p.id);
    byTagOrName.set(p.properName, p.id);
  }

  const toks = words(request);
  let cleaned = request;
  let trailing: string | null = null;
  const m = TRAILING_PERSONA.exec(request);
  if (m) {
    const id = byTagOrName.get(normalize(m[3] ?? ""));
    if (id) {
      trailing = id;
      cleaned = (request.slice(0, m.index) + (m[4] ?? "").trim()).trim();
    }
  }

  // Nome próprio vale em qualquer posição; se houver nome antes do pedido do fim, vale o primeiro.
  const nameIdx = toks.findIndex((t) => byName.has(t));
  const nameBeforeEnd = nameIdx >= 0 && (trailing === null || nameIdx < toks.length - 1);
  if (nameBeforeEnd) return { personaId: byName.get(toks[nameIdx]!)!, requested: true, cleaned };
  if (trailing) return { personaId: trailing, requested: true, cleaned };
  return { personaId: personas.default, requested: false, cleaned };
}

export function interpret(text: string, o: InterpretOptions): Interpretation {
  const request = stripBotMentions(text, o.botUsername);
  if (request === null) return { kind: "noMention" };
  // Ação e persona saem do texto inteiro; o corte de 200 caracteres vem depois.
  const action = findAction(request, o.actions, o.windowWords, request);
  if (!action) return { kind: "noAction" };
  const p = findPersona(request, o.personas);
  return {
    kind: "request",
    action,
    personaId: p.personaId,
    personaRequested: p.requested,
    request: Array.from(p.cleaned).slice(0, o.requestMaxChars).join(""),
  };
}
