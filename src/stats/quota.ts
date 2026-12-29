// Cota do dia de cada provedor e cooldowns, para a dashboard (API_BOT.md, "GET /api/quota").
import type { Actions, Limits, ProviderLimits } from "../config/types.js";
import { dayKey, type UsageTracker } from "../ai/usage.js";

const STEP_MS = 15 * 60_000; // fusos são múltiplos de 15 minutos

/** Próxima meia-noite no fuso do provedor (ms), ou null para janela deslizante. */
export function nextReset(p: ProviderLimits, now: number): number | null {
  const r = p.daily.reset;
  if (r.type !== "daily") return null;
  const today = dayKey(now, r.timeZone);
  let t = Math.floor(now / STEP_MS) * STEP_MS;
  for (let i = 0; i < 4 * 26; i++) {
    t += STEP_MS;
    if (dayKey(t, r.timeZone) !== today) return t;
  }
  return null;
}

export interface QuotaView {
  providers: {
    id: string;
    role: "principal" | "fallback";
    model: string;
    unit: "RPD" | "TPD";
    used: number;
    limit: number;
    /** Teto efetivo (limite × porcentagem): ao chegar nele, o provedor é tratado como esgotado. */
    cap: number;
    resetsAt: string | null;
  }[];
  cooldowns: { userSec: number; globalPerMin: number; actionSec: Record<string, number> };
}

export function computeQuota(limits: Limits, usage: UsageTracker, actions: Actions, cooldowns: { userMs: number; globalPerMinute: number }, now: number): QuotaView {
  return {
    providers: limits.providers.map((p, i) => {
      const reset = nextReset(p, now);
      return {
        id: p.id,
        role: i === 0 ? "principal" : "fallback",
        model: p.models[0] ?? p.id,
        unit: p.daily.unit === "requests" ? "RPD" : "TPD",
        used: usage.used(p, now),
        limit: p.daily.limit,
        cap: usage.cap(p),
        resetsAt: reset === null ? null : new Date(reset).toISOString(),
      };
    }),
    cooldowns: {
      userSec: Math.round(cooldowns.userMs / 1000),
      globalPerMin: cooldowns.globalPerMinute,
      actionSec: Object.fromEntries(Object.entries(actions).map(([id, a]) => [id, Math.round(a.cooldownMs / 1000)])),
    },
  };
}
