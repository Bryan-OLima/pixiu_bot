// Carga, validação e recarga de config/ (ARCHITECTURE_BOT.md, seção 11).
// - Inválido ao iniciar: o bot não sobe (quem chama decide sair com código 2).
// - Inválido na recarga: mantém a versão anterior e avisa qual arquivo falhou e por quê.
// - A recarga vale para os próximos pedidos; contadores e cooldowns ficam fora daqui e não zeram.
import fs from "node:fs";
import path from "node:path";
import type { Logger } from "../logger.js";
import { CONFIG_FILES, type Config } from "./types.js";
import { FILE_VALIDATORS, crossCheck, normalizeConfig } from "./validate.js";

type Key = keyof Config;
const KEYS = Object.keys(CONFIG_FILES) as Key[];

export class ConfigError extends Error {
  constructor(readonly problems: string[]) {
    super(`Configuração inválida:\n- ${problems.join("\n- ")}`);
  }
}

interface FileResult {
  data: unknown;
  errors: string[];
  warnings: string[];
}

/** Lê e valida um arquivo. Erros de sintaxe citam só linha e coluna, nunca o conteúdo. */
export function readConfigFile(dir: string, key: Key): FileResult {
  const file = CONFIG_FILES[key];
  const full = path.join(dir, file);
  let text: string;
  try {
    text = fs.readFileSync(full, "utf8");
  } catch {
    return { data: null, errors: [`${file}: arquivo não encontrado em config/.`], warnings: [] };
  }
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^﻿/, ""));
  } catch (e) {
    return { data: null, errors: [`${file}: JSON com erro de sintaxe${syntaxPosition(text, e)}.`], warnings: [] };
  }
  const r = FILE_VALIDATORS[key](data);
  return { data, errors: r.errors, warnings: r.warnings };
}

function syntaxPosition(text: string, e: unknown): string {
  const msg = e instanceof Error ? e.message : "";
  const m = /position (\d+)/.exec(msg) ?? /line (\d+) column (\d+)/.exec(msg);
  if (!m) return "";
  if (m.length === 3) return ` (linha ${m[1]}, coluna ${m[2]})`;
  const pos = Number(m[1]);
  const before = text.slice(0, pos);
  const line = before.split("\n").length;
  const col = pos - before.lastIndexOf("\n");
  return ` (linha ${line}, coluna ${col})`;
}

/** Carrega todos os arquivos. Lança ConfigError se algum for inválido. */
export function loadConfig(dir: string): { config: Config; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const raw: Partial<Record<Key, unknown>> = {};
  for (const key of KEYS) {
    const r = readConfigFile(dir, key);
    errors.push(...r.errors);
    warnings.push(...r.warnings);
    raw[key] = r.data;
  }
  if (errors.length > 0) throw new ConfigError(errors);
  const config = raw as Config;
  const cross = crossCheck(config);
  warnings.push(...cross.warnings);
  if (cross.errors.length > 0) throw new ConfigError(cross.errors);
  return { config: normalizeConfig(config), warnings };
}

export type ReloadListener = (config: Config, changed: Key) => void;

export class ConfigStore {
  private current: Config;
  private watcher: fs.FSWatcher | null = null;
  private timers = new Map<string, NodeJS.Timeout>();
  private listeners: ReloadListener[] = [];

  constructor(
    private readonly dir: string,
    private readonly log: Logger,
  ) {
    const { config, warnings } = loadConfig(dir);
    for (const w of warnings) log.aviso(w);
    this.current = config;
  }

  get config(): Config {
    return this.current;
  }

  onReload(fn: ReloadListener): void {
    this.listeners.push(fn);
  }

  /** Recarrega um arquivo. Devolve true se a nova versão foi aceita. */
  reload(key: Key): boolean {
    const file = CONFIG_FILES[key];
    const r = readConfigFile(this.dir, key);
    for (const w of r.warnings) this.log.aviso(w);
    if (r.errors.length > 0) {
      for (const e of r.errors) this.log.erro(e);
      this.log.erro(`${file} inválido: mantendo a versão anterior.`);
      return false;
    }
    const candidate = { ...this.current, [key]: r.data } as Config;
    const cross = crossCheck(candidate);
    for (const w of cross.warnings) this.log.aviso(w);
    if (cross.errors.length > 0) {
      for (const e of cross.errors) this.log.erro(e);
      this.log.erro(`${file} inválido: mantendo a versão anterior.`);
      return false;
    }
    this.current = normalizeConfig(candidate);
    this.log.info(`${file} recarregado. Vale para os próximos pedidos.`);
    for (const fn of this.listeners) fn(this.current, key);
    return true;
  }

  /** Observa config/ e recarrega o arquivo que mudar (com espera curta, porque editores salvam em etapas). */
  watch(debounceMs = 300): void {
    if (this.watcher) return;
    const byFile = new Map<string, Key>(KEYS.map((k) => [CONFIG_FILES[k], k]));
    this.watcher = fs.watch(this.dir, (_event, filename) => {
      const key = filename ? byFile.get(path.basename(filename.toString())) : undefined;
      if (!key) return;
      clearTimeout(this.timers.get(key));
      this.timers.set(
        key,
        setTimeout(() => {
          this.timers.delete(key);
          this.reload(key);
        }, debounceMs),
      );
    });
  }

  close(): void {
    this.watcher?.close();
    this.watcher = null;
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
  }
}
