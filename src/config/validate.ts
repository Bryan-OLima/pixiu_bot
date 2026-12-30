// Validação dos arquivos de config/ (ARCHITECTURE_BOT.md, seção 11, "Recarga e validação").
// Regra: mensagens de erro do blocklist nunca citam termos, só categoria e posição.
import { normalize } from "../text.js";
import {
  ROLES,
  type Action,
  type Actions,
  type Blocklist,
  type BlocklistCategory,
  type Commands,
  type Config,
  type Limits,
  type Messages,
  type Permissions,
  type Personas,
  type Settings,
} from "./types.js";

export interface Report {
  errors: string[];
  warnings: string[];
}

class Checker {
  readonly errors: string[] = [];
  readonly warnings: string[] = [];
  constructor(private readonly file: string) {}

  err(path: string, msg: string): void {
    this.errors.push(`${this.file}${path ? ` > ${path}` : ""}: ${msg}`);
  }
  warn(path: string, msg: string): void {
    this.warnings.push(`${this.file}${path ? ` > ${path}` : ""}: ${msg}`);
  }

  isObject(v: unknown, path: string): v is Record<string, unknown> {
    if (typeof v === "object" && v !== null && !Array.isArray(v)) return true;
    this.err(path, "precisa ser um objeto.");
    return false;
  }
  str(v: unknown, path: string, { allowEmpty = false } = {}): v is string {
    if (typeof v === "string" && (allowEmpty || v.trim().length > 0)) return true;
    this.err(path, "precisa ser um texto não vazio.");
    return false;
  }
  int(v: unknown, path: string, min = 0): v is number {
    if (typeof v === "number" && Number.isInteger(v) && v >= min) return true;
    this.err(path, `precisa ser um número inteiro maior ou igual a ${min}.`);
    return false;
  }
  strList(v: unknown, path: string, { nonEmpty = false } = {}): v is string[] {
    if (!Array.isArray(v) || v.some((x) => typeof x !== "string" || x.trim() === "")) {
      this.err(path, "precisa ser uma lista de textos não vazios.");
      return false;
    }
    if (nonEmpty && v.length === 0) {
      this.err(path, "precisa ter pelo menos um item.");
      return false;
    }
    return true;
  }
  report(): Report {
    return { errors: this.errors, warnings: this.warnings };
  }
}

export function validateActions(data: unknown): Report {
  const c = new Checker("actions.json");
  if (!c.isObject(data, "")) return c.report();
  if (!("pergunta" in data)) c.err("", 'falta a ação "pergunta" (fallback de mensagens com "?").');
  const seen = new Map<string, string>();
  for (const [id, raw] of Object.entries(data)) {
    if (!c.isObject(raw, id)) continue;
    const a = raw as Partial<Action>;
    if (c.strList(a.keywords, `${id}.keywords`)) {
      if (id !== "pergunta" && a.keywords!.length === 0) c.err(`${id}.keywords`, "precisa ter pelo menos uma palavra-chave.");
      for (const k of a.keywords!) {
        const n = normalize(k);
        if (n !== k) c.warn(`${id}.keywords`, `"${k}" será usada como "${n}" (minúsculas, sem acento).`);
        const other = seen.get(n);
        if (other && other !== id) c.err(`${id}.keywords`, `"${n}" já é palavra-chave de "${other}".`);
        seen.set(n, id);
      }
    }
    c.int(a.cooldownMs, `${id}.cooldownMs`, 0);
    c.int(a.maxTokens, `${id}.maxTokens`, 1);
    c.int(a.historySize, `${id}.historySize`, 0);
    if (a.maxChars !== undefined && a.maxChars !== null) c.int(a.maxChars, `${id}.maxChars`, 1);
    if ((a.historySize ?? 0) > 0) {
      c.int(a.maxAgeMin, `${id}.maxAgeMin`, 1);
      c.int(a.minMessages, `${id}.minMessages`, 0);
    }
    if (a.replyStyle !== "mention" && a.replyStyle !== "none") c.err(`${id}.replyStyle`, 'precisa ser "mention" ou "none".');
    if (a.gameContext !== undefined && typeof a.gameContext !== "boolean") c.err(`${id}.gameContext`, "precisa ser true ou false.");
    if (a.enabled !== undefined && typeof a.enabled !== "boolean") c.err(`${id}.enabled`, "precisa ser true ou false.");
    c.str(a.systemPrompt, `${id}.systemPrompt`);
  }
  return c.report();
}

