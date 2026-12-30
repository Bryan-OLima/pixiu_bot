// Gravação segura de config/ pela página Configurações (marco 8, etapa 1).
import fs from "node:fs";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { saveConfig } from "../src/config/save.js";
import { ConfigStore } from "../src/config/store.js";
import { writeFileAtomic } from "../src/fsutil.js";
import { Logger } from "../src/logger.js";
import { paths } from "../src/paths.js";
import { LoginLimiter, SessionStore, hashPassword } from "../src/web/auth.js";
import { createApp } from "../src/web/server.js";
import { actionsSection } from "../src/web/sections/actions.js";
import { personasSection } from "../src/web/sections/personas.js";
import { messagesSection } from "../src/web/sections/messages.js";
import { limitsSection } from "../src/web/sections/limits.js";
import { OptOutStore } from "../src/bot/optout.js";
import { commandsSection } from "../src/web/sections/commands.js";
import { mountOptout } from "../src/web/optout.js";
import { mountSettings, type SettingsSection } from "../src/web/settings.js";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const c of cleanups.splice(0)) c();
});
const quiet = (): Logger => new Logger({ dir: null, console: false });

function copyConfig(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pixiu-save-"));
  cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const f of fs.readdirSync(paths.config)) fs.copyFileSync(path.join(paths.config, f), path.join(dir, f));
  return dir;
}
const readJson = (dir: string, f: string): any => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

describe("writeFileAtomic", () => {
  it("cria a pasta, grava e não deixa .tmp", () => {
    const dir = copyConfig();
    const f = path.join(dir, "sub", "x.json");
    writeFileAtomic(f, "{}");
    expect(fs.readFileSync(f, "utf8")).toBe("{}");
    expect(fs.existsSync(`${f}.tmp`)).toBe(false);
  });
});

describe("saveConfig", () => {
  it("válido: guarda .bak, grava, recarrega e não deixa .tmp", () => {
    const dir = copyConfig();
    const store = new ConfigStore(dir, quiet());
    const before = fs.readFileSync(path.join(dir, "messages.json"), "utf8");
    const messages = clone(readJson(dir, "messages.json"));
    const firstKey = Object.keys(messages)[0]!;
    const r = saveConfig(dir, store, { messages });
    expect(r).toEqual({ ok: true });
    expect(fs.readFileSync(path.join(dir, "messages.json.bak"), "utf8")).toBe(before);
    expect(fs.existsSync(path.join(dir, "messages.json.tmp"))).toBe(false);
    expect(readJson(dir, "messages.json")[firstKey]).toEqual(messages[firstKey]);
  });

  it("valor novo passa a valer na hora", () => {
    const dir = copyConfig();
    const store = new ConfigStore(dir, quiet());
    const settings = clone(readJson(dir, "settings.json"));
    settings.keywordWindowWords = 7;
    expect(saveConfig(dir, store, { settings }).ok).toBe(true);
    expect(store.config.settings.keywordWindowWords).toBe(7);
  });

  it("inválido no arquivo: devolve os erros e não grava nada", () => {
    const dir = copyConfig();
    const store = new ConfigStore(dir, quiet());
    const before = fs.readFileSync(path.join(dir, "personas.json"), "utf8");
    const r = saveConfig(dir, store, { personas: { personas: "não é lista" } });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.length).toBeGreaterThan(0);
    expect(fs.readFileSync(path.join(dir, "personas.json"), "utf8")).toBe(before);
    expect(fs.existsSync(path.join(dir, "personas.json.bak"))).toBe(false);
  });

  it("inválido entre arquivos (referência quebrada): recusado sem gravar", () => {
    const dir = copyConfig();
    const store = new ConfigStore(dir, quiet());
    const before = fs.readFileSync(path.join(dir, "personas.json"), "utf8");
    const personas = clone(readJson(dir, "personas.json"));
    personas.personas = personas.personas.filter((p: any) => p.id !== "rabugento");
    expect(saveConfig(dir, store, { personas }).ok).toBe(false);
    expect(fs.readFileSync(path.join(dir, "personas.json"), "utf8")).toBe(before);
    expect(store.config.personas.personas.some((p) => p.id === "rabugento")).toBe(true);
  });

  it("a lista de bloqueio nunca é gravada pela página", () => {
    const dir = copyConfig();
    const store = new ConfigStore(dir, quiet());
    const before = fs.readFileSync(path.join(dir, "blocklist.json"), "utf8");
    const r = saveConfig(dir, store, { blocklist: readJson(dir, "blocklist.json") });
    expect(r.ok).toBe(false);
    expect(fs.readFileSync(path.join(dir, "blocklist.json"), "utf8")).toBe(before);
  });
});

