// Seção "Limites" (marco 8, etapa 5): orçamento diário de cada provedor (dentro do teto do plano)
// e a fila de aprovação. Grava só esses campos do limits.json e do settings.json.
import type { Config } from "../../config/types.js";
import type { SettingsSection } from "../settings.js";

interface Body {
  providers: { id: string; limit: number; thresholdPct: number }[];
  queue: { maxItems: number; decisionTimeoutMs: number };
}
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function parse(body: unknown): Body | null {
  const b = body as Partial<Body> | null;
  if (!b || !Array.isArray(b.providers) || !b.queue || typeof b.queue !== "object") return null;
  if (!isNum(b.queue.maxItems) || !isNum(b.queue.decisionTimeoutMs)) return null;
  for (const p of b.providers) if (!p || typeof p.id !== "string" || !isNum(p.limit) || !isNum(p.thresholdPct)) return null;
  return b as Body;
}

export const limitsSection: SettingsSection = {
  read: (c: Config) => ({
    providers: c.limits.providers.map((p) => ({
      id: p.id,
      model: p.models[0] ?? null,
      unit: p.daily.unit,
      limit: p.daily.limit,
      providerMax: p.daily.providerMax ?? null,
      thresholdPct: p.daily.thresholdPct,
      reset: p.daily.reset.type,
    })),
    queue: { ...c.settings.queue },
  }),
  toFiles: (body, raw) => {
    const b = parse(body);
    if (!b) return null;
    const limits = raw("limits");
    const settings = raw("settings");
    for (const row of b.providers) {
      const p = (limits.providers as { id: string; daily: Record<string, unknown> }[]).find((x) => x.id === row.id);
      if (!p) return null; // a tela não cria nem apaga provedores
      p.daily.limit = row.limit;
      p.daily.thresholdPct = row.thresholdPct;
    }
    settings.queue = { ...settings.queue, maxItems: b.queue.maxItems, decisionTimeoutMs: b.queue.decisionTimeoutMs };
    return { limits, settings };
  },
};
