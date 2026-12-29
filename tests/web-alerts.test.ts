// API de alertas em localhost, sem acesso externo. Textos de teste neutros.
import fs from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ModerationLog, type NewEntry } from "../src/moderation/log.js";
import { ReviewQueue, type ReviewInput } from "../src/moderation/queue.js";
import { AlertsHub, SoundGate } from "../src/web/alerts.js";
import { LoginLimiter, SessionStore, hashPassword } from "../src/web/auth.js";
import { createApp } from "../src/web/server.js";
import { paths } from "../src/paths.js";

const HASH = hashPassword("senha-de-teste");
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const c of cleanups.splice(0)) c();
});

const review: ReviewInput = { kind: "response", user: "fulano", action: "explica", persona: "npc", category: "xingamentos", flagged: ["limao"], request: "explica parry", response: "Que limao." };
const n1: NewEntry = { user: "beltrano", type: "auto_input_n1", direction: "input", category: "canal", flagged: ["abacaxi"], action: "explica", persona: "narrador", request: "explica abacaxi", response: null };

async function boot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pixiu-alerts-"));
  const moderation = new ModerationLog("2026-12-29_100000", path.join(dir, "moderation"));
  const queue = new ReviewQueue(moderation, () => ({ maxItems: 5, decisionTimeoutMs: 30_000 }));
  const hub = new AlertsHub({ queue, moderation, getSettings: () => ({ queueMax: 5, reviewTimeoutMs: 30_000, level1SoundMuteMin: 60 }), log: { info: () => {} } });
  const app = createApp({
    webDir: paths.web,
    sessions: new SessionStore(path.join(dir, "sessions.json")),
    limiter: new LoginLimiter(),
    getPasswordHash: () => HASH,
    getStatus: () => ({ bot: "b", channel: "c", uptimeSec: 0, url: null, chips: {}, alertsPending: queue.size, currentSession: "s" }),
    onShutdown: () => {},
    log: { info: () => {}, aviso: () => {}, erro: () => {} },
    extend: (api) => hub.mount(api),
  });
  const server: Server = await new Promise((r) => {
    const s = app.listen(0, "127.0.0.1", () => r(s));
  });
  cleanups.push(() => {
    hub.close();
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const login = await fetch(`${base}/api/login`, { method: "POST", headers: { "content-type": "application/json", origin: base }, body: JSON.stringify({ password: "senha-de-teste" }) });
  const cookie = login.headers.get("set-cookie")!.split(";")[0]!;
  const get = (p: string) => fetch(base + p, { headers: { cookie } });
  const post = (p: string, body: unknown = {}) => fetch(base + p, { method: "POST", headers: { cookie, origin: base, "content-type": "application/json" }, body: JSON.stringify(body) });
  return { base, cookie, get, post, queue, moderation };
}

describe("GET /api/alerts", () => {
  it("devolve pendentes, bloqueios do nível 1 e entradas do nível 2", async () => {
    const s = await boot();
    s.queue.add(review);
    s.moderation.append(n1);
    s.moderation.append({ ...n1, type: "input_n2", category: "xingamentos", user: "ciclano" });
    const j = await (await s.get("/api/alerts")).json();
    expect(j.pending[0]).toMatchObject({ direction: "output", user: "fulano", response: "Que limao.", flagged: ["limao"], expiresAt: expect.any(String) });
    expect(j.blocksN1[0]).toMatchObject({ user: "beltrano", category: "canal", request: "explica abacaxi" });
    expect(j.inputN2[0]).toMatchObject({ user: "ciclano" });
    expect(j.limits).toEqual({ queueMax: 5, reviewTimeoutSec: 30 });
  });

  it("exige sessão", async () => {
    const s = await boot();
    expect((await fetch(`${s.base}/api/alerts`)).status).toBe(401);
  });
});

describe("aprovar, rejeitar e marcar", () => {
  it("aprovar decide o item; a segunda decisão recebe 409; id inexistente 404", async () => {
    const s = await boot();
    const r = s.queue.add(review)!;
    expect(await (await s.post(`/api/alerts/${r.item.id}/approve`)).json()).toEqual({ ok: true });
    expect(await r.decision).toBe("approved");
    const again = await s.post(`/api/alerts/${r.item.id}/reject`);
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ error: "already_resolved" });
    expect((await s.post("/api/alerts/nao-existe/approve")).status).toBe(404);
  });

  it("rejeitar decide como rejeitado", async () => {
    const s = await boot();
    const r = s.queue.add(review)!;
    await s.post(`/api/alerts/${r.item.id}/reject`);
    expect(await r.decision).toBe("rejected");
  });

  it("marcar usuário grava um registro manual com ref e observação, sem decidir a fila", async () => {
    const s = await boot();
    const r = s.queue.add(review)!;
    expect(await (await s.post(`/api/alerts/${r.item.id}/mark-user`, { note: "ver depois" })).json()).toEqual({ ok: true });
    const last = fs.readFileSync(s.moderation.file, "utf8").trim().split("\n").map((l) => JSON.parse(l)).at(-1);
    expect(last).toMatchObject({ type: "manual", user: "fulano", ref: r.item.id, note: "ver depois" });
    expect(s.queue.size).toBe(1);
    expect((await s.post("/api/alerts/nao-existe/mark-user")).status).toBe(404);
  });
});

