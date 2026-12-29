import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { Breaker } from "../src/ai/breaker.js";
import { callGemini, callGroq, lastCompleteSentence, type FetchLike } from "../src/ai/providers.js";
import { AiRouter } from "../src/ai/router.js";
import { UsageTracker } from "../src/ai/usage.js";
import type { Limits, ProviderLimits } from "../src/config/types.js";

const tmpDirs: string[] = [];
afterEach(() => {
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});
function usage(): UsageTracker {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pixiu-ai-"));
  tmpDirs.push(dir);
  return new UsageTracker(path.join(dir, "usage.json"));
}

const pause = { on429Ms: 120_000, failuresInRow: 3, failurePauseMs: 120_000 };
const gemini: ProviderLimits = {
  id: "gemini",
  kind: "gemini",
  models: ["g-main", "g-reserva"],
  thinking: "default",
  maxTokens: null,
  timeoutMs: 4000,
  daily: { unit: "requests", limit: 500, thresholdPct: 95, reset: { type: "daily", timeZone: "America/Los_Angeles" } },
  pause,
};
const groq: ProviderLimits = {
  id: "groq",
  kind: "groq",
  models: ["openai/gpt-oss-20b"],
  thinking: "low",
  maxTokens: 300,
  timeoutMs: 4000,
  daily: { unit: "requests", limit: 100, thresholdPct: 95, reset: { type: "rolling24h" } },
  pause,
};
const limits: Limits = { providers: [gemini, groq], charsPerToken: 2.7 };
const prompt = { system: "sys", user: "pergunta", maxTokens: 120 };

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}
const geminiOk = (text: string, finishReason = "STOP") => json(200, { candidates: [{ finishReason, content: { parts: [{ text }] } }], usageMetadata: { totalTokenCount: 50 } });
const groqOk = (text: string, finish_reason = "stop") => json(200, { choices: [{ finish_reason, message: { content: text } }], usage: { total_tokens: 80 } });

/** fetch simulado: responde por host, e guarda as chamadas. */
function fakeFetch(handlers: { gemini?: () => Response | Promise<Response>; groq?: () => Response | Promise<Response> }) {
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  const f: FetchLike = async (url, init) => {
    calls.push({ url, body: JSON.parse(String(init.body)) });
    const h = url.includes("googleapis") ? handlers.gemini : handlers.groq;
    if (!h) throw new Error("sem handler");
    return h();
  };
  return { f, calls };
}

describe("lastCompleteSentence", () => {
  it("corta na última frase completa", () => {
    expect(lastCompleteSentence("Primeira frase. Segunda frase cortad")).toBe("Primeira frase.");
    expect(lastCompleteSentence('Ele disse "oi!" e foi')).toBe('Ele disse "oi!"');
    expect(lastCompleteSentence("sem ponto nenhum")).toBe("");
  });
});

describe("callGemini e callGroq", () => {
  it("Gemini: monta o pedido sem thinkingConfig no modo default e lê o texto", async () => {
    const { f, calls } = fakeFetch({ gemini: () => geminiOk("Resposta pronta.") });
    expect(await callGemini(gemini, "g-main", "k", prompt, f)).toMatchObject({ ok: true, text: "Resposta pronta.", truncated: false, tokens: 50 });
    expect(calls[0]!.url).toContain("/models/g-main:generateContent");
    expect(calls[0]!.body.generationConfig).toEqual({ maxOutputTokens: 120 });
  });

  it("Gemini: resposta cortada vai até a última frase; sem frase completa vira vazia", async () => {
    const a = await callGemini(gemini, "m", "k", prompt, fakeFetch({ gemini: () => geminiOk("Uma frase. Outra cort", "MAX_TOKENS") }).f);
    expect(a).toMatchObject({ ok: true, text: "Uma frase.", truncated: true });
    const b = await callGemini(gemini, "m", "k", prompt, fakeFetch({ gemini: () => geminiOk("nada completo", "MAX_TOKENS") }).f);
    expect(b).toEqual({ ok: false, kind: "empty" });
  });

  it("Gemini: bloqueio de segurança", async () => {
    const r = await callGemini(gemini, "m", "k", prompt, fakeFetch({ gemini: () => json(200, { promptFeedback: { blockReason: "SAFETY" } }) }).f);
    expect(r).toEqual({ ok: false, kind: "safety" });
  });

  it("Groq: envia reasoning_effort low e lê 429 com retry-after", async () => {
    const { f, calls } = fakeFetch({ groq: () => groqOk("Oi.") });
    await callGroq(groq, "openai/gpt-oss-20b", "k", { ...prompt, maxTokens: 300 }, f);
    expect(calls[0]!.body).toMatchObject({ reasoning_effort: "low", include_reasoning: false, max_completion_tokens: 300 });
    const r = await callGroq(groq, "x", "k", prompt, fakeFetch({ groq: () => json(429, {}, { "retry-after": "7" }) }).f);
    expect(r).toEqual({ ok: false, kind: "rate_limit", status: 429, retryAfterMs: 7000 });
  });

  it("timeout vira falha do tipo timeout", async () => {
    const slow: FetchLike = (_u, init) =>
      new Promise((_r, rej) => init.signal?.addEventListener("abort", () => rej(Object.assign(new Error("t"), { name: "TimeoutError" }))));
    const r = await callGroq({ ...groq, timeoutMs: 20 }, "x", "k", prompt, slow);
    expect(r).toEqual({ ok: false, kind: "timeout" });
  });
});