describe("rotas /api/config", () => {
  async function boot(sections: Record<string, SettingsSection>) {
    const dir = copyConfig();
    const store = new ConfigStore(dir, quiet());
    const app = createApp({
      webDir: paths.web,
      sessions: new SessionStore(path.join(dir, "sessions.json")),
      limiter: new LoginLimiter(),
      getPasswordHash: () => hashPassword("senha-de-teste"),
      getStatus: () => ({ bot: "b", channel: "c", uptimeSec: 1, url: null, chips: {}, alertsPending: 0, currentSession: "s" }),
      onShutdown: () => {},
      log: quiet(),
      extend: (api) => mountSettings(api, { dir, store, sections, now: () => Date.UTC(2026, 11, 30, 12) }),
    });
    const server: Server = await new Promise((r) => {
      const s = app.listen(0, "127.0.0.1", () => r(s));
    });
    cleanups.push(() => server.close());
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const login = await fetch(base + "/api/login", { method: "POST", headers: { "content-type": "application/json", origin: base }, body: JSON.stringify({ password: "senha-de-teste" }) });
    const cookie = (login.headers.get("set-cookie") ?? "").split(";")[0]!;
    const put = (p: string, body: unknown, headers: Record<string, string> = {}) =>
      fetch(base + p, { method: "PUT", headers: { "content-type": "application/json", origin: base, cookie, ...headers }, body: JSON.stringify(body) });
    return { base, cookie, put, dir, store };
  }
  const wordsSection: SettingsSection = {
    read: (c) => ({ keywordWindowWords: c.settings.keywordWindowWords }),
    toFiles: (body, raw) => {
      const n = (body as { keywordWindowWords?: unknown })?.keywordWindowWords;
      if (typeof n !== "number") return null;
      return { settings: { ...raw("settings"), keywordWindowWords: n } };
    },
  };

  it("pedem login", async () => {
    const s = await boot({ words: wordsSection });
    const r = await fetch(s.base + "/api/config/words");
    expect(r.status).toBe(401);
  });

  it("seção desconhecida ou não ligada: 404", async () => {
    const s = await boot({});
    for (const name of ["words", "blocklist", "settings", "__proto__", "toString"]) {
      const r = await fetch(s.base + "/api/config/" + name, { headers: { cookie: s.cookie } });
      expect(r.status).toBe(404);
    }
  });

  it("GET devolve a seção; PUT válido grava e responde savedAt", async () => {
    const s = await boot({ words: wordsSection });
    const g = await fetch(s.base + "/api/config/words", { headers: { cookie: s.cookie } });
    expect(await g.json()).toEqual({ keywordWindowWords: 5 });
    const r = await s.put("/api/config/words", { keywordWindowWords: 6 });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, savedAt: "2026-12-30T12:00:00.000Z" });
    expect(s.store.config.settings.keywordWindowWords).toBe(6);
  });

  it("PUT recusado pela validação: 422 com a lista de erros", async () => {
    const s = await boot({ words: wordsSection });
    const r = await s.put("/api/config/words", { keywordWindowWords: -3 });
    expect(r.status).toBe(422);
    const b = await r.json();
    expect(b.error).toBe("invalid_config");
    expect(b.errors.length).toBeGreaterThan(0);
    expect(s.store.config.settings.keywordWindowWords).toBe(5);
  });

  it("corpo mal formado: 400; origem diferente: 403", async () => {
    const s = await boot({ words: wordsSection });
    expect((await s.put("/api/config/words", { outra: 1 })).status).toBe(400);
    expect((await s.put("/api/config/words", { keywordWindowWords: 6 }, { origin: "http://evil.test" })).status).toBe(403);
  });

  it("aceita corpo maior que 16 KB nas rotas de config", async () => {
    const s = await boot({ words: wordsSection });
    const r = await s.put("/api/config/words", { keywordWindowWords: 6, pad: "x".repeat(40_000) });
    expect(r.status).toBe(200);
  });
});

