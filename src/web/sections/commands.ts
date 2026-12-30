// Seções "Comandos de texto" e "Comandos com IA" (marco 8, etapas 7 e 8).
// Os dois tipos vivem no mesmo commands.json; cada seção edita só os do seu tipo e mantém os outros.
import type { Command, CommandType, Config } from "../../config/types.js";
import type { SettingsSection } from "../settings.js";
import { EDITABLE_ROLES } from "./actions.js";

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Campos que cada tipo grava (o resto é descartado). */
function pick(c: Record<string, unknown>, type: CommandType): Command | null {
  if (typeof c.name !== "string" || typeof c.enabled !== "boolean" || !isNum(c.cooldownMs)) return null;
  if (!Array.isArray(c.roles) || !c.roles.every((r) => (EDITABLE_ROLES as readonly unknown[]).includes(r))) return null;
  const base = { name: c.name.trim().replace(/^!/, "").toLowerCase(), type, enabled: c.enabled, cooldownMs: c.cooldownMs, roles: c.roles as Command["roles"] };
  if (type === "texto") return typeof c.text === "string" ? { ...base, text: c.text } : null;
  if (typeof c.action !== "string") return null;
  const persona = typeof c.persona === "string" && c.persona ? c.persona : null;
  return { ...base, action: c.action, persona };
}

export function commandsSection(type: CommandType): SettingsSection {
  return {
    read: (cfg: Config) => ({
      roles: EDITABLE_ROLES,
      reserved: ["ignorar", "voltar"],
      // Para os comandos com IA escolherem a ação e a persona.
      actions: Object.keys(cfg.actions),
      personas: cfg.personas.personas.map((p) => ({ id: p.id, name: p.name, emoji: p.emoji })),
      commands: cfg.commands.commands
        .filter((c) => c.type === type)
        .map((c) => ({ ...c, enabled: c.enabled !== false, roles: c.roles.filter((r) => r !== "broadcaster") })),
    }),
    toFiles: (body, raw) => {
      const list = (body as { commands?: unknown } | null)?.commands;
      if (!Array.isArray(list)) return null;
      const mine: Command[] = [];
      for (const c of list) {
        if (!c || typeof c !== "object") return null;
        const p = pick(c as Record<string, unknown>, type);
        if (!p) return null;
        mine.push(p);
      }
      const file = raw("commands");
      const others = (Array.isArray(file.commands) ? file.commands : []).filter((c: Command) => c.type !== type);
      return { commands: { ...file, commands: type === "texto" ? [...mine, ...others] : [...others, ...mine] } };
    },
  };
}
