import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { FetchLike } from "../src/ai/providers.js";
import { AiRouter } from "../src/ai/router.js";
import { UsageTracker } from "../src/ai/usage.js";
import { ChatBuffer } from "../src/bot/buffer.js";
import { describeDecision, describeOutcome, rolesOf } from "../src/bot/chat.js";
import { OptOutStore } from "../src/bot/optout.js";
import { Pipeline, fitMessage, type MessageIn } from "../src/bot/pipeline.js";
import { loadConfig } from "../src/config/store.js";
import type { Config } from "../src/config/types.js";
import { paths } from "../src/paths.js";

const { config } = loadConfig(paths.config);
const tmpDirs: string[] = [];
afterEach(() => {
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

const geminiReply = (text: string): FetchLike => async () =>
  new Response(JSON.stringify({ candidates: [{ finishReason: "STOP", content: { parts: [{ text }] } }] }), { status: 200 });
const failing: FetchLike = async () => new Response("{}", { status: 500 });

function setup(opts: { fetchImpl?: FetchLike; cfg?: Config } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pixiu-pipe-"));
  tmpDirs.push(dir);
  const cfg = opts.cfg ?? config;
  const buffer = new ChatBuffer(25, 150, 60);
  const usage = new UsageTracker(path.join(dir, "usage.json"));
  const router = new AiRouter({ getLimits: () => cfg.limits, usage, keys: { gemini: "a", groq: "b" }, fetchImpl: opts.fetchImpl ?? geminiReply("Resposta.") });
  const pipeline = new Pipeline({
    getConfig: () => cfg,
    optout: new OptOutStore(path.join(dir, "optout.json")),
    buffer,
    router,
    getStream: () => null,
    rng: () => 0,
  });
  return { pipeline, buffer, usage };
}

const sub = (text: string, id = "1"): MessageIn => ({ userId: id, userName: `user${id}`, displayName: `User${id}`, roles: ["inscritos"], text });
const T = Date.UTC(2026, 11, 28, 12);

describe("Pipeline.handle", () => {
  it("mensagem comum do chat é ignorada", () => {
    expect(setup().pipeline.handle(sub("oi gente"), T)).toEqual({ kind: "ignored", reason: "noMention" });
  });

  it("pedido válido é aceito, com o prompt montado", () => {
    const d = setup().pipeline.handle(sub("@pixiu_bot explica parry como velho?"), T);
    expect(d).toMatchObject({ kind: "accepted", action: "explica", personaId: "rabugento" });
    expect(d.kind === "accepted" && d.prompt.user).toContain("explica parry?");
  });

  it("sem permissão, ignora em silêncio", () => {
    expect(setup().pipeline.handle({ ...sub("@pixiu_bot enquete"), roles: [] }, T)).toEqual({ kind: "ignored", reason: "noPermission", action: "enquete" });
  });

  it("opt-out: confirma, tira do buffer, passa a ignorar e volta", () => {
    const { pipeline: p, buffer } = setup();
    buffer.add({ userId: "1", userName: "user1", text: "mensagem antiga", emoteRanges: [] }, T);
    const d = p.handle(sub("!ignorar"), T);
    expect(d).toMatchObject({ kind: "optout", command: "ignore", changed: true });
    expect(d.kind === "optout" && d.say).toContain("@User1");
    expect(buffer.size).toBe(0);
    expect(p.handle(sub("@pixiu_bot explica parry?"), T + 1000)).toEqual({ kind: "ignored", reason: "optout" });
    expect(p.handle(sub("!voltar"), T + 2000)).toMatchObject({ kind: "optout", command: "back", changed: true });
    expect(p.handle(sub("@pixiu_bot explica parry?"), T + 3000)).toMatchObject({ kind: "accepted" });
  });

  it("cooldown: frase uma vez por usuário, depois silêncio", () => {
    const { pipeline: p } = setup();
    p.handle(sub("@pixiu_bot explica parry?"), T);
    const d1 = p.handle(sub("@pixiu_bot explica dash?"), T + 1000);
    expect(d1.kind === "cooldown" && d1.say).toMatch(/@User1.*\d+s/);
    const d2 = p.handle(sub("@pixiu_bot explica dash?"), T + 15_000);
    expect("say" in d2 && d2.say).toBeFalsy();
  });

  it("chat parado: resumo com poucas mensagens responde com a frase da persona e o emoji", () => {
    const d = setup().pipeline.handle(sub("@pixiu_bot resumo"), T);
    expect(d).toMatchObject({ kind: "idle", action: "resumo", personaId: "narrador", found: 0, needed: 8 });
    expect(d.kind === "idle" && d.say?.startsWith("🎙️ ")).toBe(true);
  });

  it("resumo com chat suficiente é aceito e leva o buffer no prompt", () => {
    const { pipeline: p, buffer } = setup();
    for (let i = 0; i < 8; i++) buffer.add({ userId: `u${i}`, userName: `u${i}`, text: `mensagem numero ${i}`, emoteRanges: [] }, T);
    const d = p.handle(sub("@pixiu_bot resumo"), T);
    expect(d.kind === "accepted" && d.prompt.user).toContain("u7: mensagem numero 7");
  });

  it("cota esgotada: aviso global uma vez, depois silêncio", () => {
    const tiny: Config = { ...config, limits: { ...config.limits, providers: config.limits.providers.map((p) => ({ ...p, daily: { ...p.daily, limit: 1, thresholdPct: 100 } })) } };
    const { pipeline: p, usage } = setup({ cfg: tiny });
    for (const prov of tiny.limits.providers) usage.add(prov, 1, T);
    const d1 = p.handle(sub("@pixiu_bot explica parry?", "1"), T);
    expect(d1).toMatchObject({ kind: "quota" });
    expect(d1.kind === "quota" && d1.say).toBeTruthy();
    const d2 = p.handle(sub("@pixiu_bot explica parry?", "2"), T + 60_000);
    expect(d2.kind === "quota" && d2.say).toBeFalsy();
  });
});

describe("Pipeline.respond", () => {
  it("resposta com emoji da persona e @usuário em explica", async () => {
    const { pipeline: p } = setup({ fetchImpl: geminiReply("Parry é  rebater\n o golpe.") });
    const m = sub("@pixiu_bot explica parry como bardin?");
    const d = p.handle(m, T);
    if (d.kind !== "accepted") throw new Error("esperava accepted");
    const o = await p.respond(m, d, () => T);
    expect(o).toMatchObject({ kind: "answered", provider: "gemini" });
    expect(o.say).toBe("🍺 @User1 Parry é rebater o golpe.");
  });

  it("os dois provedores falhando: frase de falha uma vez", async () => {
    const { pipeline: p } = setup({ fetchImpl: failing });
    const m = sub("@pixiu_bot explica parry?");
    const d = p.handle(m, T);
    if (d.kind !== "accepted") throw new Error("esperava accepted");
    const o = await p.respond(m, d, () => T);
    expect(o.kind).toBe("failure");
    expect(o.say).toBeTruthy();
  });
});

describe("fitMessage", () => {
  it("corta em 500 terminando numa frase completa quando dá", () => {
    const text = `${"Frase curta. ".repeat(50)}fim`;
    const out = fitMessage(text, 500);
    expect(out.length).toBeLessThanOrEqual(500);
    expect(out.endsWith(".")).toBe(true);
  });
});

describe("logs", () => {
  it("decisão nunca inclui o pedido; mensagem comum não gera log", () => {
    const line = describeDecision("fulano", { kind: "accepted", action: "explica", personaId: "npc", prompt: { system: "s", user: "segredo do chat", maxTokens: 1 } });
    expect(line).not.toContain("segredo");
    expect(describeDecision("fulano", { kind: "ignored", reason: "noMention" })).toBeNull();
  });

  it("resultado nunca inclui a resposta", () => {
    const line = describeOutcome("fulano", "explica", { kind: "answered", provider: "gemini", model: "m", truncated: false, attempts: [], say: "texto secreto" }, 900);
    expect(line).not.toContain("secreto");
    expect(line).toContain("gemini/m em 900ms");
  });
});

describe("rolesOf", () => {
  it("junta todos os papéis", () => {
    const base = { userName: "x", sourceChannelId: null, channelId: "1", isReply: false };
    expect(rolesOf({ ...base, isBroadcaster: false, isMod: true, isVip: false, isSubscriber: true })).toEqual(["mods", "inscritos"]);
  });
});