export function validatePermissions(data: unknown): Report {
  const c = new Checker("permissions.json");
  if (!c.isObject(data, "")) return c.report();
  for (const [id, roles] of Object.entries(data)) {
    if (!Array.isArray(roles)) {
      c.err(id, "precisa ser uma lista de papéis.");
      continue;
    }
    for (const r of roles) {
      if (!(ROLES as readonly unknown[]).includes(r)) c.err(id, `papel inválido "${String(r)}". Válidos: ${ROLES.join(", ")}.`);
    }
  }
  return c.report();
}

export function validatePersonas(data: unknown): Report {
  const c = new Checker("personas.json");
  if (!c.isObject(data, "")) return c.report();
  const list = data.personas;
  if (!Array.isArray(list) || list.length === 0) {
    c.err("personas", "precisa ser uma lista com pelo menos uma persona.");
    return c.report();
  }
  const ids = new Set<string>();
  const triggers = new Map<string, string>();
  list.forEach((p: unknown, i) => {
    const path = `personas[${i}]`;
    if (!c.isObject(p, path)) return;
    if (c.str(p.id, `${path}.id`)) {
      if (ids.has(p.id)) c.err(`${path}.id`, `id "${p.id}" repetido.`);
      ids.add(p.id);
    }
    c.str(p.name, `${path}.name`);
    c.str(p.emoji, `${path}.emoji`);
    c.str(p.systemPrompt, `${path}.systemPrompt`);
    const words: string[] = [];
    if (c.str(p.properName, `${path}.properName`)) words.push(p.properName);
    if (c.strList(p.tags, `${path}.tags`)) words.push(...p.tags);
    for (const w of words) {
      const n = normalize(w);
      const other = triggers.get(n);
      if (other && other !== p.id) c.err(path, `a palavra "${n}" ativa duas personas ("${other}" e "${String(p.id)}").`);
      triggers.set(n, String(p.id));
    }
  });
  if (c.str(data.default, "default") && !ids.has(data.default)) c.err("default", `a persona padrão "${data.default}" não existe.`);
  return c.report();
}

export function validateMessages(data: unknown): Report {
  const c = new Checker("messages.json");
  if (!c.isObject(data, "")) return c.report();
  for (const key of ["cooldown", "quotaExhausted", "providerFailure", "blockedResponse", "underReview"] as const) {
    c.strList(data[key], key, { nonEmpty: true });
  }
  if (c.isObject(data.refusal, "refusal")) {
    for (const [k, v] of Object.entries(data.refusal)) c.strList(v, `refusal.${k}`, { nonEmpty: true });
    if (!("generica" in data.refusal)) c.err("refusal", 'falta a lista "generica" (reserva para persona sem frases).');
  }
  if (c.isObject(data.chatIdle, "chatIdle")) {
    for (const [k, v] of Object.entries(data.chatIdle)) c.strList(v, `chatIdle.${k}`, { nonEmpty: true });
  }
  if (c.str(data.chatIdleFallback, "chatIdleFallback") && c.isObject(data.chatIdle, "chatIdle")) {
    if (!(data.chatIdleFallback in data.chatIdle)) c.err("chatIdleFallback", `"${data.chatIdleFallback}" não tem frases em chatIdle.`);
  }
  if (c.isObject(data.optout, "optout")) {
    c.str(data.optout.ignore, "optout.ignore");
    c.str(data.optout.back, "optout.back");
  }
  if (Array.isArray(data.cooldown) && data.cooldown.some((s) => typeof s === "string" && !s.includes("{segundos}"))) {
    c.warn("cooldown", "há frase sem {segundos}.");
  }
  return c.report();
}

