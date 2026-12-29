// Sobe o servidor em localhost (porta livre), sem acesso externo.
import fs from "node:fs";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import type { Server } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { LoginLimiter, SessionStore, hashPassword } from "../src/web/auth.js";
import { createApp, parseCookies, type ServerDeps } from "../src/web/server.js";
import { paths } from "../src/paths.js";

const HASH = hashPassword("senha-de-teste");
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const c of cleanups.splice(0)) c();
});

async function boot(over: Partial<ServerDeps> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pixiu-srv-"));
  let shutdowns = 0;
  const app = createApp({
    webDir: paths.web,
    sessions: new SessionStore(path.join(dir, "sessions.json")),
    limiter: new LoginLimiter(),
    getPasswordHash: () => HASH,
    getStatus: () => ({ bot: "pixiu_bot", channel: "canal", uptimeSec: 1, url: null, chips: { twitch: { state: "ok", label: "OK", detail: null } }, alertsPending: 0, currentSession: "s" }),
    onShutdown: () => shutdowns++,
    log: { info: () => {}, aviso: () => {}, erro: () => {} },
    ...over,
  });
  const server: Server = await new Promise((r) => {
    const s = app.listen(0, "127.0.0.1", () => r(s));
  });
  cleanups.push(() => {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const origin = base;
  const post = (p: string, body: unknown, headers: Record<string, string> = {}) =>
    fetch(base + p, { method: "POST", headers: { "content-type": "application/json", origin, ...headers }, body: JSON.stringify(body), redirect: "manual" });
  const get = (p: string, headers: Record<string, string> = {}) => fetch(base + p, { headers, redirect: "manual" });
  const login = async () => {
    const r = await post("/api/login", { password: "senha-de-teste" });
    const cookie = (r.headers.get("set-cookie") ?? "").split(";")[0]!;
    return cookie;
  };
  return { base, post, get, login, shutdowns: () => shutdowns };
}

describe("login e sessão", () => {
  it("senha certa devolve cookie HttpOnly SameSite=Strict; com ele as rotas funcionam", async () => {
    const s = await boot();
    const r = await s.post("/api/login", { password: "senha-de-teste" });
    expect(r.status).toBe(200);
    const sc = r.headers.get("set-cookie")!;
    expect(sc).toContain("HttpOnly");
    expect(sc).toContain("SameSite=Strict");
    const cookie = sc.split(";")[0]!;
    const st = await s.get("/api/status", { cookie });
    expect(st.status).toBe(200);
    expect(st.headers.get("cache-control")).toBe("no-store");
    expect(await st.json()).toMatchObject({ bot: "pixiu_bot", alertsPending: 0, serverNow: expect.any(String) });
  });

  it("senha errada: 401 com tentativas restantes; no 5º erro, bloqueado", async () => {
    const s = await boot();
    const r = await s.post("/api/login", { password: "errada" });
    expect(r.status).toBe(401);
    expect(await r.json()).toMatchObject({ error: "invalid_password", attemptsLeft: 4 });
    for (let i = 0; i < 3; i++) await s.post("/api/login", { password: "errada" });
    const fifth = await s.post("/api/login", { password: "errada" });
    expect(fifth.status).toBe(429);
    const locked = await s.post("/api/login", { password: "senha-de-teste" });
    expect(locked.status).toBe(429);
    expect(await locked.json()).toMatchObject({ error: "locked", retryAfterSec: expect.any(Number) });
  });

  it("sem cookie: no_session; cookie inválido: session_expired", async () => {
    const s = await boot();
    expect(await (await s.get("/api/session")).json()).toMatchObject({ error: "no_session" });
    expect(await (await s.get("/api/session", { cookie: "pixiu_session=velho" })).json()).toMatchObject({ error: "session_expired" });
  });

  it("POST de outra origem é recusado (CSRF)", async () => {
    const s = await boot();
    const r = await s.post("/api/login", { password: "senha-de-teste" }, { origin: "http://malicioso.com" });
    expect(r.status).toBe(403);
    expect(await r.json()).toMatchObject({ error: "bad_origin" });
  });

  it("corpo mal formado vira 400 bad_request", async () => {
    const s = await boot();
    const r = await fetch(`${s.base}/api/login`, { method: "POST", headers: { "content-type": "application/json", origin: s.base }, body: "{" });
    expect(r.status).toBe(400);
    expect(await r.json()).toMatchObject({ error: "bad_request" });
  });
});

describe("páginas e encerramento", () => {
  it("sem sessão, / e /alerts redirecionam para /login", async () => {
    const s = await boot();
    for (const p of ["/", "/alerts"]) {
      const r = await s.get(p);
      expect(r.status).toBe(302);
      expect(r.headers.get("location")).toBe("/login");
    }
    expect((await s.get("/login")).status).toBe(200);
  });

  it("arquivos de assets abrem; arquivo inexistente dá 404", async () => {
    const s = await boot();
    for (const f of ["style.css", "common.js", "alerts.js"]) expect((await s.get(`/assets/${f}`)).status).toBe(200);
    expect((await s.get("/assets/nada.js")).status).toBe(404);
  });

  it("com sessão, a página abre", async () => {
    const s = await boot();
    const cookie = await s.login();
    expect((await s.get("/alerts", { cookie })).status).toBe(200);
  });

  it("Encerrar bot: responde 200, apaga a sessão do aparelho e chama o encerramento", async () => {
    const s = await boot();
    const cookie = await s.login();
    const other = await s.login();
    const r = await s.post("/api/shutdown", {}, { cookie });
    expect(await r.json()).toEqual({ ok: true });
    await new Promise((res) => setTimeout(res, 200));
    expect(s.shutdowns()).toBe(1);
    expect((await s.get("/api/session", { cookie })).status).toBe(401);
    expect((await s.get("/api/session", { cookie: other })).status).toBe(200);
  });

  it("rota inexistente da API: 404 no formato de erro", async () => {
    const s = await boot();
    const cookie = await s.login();
    expect(await (await s.get("/api/nada", { cookie })).json()).toMatchObject({ error: "not_found" });
  });
});

describe("parseCookies", () => {
  it("lê os pares", () => {
    expect(parseCookies("a=1; pixiu_session=abc")).toEqual({ a: "1", pixiu_session: "abc" });
  });
});

describe("GET /api/status/stream", () => {
  it("manda o status ao abrir e de novo quando um chip muda", async () => {
    let state: "ok" | "warn" = "ok";
    const s = await boot({
      getStatus: () => ({ bot: "b", channel: "c", uptimeSec: 1, url: null, chips: { gemini: { state, label: state === "ok" ? "OK" : "timeout", detail: null } }, alertsPending: 0, currentSession: "s" }),
    });
    expect((await s.get("/api/status/stream")).status).toBe(401);
    const cookie = await s.login();
    const ctrl = new AbortController();
    const res = await fetch(`${s.base}/api/status/stream`, { headers: { cookie }, signal: ctrl.signal });
    const reader = res.body!.getReader();
    const dec = new TextDecoder();
    let buf = "";
    const next = async (): Promise<{ chips: Record<string, { state: string; label: string }> }> => {
      while (!buf.includes("\n\n")) buf += dec.decode((await reader.read()).value);
      const [chunk, ...rest] = buf.split("\n\n");
      buf = rest.join("\n\n");
      return JSON.parse(chunk!.split("\n").find((l) => l.startsWith("data: "))!.slice(6));
    };
    expect((await next()).chips.gemini).toMatchObject({ state: "ok", label: "OK" });
    state = "warn";
    expect((await next()).chips.gemini).toMatchObject({ state: "warn", label: "timeout" });
    ctrl.abort();
  });
});