describe("histórico do usuário", () => {
  it("itens da fila aparecem uma vez com o estado final, sem diferenciar maiúsculas", async () => {
    const s = await boot();
    const r = s.queue.add(review)!;
    s.queue.decide(r.item.n, "rejected");
    s.moderation.append({ ...n1, user: "fulano" });
    const j = await (await s.get("/api/moderation/user/FULANO")).json();
    expect(j.user).toBe("fulano");
    expect(j.items.map((i: { type: string }) => i.type).sort()).toEqual(["auto_input_n1", "review_rejected"]);
  });

  it("nome inválido: 400", async () => {
    const s = await boot();
    expect((await s.get("/api/moderation/user/a%20b")).status).toBe(400);
  });
});

describe("tempo real (SSE)", () => {
  it("manda hello e depois queue.new, queue.done e block.new", async () => {
    const s = await boot();
    const ctrl = new AbortController();
    const res = await fetch(`${s.base}/api/alerts/stream`, { headers: { cookie: s.cookie }, signal: ctrl.signal });
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const reader = res.body!.getReader();
    let text = "";
    const until = async (needle: string) => {
      while (!text.includes(needle)) text += new TextDecoder().decode((await reader.read()).value);
    };
    await until("event: hello");
    const r = s.queue.add(review)!;
    await until("event: queue.new");
    s.queue.decide(r.item.n, "approved");
    await until("event: queue.done");
    s.moderation.append(n1);
    await until("event: block.new");
    expect(text).toContain('"result":"approved"');
    expect(text).toContain('"sound":true');
    ctrl.abort();
  });
});

describe("SoundGate", () => {
  it("só o primeiro nível 1 de cada usuário apita na janela", () => {
    const g = new SoundGate();
    expect(g.allow("a", 0, 60)).toBe(true);
    expect(g.allow("a", 30 * 60_000, 60)).toBe(false);
    expect(g.allow("b", 30 * 60_000, 60)).toBe(true);
    expect(g.allow("a", 61 * 60_000, 60)).toBe(true);
  });
});

describe("itens da fila não enviados em Bloqueios (recentes)", () => {
  it("rejeitado, expirado e fila cheia entram na lista; aprovado não", async () => {
    const s = await boot();
    const a = s.queue.add(review)!;
    const b = s.queue.add({ ...review, user: "beltrano" })!;
    s.queue.decide(a.item.n, "rejected");
    s.queue.decide(b.item.n, "approved");
    s.moderation.append({ ...n1, type: "review_expired", user: "ciclano" });
    s.moderation.append({ ...n1, type: "queue_full", user: "dino" });
    const j = (await (await s.get("/api/alerts")).json()) as { blocksN1: { type: string; user: string }[] };
    expect(j.blocksN1.map((x) => [x.type, x.user])).toEqual([
      ["queue_full", "dino"],
      ["review_expired", "ciclano"],
      ["review_rejected", "fulano"],
    ]);
  });
});
