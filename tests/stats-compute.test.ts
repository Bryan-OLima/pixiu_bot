// Cálculo da dashboard e rotas /api/sessions, /api/stats e /api/quota. Eventos falsos, sem rede externa.
import fs from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { UsageTracker } from "../src/ai/usage.js";
import type { Config, ProviderLimits } from "../src/config/types.js";
import { computeStats, sessionStart } from "../src/stats/compute.js";
import type { StatsAttempt, StatsEvent, StatsLine, StatsOutcome } from "../src/stats/events.js";
import { StatsLog } from "../src/stats/log.js";
import { computeQuota, nextReset } from "../src/stats/quota.js";
import { LoginLimiter, SessionStore, hashPassword } from "../src/web/auth.js";
import { createApp } from "../src/web/server.js";
import { listSessions, mountStats } from "../src/web/stats.js";
import { paths } from "../src/paths.js";

const START = Date.UTC(2026, 11, 29, 22, 0, 0);
const ok = (provider: string, latencyMs = 500, tokensIn = 1000, tokensOut = 50): StatsAttempt => ({ provider, error: null, latencyMs, tokensIn, tokensOut });
const fail = (provider: string, error: StatsAttempt["error"], latencyMs = 8000): StatsAttempt => ({ provider, error, latencyMs, tokensIn: null, tokensOut: null });

function ev(outcome: StatsOutcome, over: Partial<StatsEvent> = {}, minutes = 0): StatsEvent {
  return { ts: new Date(START + minutes * 60_000).toISOString(), action: "resumo", persona: "narrador", user: "fulano", outcome, provider: null, attempts: [], skipped: [], ...over };
}

const personas = [
  { id: "narrador", name: "Narrador" },
  { id: "npc", name: "NPC" },
  { id: "velho", name: "Velho" },
];

function run(lines: StatsLine[], extra: { optout?: string[]; now?: number } = {}) {
  return computeStats({
    session: "2026-12-29_190000",
    startedAt: START,
    now: extra.now ?? START + 40 * 60_000,
    lines,
    providerIds: ["gemini", "groq"],
    personas,
    defaultPersona: "narrador",
    optoutNames: new Set(extra.optout ?? []),
  });
}

