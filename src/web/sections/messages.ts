// Seção "Frases" (marco 8, etapa 4): as frases fixas do bot (messages.json).
// Grava o arquivo inteiro, só com as coleções conhecidas; a validação aponta o que estiver errado.
import type { Config } from "../../config/types.js";
import type { SettingsSection } from "../settings.js";

const LISTS = ["cooldown", "quotaExhausted", "providerFailure", "blockedResponse", "underReview"] as const;
const BY_PERSONA = ["refusal", "chatIdle"] as const;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

export const messagesSection: SettingsSection = {
  read: (c: Config) => ({
    messages: c.messages,
    // Para a tela mostrar um grupo por persona, inclusive as que ainda não têm frases.
    personas: c.personas.personas.map((p) => ({ id: p.id, name: p.name, emoji: p.emoji })),
  }),
  toFiles: (body, raw) => {
    const m = (body as { messages?: unknown } | null)?.messages;
    if (!isObj(m) || !isObj(m.optout)) return null;
    for (const k of BY_PERSONA) if (!isObj(m[k])) return null;
    const out: Record<string, unknown> = { ...raw("messages") };
    for (const k of LISTS) out[k] = m[k];
    for (const k of BY_PERSONA) {
      // Grupo vazio some do arquivo (a persona passa a usar a reserva).
      const groups = m[k] as Record<string, unknown>;
      out[k] = Object.fromEntries(Object.entries(groups).filter(([, v]) => !Array.isArray(v) || v.length > 0));
    }
    out.optout = { ignore: m.optout.ignore, back: m.optout.back };
    out.chatIdleFallback = m.chatIdleFallback;
    return { messages: out };
  },
};
