import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { callGemini, callGroq } from "../src/ai/providers.js";
import type { ProviderLimits } from "../src/config/types.js";
import type { AttemptLog } from "../src/ai/router.js";
import type { Decision, Outcome } from "../src/bot/pipeline.js";
import { fromDecision, fromHeldDecision, fromOutcome, toAttempts } from "../src/stats/events.js";
import { StatsLog } from "../src/stats/log.js";

const T = Date.UTC(2026, 11, 29, 21, 0, 0);
const req = { user: "fulano", action: "resumo", persona: "narrador" };
const att = (provider: string, outcome: string, extra: Partial<AttemptLog> = {}): AttemptLog => ({
  provider,
  model: "m",
  outcome,
  latencyMs: 100,
  tokensIn: null,
  tokensOut: null,
  ...extra,
});

describe("eventos das decisões", () => {
  it("não gera evento para opt-out, sem marcação, sem ação, aceito e segurado na fila", () => {
    const none: Decision[] = [
      { kind: "optout", command: "ignore", changed: true },
      { kind: "ignored", reason: "noMention" },
      { kind: "ignored", reason: "noAction" },
      { kind: "ignored", reason: "optout" },
    ];
    for (const d of none) expect(fromDecision("fulano", d, T)).toBeNull();
  });

  it("mapeia cada barreira para o outcome certo", () => {
    const cases: [Decision, string][] = [
      [{ kind: "ignored", reason: "noPermission", action: "enquete", personaId: "narrador" }, "denied"],
      [{ kind: "blocked", action: "resumo", personaId: "narrador", category: "x" }, "blocked_input"],
      [{ kind: "cooldown", action: "resumo", personaId: "narrador", layers: ["usuario", "global"], remainingMs: 1 }, "cooldown_user"],
      [{ kind: "cooldown", action: "resumo", personaId: "narrador", layers: ["acao"], remainingMs: 1 }, "cooldown_action"],
      [{ kind: "cooldown", action: "resumo", personaId: "narrador", layers: ["global"], remainingMs: 1 }, "cooldown_global"],
      [{ kind: "quota", action: "resumo", personaId: "narrador" }, "quota_error"],
      [{ kind: "idle", action: "resumo", personaId: "narrador", found: 2, needed: 10 }, "idle"],
      [{ kind: "held", action: "resumo", personaId: "narrador", category: "ofensas", request: "x", review: null }, "queue_full"],
    ];
    for (const [d, outcome] of cases) {
      expect(fromDecision("fulano", d, T)).toEqual({
        ts: "2026-12-29T21:00:00.000Z",
        action: d.kind === "ignored" ? "enquete" : "resumo",
        persona: "narrador",
        user: "fulano",
        outcome,
        provider: null,
        attempts: [],
        skipped: [],
      });
    }
  });

  it("pedido segurado: rejeitado, expirado e encerrado viram evento; aprovado espera a IA", () => {
    expect(fromHeldDecision(req, "rejected", T)?.outcome).toBe("review_rejected");
    expect(fromHeldDecision(req, "expired", T)?.outcome).toBe("review_expired");
    expect(fromHeldDecision(req, "shutdown", T)?.outcome).toBe("review_expired");
    expect(fromHeldDecision(req, "approved", T)).toBeNull();
  });
});

