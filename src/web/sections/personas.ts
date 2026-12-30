// Seção "Personas" (marco 8, etapa 3): persona padrão, criar, editar e remover personas.
// Grava o personas.json inteiro. O system prompt editado aqui é só o da persona; a regra base
// comum (settings.json > baseRule) é montada à parte e não passa por esta seção.
import type { Config, Persona } from "../../config/types.js";
import type { SettingsSection } from "../settings.js";

const FIELDS = ["id", "name", "properName", "emoji", "tags", "systemPrompt"] as const;

function parse(body: unknown): { default: string; personas: Persona[] } | null {
  const b = body as { default?: unknown; personas?: unknown } | null;
  if (!b || typeof b.default !== "string" || !Array.isArray(b.personas)) return null;
  const personas: Persona[] = [];
  for (const raw of b.personas) {
    const p = raw as Record<string, unknown> | null;
    if (!p || typeof p !== "object") return null;
    for (const f of FIELDS) if (!(f in p)) return null;
    // Só os campos conhecidos vão para o arquivo; tipos errados ficam para a validação apontar.
    personas.push(Object.fromEntries(FIELDS.map((f) => [f, p[f]])) as unknown as Persona);
  }
  return { default: b.default, personas };
}

export const personasSection: SettingsSection = {
  read: (c: Config) => ({
    default: c.personas.default,
    personas: c.personas.personas.map((p) => Object.fromEntries(FIELDS.map((f) => [f, p[f]]))),
  }),
  toFiles: (body, raw) => {
    const b = parse(body);
    if (!b) return null;
    // Campos extras que o arquivo tenha no topo (se houver) ficam como estão.
    return { personas: { ...raw("personas"), default: b.default, personas: b.personas } };
  },
};