describe("computeStats", () => {
  const lines: StatsLine[] = [
    ev("ok", { provider: "gemini", attempts: [ok("gemini", 600)] }, 1),
    ev("ok", { provider: "groq", action: "explica", persona: "npc", user: "beltrano", attempts: [fail("gemini", "timeout"), ok("groq", 400, 900, 40)] }, 2),
    ev("ok", { provider: "groq", user: "beltrano", attempts: [ok("groq", 300)], skipped: ["gemini"] }, 20),
    ev("review_approved", { provider: "gemini", attempts: [ok("gemini")] }, 21),
    ev("cooldown_user", {}, 22),
    ev("cooldown_action", {}, 22),
    ev("cooldown_global", {}, 22),
    ev("denied", { action: "enquete" }, 23),
    ev("idle", {}, 23),
    ev("blocked_input", {}, 24),
    ev("blocked_output", { attempts: [ok("gemini")] }, 24),
    ev("blocked_output", { attempts: [{ ...ok("gemini"), error: "recusa", tokensIn: null, tokensOut: null }] }, 24),
    ev("review_rejected", { attempts: [ok("gemini")] }, 25),
    ev("review_expired", {}, 25),
    ev("queue_full", {}, 25),
    ev("quota_error", { attempts: [fail("gemini", "429", 200), fail("groq", "erro", 100)] }, 26),
    { ts: new Date(START + 30 * 60_000).toISOString(), type: "restart" },
  ];

  it("totais e quebra seguem as definições (total = ok + cooldown + negados + mod/cota)", () => {
    const s = run(lines);
    expect(s.requests).toEqual({ total: 16, ok: 4, cooldown: 3, denied: 2, modQuota: 7 });
    expect(s.blocks).toEqual({
      cooldown: { total: 3, user: 1, action: 1, global: 1 },
      denied: { total: 2, permission: 1, idle: 1 },
      blockedInput: { total: 1 },
      queue: { rejected: 1, expired: 1, full: 1, approved: 1 },
      blockedOutput: { total: 2, filter: 1, aiRefused: 1 },
      quotaError: { total: 1 },
    });
    const b = s.blocks;
    expect(b.blockedInput.total + b.queue.rejected + b.queue.expired + b.queue.full + b.blockedOutput.total + b.quotaError.total).toBe(s.requests.modQuota);
    expect(s.restarts).toBe(1);
  });

  it("provedores: toda tentativa conta, erros por tipo, pausas, fallbacks e latência média", () => {
    const s = run(lines);
    expect(s.providers.gemini).toEqual({ calls: 7, errors: { "429": 1, timeout: 1, erro: 0, vazia: 0, recusa: 1 }, skipped: 1, fallbacks: 0, avgLatencyMs: Math.round((600 + 8000 + 500 * 4 + 200) / 7) });
    expect(s.providers.groq).toMatchObject({ calls: 3, errors: { erro: 1 }, skipped: 0, fallbacks: 2, avgLatencyMs: Math.round((400 + 300 + 100) / 3) });
  });

  it("tokens somam entrada e saída de todas as tentativas, ignorando null", () => {
    const s = run(lines);
    // Gemini com tokens: 4 sucessos (a recusa e as falhas vêm sem tokens).
    expect(s.tokens).toEqual({ in: 1000 * 4 + 900 + 1000, out: 50 * 4 + 40 + 50, inByProvider: { gemini: 4000, groq: 1900 } });
  });

  it("linha do tempo: buckets de 15 min, inclusive os zerados, contando tentativas por provedor", () => {
    const s = run(lines, { now: START + 50 * 60_000 });
    expect(s.timeline.map((b) => b.start)).toEqual([0, 15, 30, 45].map((m) => new Date(START + m * 60_000).toISOString()));
    expect(s.timeline[0]).toMatchObject({ gemini: 2, groq: 1 });
    expect(s.timeline[1]).toMatchObject({ gemini: 5, groq: 2 });
    expect(s.timeline[3]).toMatchObject({ gemini: 0, groq: 0 });
  });

  it("comandos e personas contam só respostas enviadas; persona padrão marcada", () => {
    const s = run(lines);
    expect(s.actions).toEqual([
      { id: "resumo", count: 3 },
      { id: "explica", count: 1 },
    ]);
    expect(s.personas).toEqual([
      { id: "narrador", name: "Narrador", count: 3, default: true },
      { id: "npc", name: "NPC", count: 1, default: false },
      { id: "velho", name: "Velho", count: 0, default: false },
    ]);
  });

  it("top 5 sem quem está em opt-out, no máximo 5, e conta os opt-outs", () => {
    const many = ["a", "b", "c", "d", "e", "f"].flatMap((u, i) => Array.from({ length: 6 - i }, () => ev("ok", { user: u })));
    const s = run(many, { optout: ["a"] });
    expect(s.topUsers).toEqual([
      { user: "b", count: 5 },
      { user: "c", count: 4 },
      { user: "d", count: 3 },
      { user: "e", count: 2 },
      { user: "f", count: 1 },
    ]);
    expect(s.optoutCount).toBe(1);
  });

  it("sessão sem eventos: tudo zerado, com o primeiro bucket", () => {
    const s = run([], { now: START });
    expect(s.requests.total).toBe(0);
    expect(s.timeline).toHaveLength(1);
    expect(s.providers.gemini!.avgLatencyMs).toBeNull();
  });

  it("início da sessão pelo id, em hora local", () => {
    expect(sessionStart("2026-12-23_190000")).toBe(new Date(2026, 11, 23, 19, 0, 0).getTime());
    expect(sessionStart("2026-12-23_1900")).toBe(new Date(2026, 11, 23, 19, 0, 0).getTime());
    expect(sessionStart("lixo")).toBeNull();
  });
});

