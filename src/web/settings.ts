// Rotas da página Configurações (API_BOT.md, seção 6.1; marco 8).
// Cada seção diz quais arquivos lê e como o corpo do PUT vira arquivos. As seções são ligadas
// uma por etapa do marco; seção desconhecida responde 404.
import type { Router } from "express";
import type { Config } from "../config/types.js";
import { saveConfig, type ConfigKey } from "../config/save.js";
import type { ConfigStore } from "../config/store.js";
import { apiError } from "./server.js";

export interface SettingsSection {
  /** O que o GET devolve, a partir da config atual. */
  read(config: Config): unknown;
  /** Converte o corpo do PUT nos arquivos a gravar. Devolve null se o corpo for mal formado. */
  toFiles(body: unknown, config: Config): Partial<Record<ConfigKey, unknown>> | null;
}

export interface SettingsDeps {
  dir: string;
  store: ConfigStore;
  sections: Record<string, SettingsSection>;
  now?: () => number;
}

export function mountSettings(api: Router, d: SettingsDeps): void {
  const now = d.now ?? Date.now;
  const sectionOf = (name: string): SettingsSection | undefined =>
    Object.prototype.hasOwnProperty.call(d.sections, name) ? d.sections[name] : undefined;

  api.get("/config/:section", (req, res) => {
    const s = sectionOf(req.params.section);
    if (!s) return apiError(res, 404, "not_found", "Seção inexistente.");
    res.json(s.read(d.store.config));
  });

  api.put("/config/:section", (req, res) => {
    const s = sectionOf(req.params.section);
    if (!s) return apiError(res, 404, "not_found", "Seção inexistente.");
    const files = s.toFiles(req.body, d.store.config);
    if (!files) return apiError(res, 400, "bad_request", "Corpo mal formado.");
    const r = saveConfig(d.dir, d.store, files);
    if (!r.ok) return apiError(res, 422, "invalid_config", "Configuração recusada.", { errors: r.errors });
    res.json({ ok: true, savedAt: new Date(now()).toISOString() });
  });
}
