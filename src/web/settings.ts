// Rotas da página Configurações (API_BOT.md, seção 6.1; marco 8).
// Cada seção diz quais arquivos lê e como o corpo do PUT vira arquivos. As seções são ligadas
// uma por etapa do marco; seção desconhecida responde 404.
import fs from "node:fs";
import path from "node:path";
import type { Router } from "express";
import { CONFIG_FILES, type Config } from "../config/types.js";
import { saveConfig, type ConfigKey } from "../config/save.js";
import type { ConfigStore } from "../config/store.js";
import { apiError } from "./server.js";

export interface SettingsSection {
  /** O que o GET devolve, a partir da config atual. */
  read(config: Config): unknown;
  /**
   * Converte o corpo do PUT nos arquivos a gravar. Devolve null se o corpo for mal formado.
   * `raw(key)` lê o arquivo como está no disco (sem a normalização da carga), para as seções
   * que mexem em parte de um arquivo copiarem o resto sem mudança.
   */
  toFiles(body: unknown, raw: (key: ConfigKey) => any): Partial<Record<ConfigKey, unknown>> | null;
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
    const raw = (key: ConfigKey): any => JSON.parse(fs.readFileSync(path.join(d.dir, CONFIG_FILES[key]), "utf8").replace(/^\uFEFF/, ""));
    const files = s.toFiles(req.body, raw);
    if (!files) return apiError(res, 400, "bad_request", "Corpo mal formado.");
    const r = saveConfig(d.dir, d.store, files);
    if (!r.ok) return apiError(res, 422, "invalid_config", "Configuração recusada.", { errors: r.errors });
    res.json({ ok: true, savedAt: new Date(now()).toISOString() });
  });
}
