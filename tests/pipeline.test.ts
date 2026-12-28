import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { describeDecision, rolesOf } from "../src/bot/chat.js";
import { OptOutStore } from "../src/bot/optout.js";
import { Pipeline, type MessageIn } from "../src/bot/pipeline.js";
import { loadConfig } from "../src/config/store.js";
import { paths } from "../src/paths.js";

const { config } = loadConfig(paths.config);
const tmpDirs: string[] = [];
afterEach(() => {
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function setup(): Pipeline {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pixiu-pipe-"));
  tmpDirs.push(dir);
  return new Pipeline(() => config, new OptOutStore(path.join(dir, "optout.json")), () => 0);
}

const sub = (text: string, id = "1"): MessageIn => ({ userId: id, userName: `user${id}`, displayName: `User${id}`, roles: ["inscritos"], text });

describe("Pipeline", () => {
  it("mensagem comum do chat é ignorada", () => {
    expect(setup().handle(sub("oi gente"), 0)).toEqual({ kind: "ignored", reason: "noMention" });
  });

  it("pedido válido é aceito com ação e persona", () => {
    expect(setup().handle(sub("@pixiu_bot explica parry como velho?"), 0)).toEqual({
      kind: "accepted",
      action: "explica",
      personaId: "rabugento",
      request: "explica parry?",
    });
  });

  it("sem permissão, ignora em silêncio", () => {
    const d = setup().handle({ ...sub("@pixiu_bot enquete"), roles: [] }, 0);
    expect(d).toEqual({ kind: "ignored", reason: "noPermission", action: "enquete" });
  });

  it("opt-out: confirma, passa a ignorar e volta", () => {
    const p = setup();
    const d = p.handle(sub("!ignorar"), 0);
    expect(d).toMatchObject({ kind: "optout", command: "ignore", changed: true });
    expect(d.kind === "optout" && d.say).toContain("@User1");
    expect(p.handle(sub("@pixiu_bot explica parry?"), 1000)).toEqual({ kind: "ignored", reason: "optout" });
    expect(p.handle(sub("!voltar"), 2000)).toMatchObject({ kind: "optout", command: "back", changed: true });
    expect(p.handle(sub("@pixiu_bot explica parry?"), 3000)).toMatchObject({ kind: "accepted" });
  });

  it("cooldown: frase uma vez por usuário, depois silêncio", () => {
    const p = setup();
    p.handle(sub("@pixiu_bot explica parry?"), 0);
    const d1 = p.handle(sub("@pixiu_bot explica dash?"), 1000);
    expect(d1).toMatchObject({ kind: "cooldown", action: "explica" });
    expect(d1.kind === "cooldown" && d1.say).toMatch(/@User1.*\d+s/);
    const d2 = p.handle(sub("@pixiu_bot explica dash?"), 15_000);
    expect(d2).toMatchObject({ kind: "cooldown" });
    expect("say" in d2 && d2.say).toBeFalsy();
  });
});

describe("log da decisão", () => {
  it("nunca inclui o pedido", () => {
    const line = describeDecision("fulano", { kind: "accepted", action: "explica", personaId: "npc", request: "segredo do chat" });
    expect(line).not.toContain("segredo");
    expect(line).toContain("fulano → explica/npc");
  });

  it("mensagem comum não gera log", () => {
    expect(describeDecision("fulano", { kind: "ignored", reason: "noMention" })).toBeNull();
  });
});

describe("rolesOf", () => {
  it("junta todos os papéis", () => {
    const base = { userName: "x", sourceChannelId: null, channelId: "1", isReply: false };
    expect(rolesOf({ ...base, isBroadcaster: false, isMod: true, isVip: false, isSubscriber: true })).toEqual(["mods", "inscritos"]);
  });
});