describe("Breaker", () => {
  it("pausa depois de 3 falhas seguidas, e o pedido de teste que falha pausa de novo", () => {
    const b = new Breaker();
    expect(b.onFailure(gemini, 0, false)).toBeNull();
    expect(b.onFailure(gemini, 0, false)).toBeNull();
    expect(b.onFailure(gemini, 0, false)).toBe(120_000);
    expect(b.isPaused("gemini", 60_000)).toBe(true);
    expect(b.isPaused("gemini", 120_000)).toBe(false);
    expect(b.onFailure(gemini, 120_000, false)).toBe(120_000); // teste falhou
  });

  it("429 pausa na hora, pelo retry-after ou 2 minutos; sucesso volta ao normal", () => {
    const b = new Breaker();
    expect(b.onFailure(gemini, 0, true, 5000)).toBe(5000);
    expect(b.onFailure(groq, 0, true)).toBe(120_000);
    b.onSuccess("groq");
    expect(b.isPaused("groq", 1)).toBe(false);
  });
});

describe("AiRouter", () => {
  const now = () => Date.UTC(2026, 11, 28, 12);

  it("usa o Gemini quando ele responde", async () => {
    const u = usage();
    const r = new AiRouter({ getLimits: () => limits, usage: u, keys: { gemini: "a", groq: "b" }, fetchImpl: fakeFetch({ gemini: () => geminiOk("Oi.") }).f });
    expect(await r.generate(prompt, now)).toMatchObject({ kind: "ok", provider: "gemini", model: "g-main", text: "Oi." });
    expect(u.used(gemini, now())).toBe(1);
  });

  it("falha no Gemini → Groq, com o maxTokens da Groq; toda tentativa conta", async () => {
    const u = usage();
    const { f, calls } = fakeFetch({ gemini: () => json(500, {}), groq: () => groqOk("Da Groq.") });
    const r = new AiRouter({ getLimits: () => limits, usage: u, keys: { gemini: "a", groq: "b" }, fetchImpl: f });
    expect(await r.generate(prompt, now)).toMatchObject({ kind: "ok", provider: "groq", text: "Da Groq." });
    expect(calls[1]!.body.max_completion_tokens).toBe(300);
    expect(u.used(gemini, now())).toBe(1);
    expect(u.used(groq, now())).toBe(1);
  });

  it("modelo inexistente → tenta o reserva do mesmo provedor", async () => {
    let n = 0;
    const { f, calls } = fakeFetch({ gemini: () => (n++ === 0 ? json(404, {}) : geminiOk("Reserva.")) });
    const r = new AiRouter({ getLimits: () => limits, usage: usage(), keys: { gemini: "a", groq: "b" }, fetchImpl: f });
    expect(await r.generate(prompt, now)).toMatchObject({ kind: "ok", model: "g-reserva" });
    expect(calls[1]!.url).toContain("g-reserva");
  });

  it("segurança no Gemini não cai para a Groq", async () => {
    const { f, calls } = fakeFetch({ gemini: () => json(200, { promptFeedback: { blockReason: "SAFETY" } }), groq: () => groqOk("x.") });
    const r = new AiRouter({ getLimits: () => limits, usage: usage(), keys: { gemini: "a", groq: "b" }, fetchImpl: f });
    expect(await r.generate(prompt, now)).toMatchObject({ kind: "safety", provider: "gemini" });
    expect(calls).toHaveLength(1);
  });

  it("Gemini em pausa é pulado sem esperar", async () => {
    const { f, calls } = fakeFetch({ groq: () => groqOk("Direto.") });
    const r = new AiRouter({ getLimits: () => limits, usage: usage(), keys: { gemini: "a", groq: "b" }, fetchImpl: f });
    r.breaker.onFailure(gemini, now(), true);
    const res = await r.generate(prompt, now);
    expect(res).toMatchObject({ kind: "ok", provider: "groq", skipped: ["gemini"] });
    expect(res.kind === "ok" && res.attempts.map((x) => [x.provider, typeof x.latencyMs])).toEqual([["groq", "number"]]);
    expect(calls).toHaveLength(1);
  });

  it("os dois falhando → failure; os dois sem cota → quota", async () => {
    const r1 = new AiRouter({ getLimits: () => limits, usage: usage(), keys: { gemini: "a", groq: "b" }, fetchImpl: fakeFetch({ gemini: () => json(500, {}), groq: () => json(503, {}) }).f });
    expect(await r1.generate(prompt, now)).toMatchObject({ kind: "failure" });

    const u = usage();
    const tiny: Limits = { ...limits, providers: limits.providers.map((p) => ({ ...p, daily: { ...p.daily, limit: 1, thresholdPct: 100 } })) };
    u.add(tiny.providers[0]!, 1, now());
    u.add(tiny.providers[1]!, 1, now());
    const r2 = new AiRouter({ getLimits: () => tiny, usage: u, keys: { gemini: "a", groq: "b" }, fetchImpl: fakeFetch({}).f });
    expect(r2.allExhausted(now())).toBe(true);
    expect(await r2.generate(prompt, now)).toEqual({ kind: "quota" });
  });
});