describe("seção ações e permissões", () => {
  async function boot() {
    const dir = copyConfig();
    const store = new ConfigStore(dir, quiet());
    const app = createApp({
      webDir: paths.web,
      sessions: new SessionStore(path.join(dir, "sessions.json")),
      limiter: new LoginLimiter(),
      getPasswordHash: () => hashPassword("senha-de-teste"),
      getStatus: () => ({ bot: "b", channel: "c", uptimeSec: 1, url: null, chips: {}, alertsPending: 0, currentSession: "s" }),
      onShutdown: () => {},
      log: quiet(),
      extend: (api) => mountSettings(api, { dir, store, sections: { actions: actionsSection } }),
    });
    const server: Server = await new Promise((r) => {
      const s = app.listen(0, "127.0.0.1", () => r(s));
    });
    cleanups.push(() => server.close());
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const login = await fetch(base + "/api/login", { method: "POST", headers: { "content-type": "application/json", origin: base }, body: JSON.stringify({ password: "senha-de-teste" }) });
    const cookie = (login.headers.get("set-cookie") ?? "").split(";")[0]!;
    const get = async () => (await fetch(base + "/api/config/actions", { headers: { cookie } })).json();
    const put = (body: unknown) => fetch(base + "/api/config/actions", { method: "PUT", headers: { "content-type": "application/json", origin: base, cookie }, body: JSON.stringify(body) });
    return { dir, store, get, put };
  }

  it("GET traz as ações, os papéis editáveis (sem broadcaster) e os cooldowns", async () => {
    const s = await boot();
    const d = await s.get();
    expect(d.roles).toEqual(["todos", "inscritos", "vips", "mods"]);
    expect(d.actions.find((a: any) => a.id === "enquete")).toEqual({ id: "enquete", enabled: true, cooldownMs: 45000, roles: ["mods"] });
    expect(d.cooldowns).toEqual({ userMs: 60000, globalPerMinute: 5 });
  });

  it("PUT grava liga/desliga, cooldown e papéis; o resto dos arquivos fica igual", async () => {
    const s = await boot();
    const d = await s.get();
    const promptBefore = readJson(s.dir, "actions.json").enquete.systemPrompt;
    const baseRule = readJson(s.dir, "settings.json").baseRule;
    for (const a of d.actions) if (a.id === "enquete") Object.assign(a, { enabled: false, cooldownMs: 30000, roles: ["todos"] });
    d.cooldowns.userMs = 90000;
    const r = await s.put({ actions: d.actions, cooldowns: d.cooldowns });
    expect(r.status).toBe(200);
    const actions = readJson(s.dir, "actions.json");
    expect(actions.enquete).toMatchObject({ enabled: false, cooldownMs: 30000, systemPrompt: promptBefore });
    expect(readJson(s.dir, "permissions.json").enquete).toEqual(["todos"]);
    expect(readJson(s.dir, "settings.json").baseRule).toEqual(baseRule);
    expect(s.store.config.settings.cooldowns.userMs).toBe(90000);
    expect(s.store.config.actions.enquete!.enabled).toBe(false);
  });

  it("papel desconhecido, ação inexistente ou broadcaster no corpo: 400", async () => {
    const s = await boot();
    const d = await s.get();
    const bad = (mut: (a: any[]) => void) => {
      const copy = JSON.parse(JSON.stringify(d.actions));
      mut(copy);
      return s.put({ actions: copy, cooldowns: d.cooldowns });
    };
    expect((await bad((a) => (a[0].roles = ["admin"]))).status).toBe(400);
    expect((await bad((a) => (a[0].roles = ["broadcaster"]))).status).toBe(400);
    expect((await bad((a) => a.push({ id: "nova", enabled: true, cooldownMs: 1, roles: [] }))).status).toBe(400);
  });

  it("valor que a validação recusa: 422 e nada muda", async () => {
    const s = await boot();
    const d = await s.get();
    const before = fs.readFileSync(path.join(s.dir, "actions.json"), "utf8");
    d.actions[0].cooldownMs = 1.5;
    const r = await s.put({ actions: d.actions, cooldowns: d.cooldowns });
    expect(r.status).toBe(422);
    expect(fs.readFileSync(path.join(s.dir, "actions.json"), "utf8")).toBe(before);
  });
});