export function validateSettings(data: unknown): Report {
  const c = new Checker("settings.json");
  if (!c.isObject(data, "")) return c.report();
  if (c.isObject(data.twitch, "twitch") && c.str(data.twitch.botUsername, "twitch.botUsername")) {
    if (!/^[a-zA-Z0-9_]{3,25}$/.test(data.twitch.botUsername)) c.err("twitch.botUsername", "precisa ser o nome da conta (letras, números e _), sem @.");
  }
  c.int(data.keywordWindowWords, "keywordWindowWords", 1);
  const groups: Record<string, string[]> = {
    cooldowns: ["userMs", "globalPerMinute"],
    queue: ["maxItems", "decisionTimeoutMs"],
    text: ["requestMaxChars", "bufferMessageMaxChars", "replyContextChars", "responseMaxChars"],
    messages: ["globalMinIntervalMs", "quotaNoticeIntervalMin", "optoutConfirmIntervalMin"],
    alerts: ["level1SoundMuteMin"],
    retention: ["moderationDays", "logsDays"],
    helix: ["pollIntervalMin"],
    session: ["resumeWindowMin"],
  };
  for (const [group, keys] of Object.entries(groups)) {
    const g = data[group];
    if (!c.isObject(g, group)) continue;
    for (const k of keys) c.int(g[k], `${group}.${k}`, 1);
  }
  const text = data.text as Settings["text"] | undefined;
  if (text && typeof text.responseMaxChars === "number" && text.responseMaxChars > 500) {
    c.err("text.responseMaxChars", "a Twitch aceita no máximo 500 caracteres por mensagem.");
  }
  c.strList(data.baseRule, "baseRule", { nonEmpty: true });
  return c.report();
}

const MATCH_TYPES = ["palavra", "trecho", "regex"];

export function validateBlocklist(data: unknown): Report {
  const c = new Checker("blocklist.json");
  if (!c.isObject(data, "")) return c.report();
  for (const level of ["nivel1", "nivel2"] as const) {
    const cats = data[level];
    if (!c.isObject(cats, level)) continue;
    for (const [name, raw] of Object.entries(cats)) {
      const path = `${level}.${name}`;
      if (!c.isObject(raw, path)) continue;
      const cat = raw as Partial<BlocklistCategory>;
      if (!MATCH_TYPES.includes(String(cat.match))) c.err(`${path}.match`, `precisa ser um destes: ${MATCH_TYPES.join(", ")}.`);
      if (level === "nivel2" && cat.entrada !== "segurar" && cat.entrada !== "alertar") {
        c.err(`${path}.entrada`, 'precisa ser "segurar" ou "alertar".');
      }
      for (const field of ["termos", "permitidos"] as const) {
        const list = cat[field];
        if (list === undefined && field === "permitidos") continue;
        if (!Array.isArray(list) || list.some((t) => typeof t !== "string" || t.trim() === "")) {
          c.err(`${path}.${field}`, "precisa ser uma lista de textos não vazios.");
          continue;
        }
        // Nunca citar o termo: só a posição.
        const seen = new Set<string>();
        list.forEach((t, i) => {
          if (cat.match === "regex") {
            try {
              new RegExp(t, "iu");
            } catch {
              c.err(`${path}.${field}[${i}]`, "regex que não compila.");
            }
            return;
          }
          if (normalize(t) !== t) c.warn(`${path}.${field}[${i}]`, "termo não está em minúsculas/sem acento; será normalizado.");
          if (seen.has(normalize(t))) c.warn(`${path}.${field}[${i}]`, "termo repetido na categoria.");
          seen.add(normalize(t));
        });
      }
    }
  }
  return c.report();
}

const KINDS = ["gemini", "groq"];
const THINKING = ["default", "off", "low", "medium", "high"];

function validTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function validateLimits(data: unknown): Report {
  const c = new Checker("limits.json");
  if (!c.isObject(data, "")) return c.report();
  if (typeof data.charsPerToken !== "number" || data.charsPerToken <= 0) c.err("charsPerToken", "precisa ser um número maior que 0.");
  const list = data.providers;
  if (!Array.isArray(list) || list.length === 0) {
    c.err("providers", "precisa ser uma lista com pelo menos um provedor.");
    return c.report();
  }
  const ids = new Set<string>();
  list.forEach((p: unknown, i) => {
    const path = `providers[${i}]`;
    if (!c.isObject(p, path)) return;
    if (c.str(p.id, `${path}.id`)) {
      if (ids.has(p.id)) c.err(`${path}.id`, `id "${p.id}" repetido.`);
      ids.add(p.id);
    }
    if (!KINDS.includes(String(p.kind))) c.err(`${path}.kind`, `precisa ser um destes: ${KINDS.join(", ")}.`);
    c.strList(p.models, `${path}.models`, { nonEmpty: true });
    if (!THINKING.includes(String(p.thinking))) c.err(`${path}.thinking`, `precisa ser um destes: ${THINKING.join(", ")}.`);
    if (p.maxTokens !== null) c.int(p.maxTokens, `${path}.maxTokens`, 1);
    c.int(p.timeoutMs, `${path}.timeoutMs`, 500);
    if (c.isObject(p.daily, `${path}.daily`)) {
      const d = p.daily;
      if (d.unit !== "requests" && d.unit !== "tokens") c.err(`${path}.daily.unit`, 'precisa ser "requests" ou "tokens".');
      c.int(d.limit, `${path}.daily.limit`, 1);
      if (d.providerMax !== undefined && c.int(d.providerMax, `${path}.daily.providerMax`, 1) && typeof d.limit === "number" && d.limit > d.providerMax) {
        c.err(`${path}.daily.limit`, `não pode passar do teto do provedor (${d.providerMax}).`);
      }
      if (typeof d.thresholdPct !== "number" || d.thresholdPct <= 0 || d.thresholdPct > 100) {
        c.err(`${path}.daily.thresholdPct`, "precisa ser um número entre 1 e 100.");
      }
      if (c.isObject(d.reset, `${path}.daily.reset`)) {
        const r = d.reset;
        if (r.type === "daily") {
          if (!c.str(r.timeZone, `${path}.daily.reset.timeZone`) || !validTimeZone(String(r.timeZone))) {
            c.err(`${path}.daily.reset.timeZone`, 'fuso inválido (ex.: "America/Los_Angeles").');
          }
        } else if (r.type !== "rolling24h") c.err(`${path}.daily.reset.type`, 'precisa ser "daily" ou "rolling24h".');
      }
    }
    if (c.isObject(p.pause, `${path}.pause`)) {
      c.int(p.pause.on429Ms, `${path}.pause.on429Ms`, 1000);
      c.int(p.pause.failuresInRow, `${path}.pause.failuresInRow`, 1);
      c.int(p.pause.failurePauseMs, `${path}.pause.failurePauseMs`, 1000);
    }
  });
  return c.report();
}

/** Nomes que não podem virar comando (opt-out é fixo). */
export const RESERVED_COMMANDS = ["ignorar", "voltar"];

export function validateCommands(data: unknown): Report {
  const c = new Checker("commands.json");
  if (!c.isObject(data, "")) return c.report();
  if (!Array.isArray(data.commands)) {
    c.err("commands", "precisa ser uma lista (pode ser vazia).");
    return c.report();
  }
  const names = new Set<string>();
  data.commands.forEach((raw: unknown, i) => {
    const path = `commands[${i}]`;
    if (!c.isObject(raw, path)) return;
    const cmd = raw as Record<string, unknown>;
    if (c.str(cmd.name, `${path}.name`)) {
      const n = String(cmd.name);
      if (!/^[a-z0-9_]{1,25}$/.test(n)) c.err(`${path}.name`, `"${n}": use só letras minúsculas sem acento, números e _, sem o "!".`);
      if (RESERVED_COMMANDS.includes(n)) c.err(`${path}.name`, `"!${n}" é do opt-out e não pode ser usado.`);
      if (names.has(n)) c.err(`${path}.name`, `"!${n}" repetido.`);
      names.add(n);
    }
    if (cmd.type === "texto") {
      if (!c.str(cmd.text, `${path}.text`) || !String(cmd.text).trim()) c.err(`${path}.text`, "o comando de texto precisa de uma resposta.");
    } else if (cmd.type === "acao") {
      c.str(cmd.action, `${path}.action`);
      if (cmd.persona !== undefined && cmd.persona !== null && typeof cmd.persona !== "string") c.err(`${path}.persona`, "precisa ser o id de uma persona ou vazio.");
    } else c.err(`${path}.type`, 'precisa ser "texto" ou "acao".');
    if (cmd.enabled !== undefined && typeof cmd.enabled !== "boolean") c.err(`${path}.enabled`, "precisa ser true ou false.");
    c.int(cmd.cooldownMs, `${path}.cooldownMs`, 0);
    if (!Array.isArray(cmd.roles)) c.err(`${path}.roles`, "precisa ser uma lista de papéis.");
    else for (const r of cmd.roles) if (!(ROLES as readonly unknown[]).includes(r)) c.err(`${path}.roles`, `papel inválido "${String(r)}".`);
  });
  return c.report();
}