describe("cota", () => {
  const gemini = { id: "gemini", kind: "gemini", models: ["g-main", "g-reserva"], daily: { unit: "requests", limit: 500, thresholdPct: 95, reset: { type: "daily", timeZone: "America/Los_Angeles" } } } as unknown as ProviderLimits;
  const groq = { id: "groq", kind: "groq", models: ["q"], daily: { unit: "tokens", limit: 200000, thresholdPct: 95, reset: { type: "rolling24h" } } } as unknown as ProviderLimits;

  it("Gemini zera na meia-noite do Pacífico; janela deslizante não tem horário", () => {
    // 29/12 12:00 UTC = 04:00 em Los Angeles (UTC-8): zera às 08:00 UTC do dia 30.
    expect(nextReset(gemini, Date.UTC(2026, 11, 29, 12, 0))).toBe(Date.UTC(2026, 11, 30, 8, 0));
    expect(nextReset(groq, Date.UTC(2026, 11, 29, 12, 0))).toBeNull();
  });

  it("monta provedores e cooldowns da configuração", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quota-"));
    const usage = new UsageTracker(path.join(dir, "usage.json"));
    const now = Date.UTC(2026, 11, 29, 12, 0);
    usage.add(gemini, 3, now);
    const q = computeQuota({ providers: [gemini, groq], charsPerToken: 3 }, usage, { resumo: { cooldownMs: 45_000 } } as unknown as Config["actions"], { userMs: 60_000, globalPerMinute: 5 }, now);
    expect(q.providers).toEqual([
      { id: "gemini", role: "principal", model: "g-main", unit: "RPD", used: 3, limit: 500, cap: 475, resetsAt: "2026-12-30T08:00:00.000Z" },
      { id: "groq", role: "fallback", model: "q", unit: "TPD", used: 0, limit: 200000, cap: 190000, resetsAt: null },
    ]);
    expect(q.cooldowns).toEqual({ userSec: 60, globalPerMin: 5, actionSec: { resumo: 45 } });
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe("rotas da dashboard", () => {
  const cleanups: (() => void)[] = [];
  afterEach(() => {
    for (const c of cleanups.splice(0)) c();
  });

  async function boot() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pixiu-stats-"));
    const statsDir = path.join(dir, "stats");
    new StatsLog("2026-12-28_210000", statsDir).append(ev("ok", { provider: "gemini", attempts: [ok("gemini")] }));
    const cfg = {
      limits: { providers: [{ id: "gemini", kind: "gemini", models: ["g"], daily: { unit: "requests", limit: 500, thresholdPct: 95, reset: { type: "rolling24h" } } }], charsPerToken: 3 },
      personas: { default: "narrador", personas },
      actions: { resumo: { cooldownMs: 45_000 } },
      settings: { cooldowns: { userMs: 60_000, globalPerMinute: 5 } },
    } as unknown as Config;
    const hash = hashPassword("senha-de-teste");
    const app = createApp({
      webDir: paths.web,
      sessions: new SessionStore(path.join(dir, "sessions.json")),
      limiter: new LoginLimiter(),
      getPasswordHash: () => hash,
      getStatus: () => ({ bot: "b", channel: "c", uptimeSec: 0, url: null, chips: {}, alertsPending: 0, currentSession: "2026-12-29_190000" }),
      onShutdown: () => {},
      log: { info: () => {}, aviso: () => {}, erro: () => {} },
      extend: (api) => mountStats(api, { dir: statsDir, currentSession: "2026-12-29_190000", getConfig: () => cfg, usage: new UsageTracker(path.join(dir, "usage.json")), optoutNames: () => new Set() }),
    });
    const server: Server = await new Promise((r) => {
      const s = app.listen(0, "127.0.0.1", () => r(s));
    });
    cleanups.push(() => {
      server.close();
      fs.rmSync(dir, { recursive: true, force: true });
    });
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const login = await fetch(`${base}/api/login`, { method: "POST", headers: { "content-type": "application/json", origin: base }, body: JSON.stringify({ password: "senha-de-teste" }) });
    const cookie = login.headers.get("set-cookie")!.split(";")[0]!;
    return { base, get: (p: string) => fetch(base + p, { headers: { cookie } }), statsDir };
  }

  it("sem login, 401", async () => {
    const s = await boot();
    expect((await fetch(`${s.base}/api/stats`)).status).toBe(401);
  });

  it("lista as sessões, a atual primeiro, mesmo sem arquivo ainda", async () => {
    const s = await boot();
    const j = (await (await s.get("/api/sessions")).json()) as { sessions: { id: string; current: boolean }[] };
    expect(j.sessions.map((x) => [x.id, x.current])).toEqual([
      ["2026-12-29_190000", true],
      ["2026-12-28_210000", false],
    ]);
    expect(listSessions(path.join(s.statsDir, "nao-existe"), "x_1")).toHaveLength(1);
  });

  it("stats da atual (vazia) e de uma sessão antiga; sessão inválida ou inexistente", async () => {
    const s = await boot();
    const cur = (await (await s.get("/api/stats")).json()) as { session: string; requests: { total: number } };
    expect(cur).toMatchObject({ session: "2026-12-29_190000", requests: { total: 0 } });
    const old = (await (await s.get("/api/stats?session=2026-12-28_210000")).json()) as { requests: { ok: number } };
    expect(old.requests.ok).toBe(1);
    expect((await s.get("/api/stats?session=../../etc")).status).toBe(400);
    expect((await s.get("/api/stats?session=2020-01-01_000000")).status).toBe(404);
  });

  it("cota", async () => {
    const s = await boot();
    const q = (await (await s.get("/api/quota")).json()) as { providers: { id: string; used: number }[] };
    expect(q.providers).toEqual([expect.objectContaining({ id: "gemini", used: 0, unit: "RPD" })]);
  });
});