async function bootSection(name: string, section: SettingsSection) {
  const dir = copyConfig();
  const store = new ConfigStore(dir, quiet());
  const app = createApp({
    webDir: paths.web,
    sessions: new SessionStore(path.join(dir, "sessions.json")),
    limiter: new LoginLimiter(),
    getPasswordHash: () => hashPassword("senha-de-teste"),
    getStatus: () => ({ bot: "b", channel: "c", uptimeSec: 1, url: null, chips: {}, alertsPending: 0, currentSession: "s" }),
    onShutdown: () => {},
    log: quiet(),
    extend: (api) => mountSettings(api, { dir, store, sections: { [name]: section } }),
  });
  const server: Server = await new Promise((r) => {
    const s = app.listen(0, "127.0.0.1", () => r(s));
  });
  cleanups.push(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const login = await fetch(base + "/api/login", { method: "POST", headers: { "content-type": "application/json", origin: base }, body: JSON.stringify({ password: "senha-de-teste" }) });
  const cookie = (login.headers.get("set-cookie") ?? "").split(";")[0]!;
  const get = async (): Promise<any> => (await fetch(base + "/api/config/" + name, { headers: { cookie } })).json();
  const put = (body: unknown) => fetch(base + "/api/config/" + name, { method: "PUT", headers: { "content-type": "application/json", origin: base, cookie }, body: JSON.stringify(body) });
  return { dir, store, get, put };
}

describe("seção personas", () => {
  const nova = { id: "pirata", name: "Barbarroxa, o pirata", properName: "barbarroxa", emoji: "🏴‍☠️", tags: ["pirata", "marujo"], systemPrompt: "Você é um pirata." };

  it("GET traz padrão e personas, sem a regra base", async () => {
    const s = await bootSection("personas", personasSection);
    const d = await s.get();
    expect(d.default).toBe("narrador");
    expect(d.personas.map((p: any) => p.id)).toEqual(["narrador", "npc", "rabugento"]);
    expect(JSON.stringify(d)).not.toContain("baseRule");
  });

  it("criar persona, trocar a padrão e editar o system prompt", async () => {
    const s = await bootSection("personas", personasSection);
    const d = await s.get();
    d.personas[1].systemPrompt += " Fale de hidromel.";
    const r = await s.put({ default: "pirata", personas: [...d.personas, nova] });
    expect(r.status).toBe(200);
    expect(s.store.config.personas.default).toBe("pirata");
    expect(s.store.config.personas.personas.find((p) => p.id === "npc")!.systemPrompt).toContain("hidromel");
    expect(readJson(s.dir, "personas.json").personas).toHaveLength(4);
  });

  it("palavra repetida entre personas ou igual a palavra-chave de ação: 422", async () => {
    const s = await bootSection("personas", personasSection);
    const d = await s.get();
    const r1 = await s.put({ default: d.default, personas: [...d.personas, { ...nova, tags: ["velho"] }] });
    expect(r1.status).toBe(422);
    const r2 = await s.put({ default: d.default, personas: [...d.personas, { ...nova, tags: ["resumo"] }] });
    expect(r2.status).toBe(422);
    expect((await r2.json()).errors.join(" ")).toContain('ação "resumo"');
  });

  it("remover a persona do chat parado (chatIdleFallback): 422", async () => {
    const s = await bootSection("personas", personasSection);
    const d = await s.get();
    const r = await s.put({ default: d.default, personas: d.personas.filter((p: any) => p.id !== "rabugento") });
    expect(r.status).toBe(422);
  });

  it("campo faltando: 400; campo extra não vai para o arquivo", async () => {
    const s = await bootSection("personas", personasSection);
    const d = await s.get();
    const { emoji: _e, ...semEmoji } = nova;
    expect((await s.put({ default: d.default, personas: [...d.personas, semEmoji] })).status).toBe(400);
    expect((await s.put({ default: d.default, personas: [...d.personas, { ...nova, extra: "x" }] })).status).toBe(200);
    expect(readJson(s.dir, "personas.json").personas[3].extra).toBeUndefined();
  });
});

describe("seção frases", () => {
  it("GET traz as frases e as personas (para os grupos)", async () => {
    const s = await bootSection("messages", messagesSection);
    const d = await s.get();
    expect(d.messages.cooldown.length).toBeGreaterThan(0);
    expect(d.personas.map((p: any) => p.id)).toEqual(["narrador", "npc", "rabugento"]);
  });

  it("PUT grava a coleção alterada e descarta grupo vazio", async () => {
    const s = await bootSection("messages", messagesSection);
    const d = await s.get();
    d.messages.cooldown = ["Calma, {usuario}! Faltam {segundos}s."];
    d.messages.refusal.npc = [];
    const r = await s.put({ messages: d.messages });
    expect(r.status).toBe(200);
    const file = readJson(s.dir, "messages.json");
    expect(file.cooldown).toEqual(["Calma, {usuario}! Faltam {segundos}s."]);
    expect(file.refusal.npc).toBeUndefined();
    expect(file.refusal.generica.length).toBeGreaterThan(0);
  });

  it("lista obrigatória vazia ou sem a recusa genérica: 422", async () => {
    const s = await bootSection("messages", messagesSection);
    const d = await s.get();
    expect((await s.put({ messages: { ...d.messages, underReview: [] } })).status).toBe(422);
    const { generica: _g, ...semGenerica } = d.messages.refusal;
    expect((await s.put({ messages: { ...d.messages, refusal: semGenerica } })).status).toBe(422);
  });

  it("corpo sem optout: 400", async () => {
    const s = await bootSection("messages", messagesSection);
    const d = await s.get();
    const { optout: _o, ...sem } = d.messages;
    expect((await s.put({ messages: sem })).status).toBe(400);
  });
});

describe("seção limites", () => {
  it("GET traz orçamento, teto do plano e fila", async () => {
    const s = await bootSection("limits", limitsSection);
    const d = await s.get();
    expect(d.providers[0]).toMatchObject({ id: "gemini", limit: 500, providerMax: 500, thresholdPct: 95, reset: "daily" });
    expect(d.queue).toEqual({ maxItems: 5, decisionTimeoutMs: 30000 });
  });

  it("PUT grava orçamento e fila, sem mexer no resto", async () => {
    const s = await bootSection("limits", limitsSection);
    const d = await s.get();
    const models = readJson(s.dir, "limits.json").providers[0].models;
    const r = await s.put({ providers: [{ id: "gemini", limit: 300, thresholdPct: 90 }], queue: { maxItems: 3, decisionTimeoutMs: 45000 } });
    expect(r.status).toBe(200);
    const g = readJson(s.dir, "limits.json").providers[0];
    expect(g.daily).toMatchObject({ limit: 300, thresholdPct: 90, providerMax: 500 });
    expect(g.models).toEqual(models);
    expect(s.store.config.settings.queue).toEqual({ maxItems: 3, decisionTimeoutMs: 45000 });
    expect(d.providers).toHaveLength(2);
  });

  it("acima do teto do plano: 422; provedor inexistente: 400", async () => {
    const s = await bootSection("limits", limitsSection);
    const q = { maxItems: 5, decisionTimeoutMs: 30000 };
    const r = await s.put({ providers: [{ id: "groq", limit: 101, thresholdPct: 95 }], queue: q });
    expect(r.status).toBe(422);
    expect((await r.json()).errors.join(" ")).toContain("teto do provedor (100)");
    expect((await s.put({ providers: [{ id: "outro", limit: 1, thresholdPct: 95 }], queue: q })).status).toBe(400);
  });
});

describe("opt-out pela página", () => {
  async function boot() {
    const dir = copyConfig();
    const optout = new OptOutStore(path.join(dir, "optout.json"));
    optout.apply("ignore", "11", "Zeca", 0, 0);
    optout.apply("ignore", "22", "Ana", 0, 0);
    const app = createApp({
      webDir: paths.web,
      sessions: new SessionStore(path.join(dir, "sessions.json")),
      limiter: new LoginLimiter(),
      getPasswordHash: () => hashPassword("senha-de-teste"),
      getStatus: () => ({ bot: "b", channel: "c", uptimeSec: 1, url: null, chips: {}, alertsPending: 0, currentSession: "s" }),
      onShutdown: () => {},
      log: quiet(),
      extend: (api) => mountOptout(api, optout),
    });
    const server: Server = await new Promise((r) => {
      const s = app.listen(0, "127.0.0.1", () => r(s));
    });
    cleanups.push(() => server.close());
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const login = await fetch(base + "/api/login", { method: "POST", headers: { "content-type": "application/json", origin: base }, body: JSON.stringify({ password: "senha-de-teste" }) });
    const cookie = (login.headers.get("set-cookie") ?? "").split(";")[0]!;
    return { dir, optout, base, cookie };
  }

  it("lista em ordem de nome e remove; o arquivo acompanha", async () => {
    const s = await boot();
    const list = await (await fetch(s.base + "/api/optout", { headers: { cookie: s.cookie } })).json();
    expect(list.users).toEqual([{ id: "22", name: "Ana" }, { id: "11", name: "Zeca" }]);
    const r = await fetch(s.base + "/api/optout/11", { method: "DELETE", headers: { cookie: s.cookie, origin: s.base } });
    expect(r.status).toBe(200);
    expect(s.optout.has("11")).toBe(false);
    expect(new OptOutStore(path.join(s.dir, "optout.json")).has("11")).toBe(false);
  });

  it("quem não está na lista: 404; sem origem: 403; sem login: 401", async () => {
    const s = await boot();
    expect((await fetch(s.base + "/api/optout/99", { method: "DELETE", headers: { cookie: s.cookie, origin: s.base } })).status).toBe(404);
    expect((await fetch(s.base + "/api/optout/22", { method: "DELETE", headers: { cookie: s.cookie } })).status).toBe(403);
    expect((await fetch(s.base + "/api/optout")).status).toBe(401);
    expect(s.optout.has("22")).toBe(true);
  });
});

describe("seção comandos de texto", () => {
  const cmd = { name: "!Discord", enabled: true, cooldownMs: 30000, roles: ["todos"], text: "Entra lá!" };

  it("PUT grava em commands.json (nome sem ! e minúsculo) e GET devolve", async () => {
    const s = await bootSection("commands-text", commandsSection("texto"));
    expect((await s.get()).commands).toEqual([]);
    const r = await s.put({ commands: [cmd] });
    expect(r.status).toBe(200);
    expect(readJson(s.dir, "commands.json").commands).toEqual([{ name: "discord", type: "texto", enabled: true, cooldownMs: 30000, roles: ["todos"], text: "Entra lá!" }]);
    expect((await s.get()).commands[0].name).toBe("discord");
  });

  it("nome do opt-out, repetido ou inválido, ou resposta vazia: 422", async () => {
    const s = await bootSection("commands-text", commandsSection("texto"));
    for (const bad of [[{ ...cmd, name: "ignorar" }], [cmd, cmd], [{ ...cmd, name: "com espaço" }], [{ ...cmd, text: "  " }]]) {
      expect((await s.put({ commands: bad })).status).toBe(422);
    }
    expect((await s.put({ commands: [{ ...cmd, roles: ["broadcaster"] }] })).status).toBe(400);
  });

  it("mantém os comandos com IA ao salvar os de texto", async () => {
    const s = await bootSection("commands-text", commandsSection("texto"));
    fs.writeFileSync(path.join(s.dir, "commands.json"), JSON.stringify({ commands: [{ name: "resumo", type: "acao", action: "resumo", persona: null, cooldownMs: 0, roles: ["todos"] }] }));
    s.store.reload("commands");
    expect((await s.put({ commands: [cmd] })).status).toBe(200);
    expect(readJson(s.dir, "commands.json").commands.map((c: any) => c.name)).toEqual(["discord", "resumo"]);
  });
});

describe("seção comandos com IA", () => {
  const cmd = { name: "resumao", enabled: true, cooldownMs: 60000, roles: ["inscritos"], action: "resumo", persona: "" };

  it("PUT grava ação e persona (vazia vira null); GET traz ações e personas", async () => {
    const s = await bootSection("commands-ai", commandsSection("acao"));
    const d = await s.get();
    expect(d.actions).toContain("resumo");
    expect(d.personas.length).toBe(3);
    expect((await s.put({ commands: [cmd] })).status).toBe(200);
    expect(readJson(s.dir, "commands.json").commands[0]).toEqual({ name: "resumao", type: "acao", enabled: true, cooldownMs: 60000, roles: ["inscritos"], action: "resumo", persona: null });
  });

  it("ação ou persona inexistente: 422", async () => {
    const s = await bootSection("commands-ai", commandsSection("acao"));
    expect((await s.put({ commands: [{ ...cmd, action: "danca" }] })).status).toBe(422);
    expect((await s.put({ commands: [{ ...cmd, persona: "pirata" }] })).status).toBe(422);
  });
});
