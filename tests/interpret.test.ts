import { describe, expect, it } from "vitest";
import { interpret, type InterpretOptions } from "../src/bot/interpret.js";
import { loadConfig } from "../src/config/store.js";
import { paths } from "../src/paths.js";

const { config } = loadConfig(paths.config);
const opts: InterpretOptions = {
  botUsername: "pixiu_bot",
  actions: config.actions,
  personas: config.personas,
  windowWords: 5,
  requestMaxChars: 200,
};
const run = (t: string) => interpret(t, opts);

describe("marcação", () => {
  it("sem marcação do bot, ignora", () => {
    expect(run("resumo do chat?")).toEqual({ kind: "noMention" });
    expect(run("@pixiu_botzinho resumo")).toEqual({ kind: "noMention" });
  });

  it("vale em qualquer posição, sem diferenciar maiúsculas, e várias contam como uma", () => {
    const r = run("ei @Pixiu_Bot resumo aí @pixiu_bot");
    expect(r).toMatchObject({ kind: "request", action: "resumo", request: "ei resumo aí" });
  });

  it("marcação de outra pessoa fica no pedido", () => {
    expect(run("@pixiu_bot explica pro @fulano o que é parry")).toMatchObject({
      action: "explica",
      request: "explica pro @fulano o que é parry",
    });
  });
});

describe("ação", () => {
  it("acha a palavra-chave nas 5 primeiras palavras, sem acento nem maiúscula", () => {
    expect(run("@pixiu_bot me diz a VIBE da live")).toMatchObject({ action: "vibe" });
    expect(run("@pixiu_bot pode resumir o chat?")).toMatchObject({ action: "resumo" });
    expect(run("@pixiu_bot faz uma votação aí")).toMatchObject({ action: "enquete" });
  });

  it("vale a primeira palavra-chave que aparecer", () => {
    expect(run("@pixiu_bot vibe e resumo")).toMatchObject({ action: "vibe" });
  });

  it("palavra-chave fora da janela não conta; com ? vira pergunta", () => {
    expect(run("@pixiu_bot um dois tres quatro cinco resumo")).toEqual({ kind: "noAction" });
    expect(run("@pixiu_bot um dois tres quatro cinco resumo?")).toMatchObject({ action: "pergunta" });
  });

  it("sem palavra-chave nem ?, ignora", () => {
    expect(run("@pixiu_bot oi")).toEqual({ kind: "noAction" });
  });
});

describe("persona", () => {
  it("sem pedido, usa a padrão", () => {
    expect(run("@pixiu_bot resumo")).toMatchObject({ personaId: "narrador", personaRequested: false });
  });

  it("com/como + tag no fim escolhe a persona e sai do pedido", () => {
    expect(run("@pixiu_bot explica o que é parry como rabugento?")).toMatchObject({
      action: "explica",
      personaId: "rabugento",
      personaRequested: true,
      request: "explica o que é parry?",
    });
    expect(run("@pixiu_bot me dá um resumo com raiva")).toMatchObject({ action: "resumo", personaId: "rabugento" });
  });

  it("tag com acento também vale", () => {
    expect(run("@pixiu_bot explica isso como sarcástico!")).toMatchObject({ personaId: "narrador", personaRequested: true });
  });

  it("tag fora do fim não vale", () => {
    expect(run("@pixiu_bot explica como rpg funciona?")).toMatchObject({
      personaId: "narrador",
      personaRequested: false,
      request: "explica como rpg funciona?",
    });
  });

  it("tag solta não vale", () => {
    expect(run("@pixiu_bot por que o boss tem tanta raiva de mim?")).toMatchObject({ personaRequested: false });
  });

  it("nome próprio vale em qualquer posição e fica no pedido", () => {
    expect(run("@pixiu_bot Bardin, explica o que é parry?")).toMatchObject({
      action: "explica",
      personaId: "npc",
      request: "Bardin, explica o que é parry?",
    });
  });

  it("nome no fim depois de com/como sai do pedido", () => {
    expect(run("@pixiu_bot explica parry como Ranzildo?")).toMatchObject({ personaId: "rabugento", request: "explica parry?" });
  });

  it("com duas personas, vale a primeira que aparece", () => {
    expect(run("@pixiu_bot Bardin, explica parry como rabugento")).toMatchObject({ personaId: "npc", request: "Bardin, explica parry" });
  });
});

describe("corte do pedido", () => {
  it("corta em 200 caracteres depois de achar ação e persona", () => {
    const long = `@pixiu_bot explica ${"a".repeat(300)} como velho?`;
    const r = run(long);
    expect(r).toMatchObject({ action: "explica", personaId: "rabugento" });
    if (r.kind === "request") expect(r.request.length).toBe(200);
  });
});

describe("variações das palavras-chave", () => {
  it("resume, resumão, explicar e explicação (com ou sem acento)", () => {
    expect(run("@pixiu_bot resume o chat ai")).toMatchObject({ action: "resumo" });
    expect(run("@pixiu_bot manda um resumão")).toMatchObject({ action: "resumo" });
    expect(run("@pixiu_bot pode explicar isso")).toMatchObject({ action: "explica" });
    for (const v of ["explicação", "explicacão", "explicaçao", "explicacao"]) {
      expect(run(`@pixiu_bot uma ${v} do parry`)).toMatchObject({ action: "explica" });
    }
  });
});
