// Seção "Ações e permissões" (marco 8, etapa 2): liga/desliga, cooldown por ação, papéis que
// podem usar cada ação e os cooldowns por usuário e global. Grava actions.json, permissions.json
// e os campos de cooldown do settings.json; o resto dos arquivos fica como está.
import type { Config, Role } from "../../config/types.js";
import type { SettingsSection } from "../settings.js";

/** Papéis editáveis na tela. O broadcaster é sempre liberado e não aparece. */
export const EDITABLE_ROLES = ["todos", "inscritos", "vips", "mods"] as const satisfies readonly Role[];

interface ActionRow {
  id: string;
  enabled: boolean;
  cooldownMs: number;
  roles: string[];
}
interface Body {
  actions: ActionRow[];
  cooldowns: { userMs: number; globalPerMinute: number };
}

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function parse(body: unknown): Body | null {
  const b = body as Partial<Body> | null;
  if (!b || !Array.isArray(b.actions) || !b.cooldowns || typeof b.cooldowns !== "object") return null;
  if (!isNum(b.cooldowns.userMs) || !isNum(b.cooldowns.globalPerMinute)) return null;
  for (const a of b.actions) {
    if (!a || typeof a.id !== "string" || typeof a.enabled !== "boolean" || !isNum(a.cooldownMs)) return null;
    if (!Array.isArray(a.roles) || !a.roles.every((r) => (EDITABLE_ROLES as readonly string[]).includes(r))) return null;
  }
  return b as Body;
}

export const actionsSection: SettingsSection = {
  read: (c: Config) => ({
    roles: EDITABLE_ROLES,
    actions: Object.entries(c.actions).map(([id, a]) => ({
      id,
      enabled: a.enabled !== false,
      cooldownMs: a.cooldownMs,
      roles: (c.permissions[id] ?? []).filter((r) => r !== "broadcaster"),
    })),
    cooldowns: { ...c.settings.cooldowns },
  }),
  toFiles: (body, raw) => {
    const b = parse(body);
    if (!b) return null;
    const actions = raw("actions");
    const permissions = raw("permissions");
    const settings = raw("settings");
    for (const row of b.actions) {
      // Só ações que já existem: a tela não cria nem apaga ações.
      if (!Object.prototype.hasOwnProperty.call(actions, row.id)) return null;
      actions[row.id].enabled = row.enabled;
      actions[row.id].cooldownMs = row.cooldownMs;
      const keepBroadcaster = (permissions[row.id] ?? []).includes("broadcaster") ? ["broadcaster"] : [];
      permissions[row.id] = [...EDITABLE_ROLES.filter((r) => row.roles.includes(r)), ...keepBroadcaster];
    }
    settings.cooldowns = { ...settings.cooldowns, userMs: b.cooldowns.userMs, globalPerMinute: b.cooldowns.globalPerMinute };
    return { actions, permissions, settings };
  },
};