describe("eventos dos resultados da IA", () => {
  const trace = { attempts: [att("gemini", "timeout", { latencyMs: 8000 }), att("groq", "ok", { latencyMs: 410, tokensIn: 1450, tokensOut: 88 })], skipped: [] };

  it("fallback: guarda as duas tentativas e quem respondeu", () => {
    const o: Outcome = { kind: "answered", provider: "groq", model: "m", truncated: false, say: "texto da resposta", ...trace };
    const e = fromOutcome(req, o, T);
    expect(e).toMatchObject({ outcome: "ok", provider: "groq", skipped: [] });
    expect(e.attempts).toEqual([
      { provider: "gemini", error: "timeout", latencyMs: 8000, tokensIn: null, tokensOut: null },
      { provider: "groq", error: null, latencyMs: 410, tokensIn: 1450, tokensOut: 88 },
    ]);
    expect(JSON.stringify(e)).not.toContain("texto da resposta");
  });

  it("aprovado na fila (resposta ou pedido) conta como review_approved", () => {
    const o: Outcome = { kind: "answered", provider: "gemini", model: "m", truncated: false, say: "x", attempts: [], skipped: [] };
    expect(fromOutcome(req, { ...o, reviewed: "approved" }, T).outcome).toBe("review_approved");
    expect(fromOutcome(req, o, T, true).outcome).toBe("review_approved");
  });

  it("recusa da IA e saída barrada viram blocked_output, sem provedor", () => {
    const s = fromOutcome(req, { kind: "safety", provider: "gemini", attempts: [att("gemini", "safety")], skipped: [] }, T);
    expect(s).toMatchObject({ outcome: "blocked_output", provider: null });
    expect(s.attempts[0]!.error).toBe("recusa");
    expect(fromOutcome(req, { kind: "blocked_output", category: "x", attempts: [], skipped: [] }, T).outcome).toBe("blocked_output");
  });

  it("fila na saída, falha dupla e cota", () => {
    const base = { category: "x", attempts: [], skipped: [] };
    expect(fromOutcome(req, { kind: "review_refused", decision: "queue_full", ...base }, T).outcome).toBe("queue_full");
    expect(fromOutcome(req, { kind: "review_refused", decision: "rejected", ...base }, T).outcome).toBe("review_rejected");
    expect(fromOutcome(req, { kind: "review_refused", decision: "expired", ...base }, T).outcome).toBe("review_expired");
    expect(fromOutcome(req, { kind: "failure", attempts: [], skipped: ["gemini"] }, T)).toMatchObject({ outcome: "quota_error", skipped: ["gemini"] });
    expect(fromOutcome(req, { kind: "quota" }, T).outcome).toBe("quota_error");
  });

  it("tipos de erro das tentativas", () => {
    expect(toAttempts(["rate_limit", "empty", "error", "model_missing"].map((o) => att("gemini", o))).map((a) => a.error)).toEqual(["429", "vazia", "erro", "erro"]);
  });
});

describe("tokens dos provedores", () => {
  const p = { id: "x", kind: "gemini", models: ["m"], timeoutMs: 1000, thinking: "default" } as unknown as ProviderLimits;
  const prompt = { system: "s", user: "u", maxTokens: 50 };
  const res = (body: unknown) => async () => new Response(JSON.stringify(body), { status: 200 });

  it("Gemini: entrada e saída (saída inclui o raciocínio)", async () => {
    const r = await callGemini(p, "m", "k", prompt, res({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: "Oi." }] } }], usageMetadata: { totalTokenCount: 130, promptTokenCount: 100, candidatesTokenCount: 20, thoughtsTokenCount: 10 } }));
    expect(r).toMatchObject({ ok: true, tokensIn: 100, tokensOut: 30 });
  });

  it("Groq: entrada e saída; sem usage fica null", async () => {
    const a = await callGroq(p, "m", "k", prompt, res({ choices: [{ finish_reason: "stop", message: { content: "Oi." } }], usage: { total_tokens: 90, prompt_tokens: 80, completion_tokens: 10 } }));
    expect(a).toMatchObject({ ok: true, tokensIn: 80, tokensOut: 10 });
    const b = await callGroq(p, "m", "k", prompt, res({ choices: [{ finish_reason: "stop", message: { content: "Oi." } }] }));
    expect(b).toMatchObject({ ok: true, tokensIn: null, tokensOut: null });
  });
});

describe("StatsLog", () => {
  it("grava uma linha por evento e pula linha quebrada", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stats-"));
    const log = new StatsLog("2026-12-29_210000", dir);
    log.append({ ts: "2026-12-29T21:00:00Z", type: "restart" });
    log.append(fromDecision("fulano", { kind: "quota", action: "resumo", personaId: "narrador" }, T)!);
    fs.appendFileSync(log.file, '{"quebrada":');
    expect(path.basename(log.file)).toBe("2026-12-29_210000.jsonl");
    const lines = StatsLog.read(log.file);
    expect(lines).toHaveLength(2);
    expect(lines[1]).toMatchObject({ outcome: "quota_error", user: "fulano" });
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
