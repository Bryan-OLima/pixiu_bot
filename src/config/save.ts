// Gravação de config/ pela página Configurações (marco 8; ROADMAP_BOT.md, "Configurações").
// - Valida ANTES de gravar, com as mesmas regras da carga (por arquivo e entre arquivos).
// - Inválido: devolve os erros e não grava nada.
// - Válido: guarda a versão anterior em <arquivo>.bak, grava de forma atômica e recarrega na hora.
import fs from "node:fs";
import path from "node:path";
import { writeFileAtomic } from "../fsutil.js";
import type { ConfigStore } from "./store.js";
import { CONFIG_FILES, type Config } from "./types.js";
import { FILE_VALIDATORS, crossCheck } from "./validate.js";

export type ConfigKey = keyof Config;
/**
 * Arquivo que a página nunca grava (termos ofensivos reais). O settings.json só é gravado
 * pelas seções que mexem em campos dele (ex.: fila), que copiam o resto do arquivo como está.
 */
export const NOT_EDITABLE: readonly ConfigKey[] = ["blocklist"];

export type SaveResult = { ok: true } | { ok: false; errors: string[] };

/** Só valida: erros por arquivo e, se passarem, entre arquivos (com os demais arquivos como estão). */
export function validateUpdate(current: Config, updates: Partial<Record<ConfigKey, unknown>>): string[] {
  const errors: string[] = [];
  for (const [key, data] of Object.entries(updates) as [ConfigKey, unknown][]) {
    errors.push(...FILE_VALIDATORS[key](data).errors);
  }
  if (errors.length > 0) return errors;
  return crossCheck({ ...current, ...updates } as Config).errors;
}

/** Valida, grava (com .bak) e recarrega cada arquivo alterado. */
export function saveConfig(dir: string, store: ConfigStore, updates: Partial<Record<ConfigKey, unknown>>): SaveResult {
  const keys = Object.keys(updates) as ConfigKey[];
  if (keys.length === 0) return { ok: false, errors: ["Nada para salvar."] };
  const blocked = keys.filter((k) => NOT_EDITABLE.includes(k) || !(k in CONFIG_FILES));
  if (blocked.length > 0) return { ok: false, errors: ["Arquivo não editável pela página."] };

  const errors = validateUpdate(store.config, updates);
  if (errors.length > 0) return { ok: false, errors };

  for (const key of keys) {
    const file = path.join(dir, CONFIG_FILES[key]);
    if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.bak`);
    writeFileAtomic(file, `${JSON.stringify(updates[key], null, 2)}\n`);
  }
  // Recarrega já (o observador de config/ também vai ver a mudança; recarregar de novo é inofensivo).
  for (const key of keys) {
    if (!store.reload(key)) return { ok: false, errors: [`${CONFIG_FILES[key]}: gravado, mas recusado na recarga. Veja o terminal.`] };
  }
  return { ok: true };
}