describe("saúde dos provedores (chips do cabeçalho)", () => {
  let t = Date.UTC(2026, 11, 29, 20, 0);
  const clock = () => t;

  it("verde, amarelo na falha, vermelho na pausa (3 falhas ou 429) até o próximo sucesso", async () => {
    let geminiFails = true;
    const f = fakeFetch({ gemini: () => (geminiFails ? json(500, {}) : geminiOk("Oi.")), groq: () => groqOk("Da Groq.") }).f;
    const r = new AiRouter({ getLimits: () => limits, usage: usage(), keys: { gemini: "a", groq: "b" }, fetchImpl: f });
    expect(r.health(clock()).map((h) => [h.id, h.state, h.label])).toEqual([["gemini", "ok", "OK"], ["groq", "ok", "OK"]]);

    await r.generate(prompt, clock); // 1ª falha: foi para o fallback
    expect(r.health(clock())[0]).toMatchObject({ state: "warn", label: "erro" });
    await r.generate(prompt, clock);
    await r.generate(prompt, clock); // 3ª falha: pausa
    expect(r.health(clock())[0]).toMatchObject({ state: "down", label: "erro" });

    t += 10 * 60_000; // a pausa acabou, mas continua vermelho até um sucesso
    expect(r.health(clock())[0]).toMatchObject({ state: "down" });
    geminiFails = false;
    await r.generate(prompt, clock);
    expect(r.health(clock())[0]).toMatchObject({ state: "ok", label: "OK", detail: null });
  });

  it("429 fica vermelho na hora; sem cota mostra cota", async () => {
    const r = new AiRouter({ getLimits: () => limits, usage: usage(), keys: { gemini: "a", groq: "b" }, fetchImpl: fakeFetch({ gemini: () => json(429, {}), groq: () => groqOk("x") }).f });
    await r.generate(prompt, clock);
    expect(r.health(clock())[0]).toMatchObject({ state: "down", label: "429" });
    const tiny: Limits = { ...limits, providers: [{ ...gemini, daily: { ...gemini.daily, limit: 1, thresholdPct: 100 } }, groq] };
    const u = usage();
    u.add(tiny.providers[0]!, 1, clock());
    const r2 = new AiRouter({ getLimits: () => tiny, usage: u, keys: { gemini: "a", groq: "b" }, fetchImpl: fakeFetch({}).f });
    expect(r2.health(clock())[0]).toMatchObject({ state: "down", label: "cota" });
  });
});
