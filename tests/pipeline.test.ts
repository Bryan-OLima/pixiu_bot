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
import { ModerationLog } from "../src/moderation/log.js";
import { ReviewQueue } from "../src/moderation/queue.js";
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

function setup(opts: { fetchImpl?: FetchLike; cfg?: Config; maxItems?: number } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pixiu-pipe-"));
  tmpDirs.push(dir);
  const cfg = opts.cfg ?? config;
  const buffer = new ChatBuffer(25, 150, 60);
  const usage = new UsageTracker(path.join(dir, "usage.json"));
  const router = new AiRouter({ getLimits: () => cfg.limits, usage, keys: { gemini: "a", groq: "b" }, fetchImpl: opts.fetchImpl ?? geminiReply("Resposta.") });
  const moderation = new ModerationLog("teste", path.join(dir, "moderation"));
  const queue = new ReviewQueue(moderation, () => ({ maxItems: opts.maxItems ?? 5, decisionTimeoutMs: 30_000 }));
  const pipeline = new Pipeline({
    getConfig: () => cfg,
    optout: new OptOutStore(path.join(dir, "optout.json")),
    buffer,
    router,
    getStream: () => null,
    moderation,
    queue,
    rng: () => 0,
  });
  const modLines = (): Record<string, unknown>[] =>
    fs.existsSync(moderation.file) ? fs.readFileSync(moderation.file, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [];
  return { pipeline, buffer, usage, queue, modLines };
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
    expect(setup().pipeline.handle({ ...sub("@pixiu_bot enquete"), roles: [] }, T)).toMatchObject({ kind: "ignored", reason: "noPermission", action: "enquete" });
  });

  it("ação desligada: ignorada em silêncio, até para o broadcaster", () => {
    const off: Config = { ...config, actions: { ...config.actions, explica: { ...config.actions.explica!, enabled: false } } };
    const p = setup({ cfg: off }).pipeline;
    expect(p.handle(sub("@pixiu_bot explica parry?"), T)).toEqual({ kind: "ignored", reason: "disabled", action: "explica" });
    expect(p.handle({ ...sub("@pixiu_bot explica parry?"), roles: ["broadcaster"] }, T)).toMatchObject({ kind: "ignored", reason: "disabled" });
    expect(p.handle(sub("@pixiu_bot qual o boss?", "2"), T)).toMatchObject({ kind: "accepted", action: "pergunta" });
  });

  it("comando de texto: responde, respeita cooldown, permissão e desligado", () => {
    const cmds: Config = {
      ...config,
      commands: {
        commands: [
          { name: "discord", type: "texto", text: "Entra lá, {usuario}!", cooldownMs: 30_000, roles: ["todos"] },
          { name: "mod", type: "texto", text: "Só mods.", cooldownMs: 0, roles: ["mods"] },
          { name: "off", type: "texto", text: "x", cooldownMs: 0, roles: ["todos"], enabled: false },
        ],
      },
    };
    const p = setup({ cfg: cmds }).pipeline;
    expect(p.handle(sub("!Discord agora"), T)).toEqual({ kind: "command", name: "discord", type: "texto", result: "sent", say: "Entra lá, @User1!" });
    expect(p.handle(sub("!discord", "2"), T + 1000)).toMatchObject({ kind: "command", result: "cooldown" });
    expect(p.handle(sub("!discord", "2"), T + 31_000)).toMatchObject({ result: "sent" });
    expect(p.handle(sub("!mod"), T)).toMatchObject({ result: "noPermission" });
    expect(p.handle({ ...sub("!mod"), roles: ["broadcaster"] }, T)).toMatchObject({ result: "sent" });
    expect(p.handle(sub("!off"), T)).toEqual({ kind: "ignored", reason: "noMention" });
    expect(p.handle(sub("!inexistente"), T)).toEqual({ kind: "ignored", reason: "noMention" });
  });

  it("comando com IA: segue o fluxo da ação, com persona fixa ou pedida, e o cooldown do comando", () => {
    const cmds: Config = {
      ...config,
      permissions: { ...config.permissions, explica: ["mods"] },
      commands: {
        commands: [
          { name: "ex", type: "acao", action: "explica", persona: null, cooldownMs: 10_000, roles: ["todos"] },
          { name: "velho", type: "acao", action: "explica", persona: "rabugento", cooldownMs: 0, roles: ["todos"] },
        ],
      },
    };
    const p = setup({ cfg: cmds }).pipeline;
    // A permissão do comando vale no lugar da permissão da ação (explica só para mods).
    const d = p.handle(sub("!ex parry como velho"), T);
    expect(d).toMatchObject({ kind: "accepted", action: "explica", personaId: "rabugento" });
    expect(d.kind === "accepted" && d.prompt.user).toContain("parry");
    expect(p.handle(sub("!ex dash", "2"), T + 1000)).toMatchObject({ kind: "command", result: "cooldown" });
    // O cooldown da ação (explica, 20 s) também vale para o comando.
    expect(p.handle(sub("!velho dash", "3"), T + 1000)).toMatchObject({ kind: "cooldown", layers: ["acao"] });
    expect(p.handle(sub("!velho dash", "3"), T + 21_000)).toMatchObject({ kind: "accepted", personaId: "rabugento" });
    expect(p.handle(sub("!velho", "4"), T + 22_000)).toMatchObject({ kind: "command", result: "empty" });
  });

  it("comando com IA de ação desligada: ignorado", () => {
    const cmds: Config = {
      ...config,
      actions: { ...config.actions, explica: { ...config.actions.explica!, enabled: false } },
      commands: { commands: [{ name: "ex", type: "acao", action: "explica", persona: null, cooldownMs: 0, roles: ["todos"] }] },
    };
    expect(setup({ cfg: cmds }).pipeline.handle(sub("!ex parry"), T)).toMatchObject({ kind: "ignored", reason: "disabled" });
  });

  it("comando de texto com termo bloqueado não vai para o chat", () => {
    const cmds: Config = { ...fakeCfg, commands: { commands: [{ name: "fruta", type: "texto", text: "banana!", cooldownMs: 0, roles: ["todos"] }] } };
    expect(setup({ cfg: cmds }).pipeline.handle(sub("!fruta"), T)).toEqual({ kind: "command", name: "fruta", type: "texto", result: "blocked" });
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
    const line = describeDecision("fulano", { kind: "accepted", action: "explica", personaId: "npc", prompt: { system: "s", user: "segredo do chat", maxTokens: 1 }, request: "segredo do chat", names: [] });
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

// Lista FALSA de palavras neutras: nenhum termo real do blocklist aparece nos testes.
const fakeCfg: Config = {
  ...config,
  blocklist: {
    nivel1: { frutas: { match: "palavra", termos: ["banana"] } },
    nivel2: {
      ofensas: { match: "palavra", entrada: "segurar", termos: ["abacaxi"] },
      xingamentos: { match: "palavra", entrada: "alertar", termos: ["limao"] },
    },
  },
};
const accepted = (p: Pipeline, m: MessageIn) => {
  const d = p.handle(m, T);
  if (d.kind !== "accepted") throw new Error(`esperava accepted, veio ${d.kind}`);
  return d;
};

describe("filtro de entrada", () => {
  it("nível 1: barra sem responder e registra com o texto", () => {
    const { pipeline: p, modLines } = setup({ cfg: fakeCfg });
    expect(p.handle(sub("@pixiu_bot explica banana?"), T)).toMatchObject({ kind: "blocked", action: "explica", category: "frutas" });
    expect(modLines()[0]).toMatchObject({ type: "auto_input_n1", category: "frutas", flagged: ["banana"], request: "explica banana?", response: null, user: "user1" });
  });

  it("nível 1 não gasta cooldown", () => {
    const { pipeline: p } = setup({ cfg: fakeCfg });
    p.handle(sub("@pixiu_bot explica banana?"), T);
    expect(p.handle(sub("@pixiu_bot explica parry?"), T + 1000).kind).toBe("accepted");
  });

  it("xingamentos: segue para a IA e registra input_n2", () => {
    const { pipeline: p, modLines } = setup({ cfg: fakeCfg });
    expect(accepted(p, sub("@pixiu_bot explica esse limao?"))).toMatchObject({ alert: "xingamentos" });
    expect(modLines()[0]).toMatchObject({ type: "input_n2", category: "xingamentos" });
  });

  it("ofensas: segura, avisa que foi para análise; aprovado segue para a IA", async () => {
    const { pipeline: p, queue, modLines } = setup({ cfg: fakeCfg });
    const m = sub("@pixiu_bot explica abacaxi?");
    const d = p.handle(m, T);
    expect(d).toMatchObject({ kind: "held", category: "ofensas" });
    if (d.kind !== "held") throw new Error();
    expect(d.say).toBeTruthy();
    expect(queue.size).toBe(1);
    queue.decide(d.review!.item.n, "approved");
    const r = await p.reviewRequest(m, d, () => T);
    expect(r.decision).toBe("approved");
    expect(r.next?.kind).toBe("accepted");
    expect(modLines().map((l) => l.type)).toEqual(["review_pending", "review_approved"]);
  });

  it("ofensas rejeitado: recusa da persona", async () => {
    const { pipeline: p, queue } = setup({ cfg: fakeCfg });
    const m = sub("@pixiu_bot explica abacaxi como bardin?");
    const d = p.handle(m, T);
    if (d.kind !== "held") throw new Error();
    queue.decide(d.review!.item.n, "rejected");
    const r = await p.reviewRequest(m, d, () => T);
    expect(r).toMatchObject({ decision: "rejected" });
    expect(r.say?.startsWith("🍺 ")).toBe(true);
  });

  it("fila cheia: recusa na hora e registra queue_full", () => {
    const { pipeline: p, modLines } = setup({ cfg: fakeCfg, maxItems: 0 });
    const d = p.handle(sub("@pixiu_bot explica abacaxi?"), T);
    expect(d).toMatchObject({ kind: "held", review: null });
    expect(d.kind === "held" && d.say).toBeTruthy();
    expect(modLines()[0]).toMatchObject({ type: "queue_full" });
  });

  it("mensagem com nível 1 não entra no buffer", () => {
    const { pipeline: p } = setup({ cfg: fakeCfg });
    expect(p.hasLevel1("olha a banana")).toBe(true);
    expect(p.hasLevel1("que boss difícil")).toBe(false);
  });
});

describe("filtro de saída", () => {
  it("nível 1 na resposta: barrada, registrada com a resposta", async () => {
    const { pipeline: p, modLines } = setup({ cfg: fakeCfg, fetchImpl: geminiReply("Isso é uma banana.") });
    const m = sub("@pixiu_bot explica parry?");
    const o = await p.respond(m, accepted(p, m), () => T);
    expect(o).toMatchObject({ kind: "blocked_output", category: "frutas" });
    expect(o.say).toBeTruthy();
    expect(modLines()[0]).toMatchObject({ type: "auto_output_n1", direction: "output", response: "Isso é uma banana." });
  });

  it("nível 2 na resposta: vai para a fila; aprovada é enviada", async () => {
    const { pipeline: p, queue } = setup({ cfg: fakeCfg, fetchImpl: geminiReply("Que limao.") });
    const m = sub("@pixiu_bot explica parry?");
    const pending = p.respond(m, accepted(p, m), () => T);
    await new Promise((r) => setTimeout(r, 10));
    expect(queue.list()[0]).toMatchObject({ kind: "response", response: "Que limao." });
    queue.decide(queue.list()[0]!.n, "approved");
    expect(await pending).toMatchObject({ kind: "answered", reviewed: "approved", say: "🎙️ @User1 Que limao." });
  });

  it("nível 2 na resposta expirada ou no encerramento", async () => {
    const { pipeline: p, queue } = setup({ cfg: fakeCfg, fetchImpl: geminiReply("Que limao.") });
    const m = sub("@pixiu_bot explica parry?");
    const pending = p.respond(m, accepted(p, m), () => T);
    await new Promise((r) => setTimeout(r, 10));
    queue.shutdown();
    const o = await pending;
    expect(o).toMatchObject({ kind: "review_refused", decision: "shutdown" });
    expect(o.say).toBeUndefined();
  });

  it("o @usuário e nomes citados não disparam o filtro", async () => {
    const { pipeline: p } = setup({ cfg: fakeCfg, fetchImpl: geminiReply("Boa, banana!") });
    const m = { ...sub("@pixiu_bot explica parry?"), userName: "banana", displayName: "Banana" };
    const o = await p.respond(m, accepted(p, m), () => T);
    expect(o).toMatchObject({ kind: "answered", say: "🎙️ @Banana Boa, banana!" });
  });

  it("recusa do provedor é registrada como ai_refused, com o provedor na categoria", async () => {
    const safety: FetchLike = async () => new Response(JSON.stringify({ promptFeedback: { blockReason: "SAFETY" } }), { status: 200 });
    const { pipeline: p, modLines } = setup({ cfg: fakeCfg, fetchImpl: safety });
    const m = sub("@pixiu_bot explica parry?");
    expect(await p.respond(m, accepted(p, m), () => T)).toMatchObject({ kind: "safety" });
    expect(modLines()[0]).toMatchObject({ type: "ai_refused", category: "gemini", direction: "output", request: "explica parry?" });
  });
});