export const FILE_VALIDATORS: Record<keyof Config, (data: unknown) => Report> = {
  limits: validateLimits,
  actions: validateActions,
  permissions: validatePermissions,
  personas: validatePersonas,
  messages: validateMessages,
  settings: validateSettings,
  blocklist: validateBlocklist,
  commands: validateCommands,
};

/** Regras entre arquivos (itens 19 e 20 da revisão). Avisos, não erros. */
export function crossCheck(cfg: Config): Report {
  const warnings: string[] = [];
  const errors: string[] = [];
  for (const id of Object.keys(cfg.actions)) {
    if (!(id in cfg.permissions)) {
      warnings.push(`permissions.json: a ação "${id}" não tem permissão definida; só o broadcaster pode usar.`);
    }
  }
  for (const id of Object.keys(cfg.permissions)) {
    if (!(id in cfg.actions)) warnings.push(`permissions.json: a ação "${id}" não existe em actions.json; a permissão será ignorada.`);
  }
  const personaIds = new Set(cfg.personas.personas.map((p) => p.id));
  for (const id of Object.keys(cfg.messages.refusal)) {
    if (id !== "generica" && !personaIds.has(id)) warnings.push(`messages.json > refusal: "${id}" não é uma persona cadastrada.`);
  }
  for (const id of Object.keys(cfg.messages.chatIdle)) {
    if (!personaIds.has(id)) warnings.push(`messages.json > chatIdle: "${id}" não é uma persona cadastrada.`);
  }
  // Palavra que chama persona não pode ser palavra-chave de ação (o pedido ficaria ambíguo; marco 8).
  const keywordOf = new Map<string, string>();
  for (const [id, a] of Object.entries(cfg.actions)) for (const k of a.keywords) keywordOf.set(normalize(k), id);
  for (const p of cfg.personas.personas) {
    for (const w of [p.properName, ...p.tags]) {
      const action = keywordOf.get(normalize(w));
      if (action) errors.push(`personas.json: a palavra "${normalize(w)}" da persona "${p.id}" já é palavra-chave da ação "${action}".`);
    }
  }
  for (const cmd of cfg.commands.commands) {
    if (cmd.type !== "acao") continue;
    if (cmd.action && !(cmd.action in cfg.actions)) errors.push(`commands.json: "!${cmd.name}" dispara a ação "${cmd.action}", que não existe.`);
    if (cmd.persona && !personaIds.has(cmd.persona)) errors.push(`commands.json: "!${cmd.name}" usa a persona "${cmd.persona}", que não existe.`);
  }
  if (!personaIds.has(cfg.messages.chatIdleFallback)) {
    errors.push(`messages.json > chatIdleFallback: "${cfg.messages.chatIdleFallback}" não é uma persona cadastrada.`);
  }
  return { errors, warnings };
}

/** Normaliza palavras-chave, tags e nomes, para o resto do bot comparar direto. */
export function normalizeConfig(cfg: Config): Config {
  const actions: Actions = {};
  for (const [id, a] of Object.entries(cfg.actions)) actions[id] = { ...a, keywords: a.keywords.map(normalize) };
  const personas: Personas = {
    ...cfg.personas,
    personas: cfg.personas.personas.map((p) => ({ ...p, properName: normalize(p.properName), tags: p.tags.map(normalize) })),
  };
  return {
    ...cfg,
    actions,
    personas,
    permissions: cfg.permissions as Permissions,
    messages: cfg.messages as Messages,
    blocklist: cfg.blocklist as Blocklist,
    limits: cfg.limits as Limits,
    commands: cfg.commands as Commands,
  };
}
