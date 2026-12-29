import { describe, expect, it } from "vitest";
import { buildPrompt } from "../src/ai/prompt.js";
import { HelixInfo } from "../src/bot/helix.js";
import { loadConfig } from "../src/config/store.js";
import { Logger } from "../src/logger.js";
import { paths } from "../src/paths.js";

const { config } = loadConfig(paths.config);
const persona = config.personas.personas.find((p) => p.id === "npc")!;
const entry = { userId: "1", userName: "fulano", text: "que boss difícil", at: 0 };
const stream = { category: "Elden Ring", title: "Morrendo ao vivo" };

describe("buildPrompt", () => {
  it("system junta persona, ação e regra base", () => {
    const p = buildPrompt({ action: config.actions.explica!, persona, baseRule: config.settings.baseRule, buffer: [], request: "o que é parry?", stream });
    expect(p.system.startsWith(persona.systemPrompt)).toBe(true);
    expect(p.system).toContain(config.actions.explica!.systemPrompt);
    for (const r of config.settings.baseRule) expect(p.system).toContain(r);
    expect(p.maxTokens).toBe(config.actions.explica!.maxTokens);
  });

  it("explica recebe jogo atual e o pedido; não recebe o buffer", () => {
    const p = buildPrompt({ action: config.actions.explica!, persona, baseRule: [], buffer: [entry], request: "o que é parry?", stream });
    expect(p.user).toContain("Jogo atual: Elden Ring. Título da live: Morrendo ao vivo.");
    expect(p.user).toContain("o que é parry?");
    expect(p.user).not.toContain("que boss difícil");
  });

  it("sem informação da live, a linha não vai", () => {
    const p = buildPrompt({ action: config.actions.pergunta!, persona, baseRule: [], buffer: [], request: "tudo bem?", stream: null });
    expect(p.user).not.toContain("Jogo atual");
  });

  it("resumo recebe o jogo e o buffer, sem o pedido", () => {
    const p = buildPrompt({ action: config.actions.resumo!, persona, baseRule: [], buffer: [entry], request: "resumo aí", stream });
    expect(p.user).toContain("Jogo atual: Elden Ring. Título da live: Morrendo ao vivo.");
    expect(p.user.indexOf("Jogo atual")).toBeLessThan(p.user.indexOf("fulano: que boss difícil"));
    expect(p.user).not.toContain("resumo aí");
  });

  it("vibe e enquete recebem só o buffer, sem o jogo", () => {
    for (const id of ["vibe", "enquete"]) {
      const p = buildPrompt({ action: config.actions[id]!, persona, baseRule: [], buffer: [entry], request: "x", stream });
      expect(p.user).toContain("fulano: que boss difícil");
      expect(p.user).not.toContain("Elden Ring");
    }
  });
});

describe("HelixInfo", () => {
  const log = new Logger({ dir: null, console: false });

  it("lê categoria e título", async () => {
    const h = new HelixInfo(async (url) => (url.includes("/users") ? { data: [{ id: "42" }] } : { data: [{ game_name: "Elden Ring", title: "T" }] }), "canal", log);
    await h.refresh();
    expect(h.current).toEqual({ category: "Elden Ring", title: "T" });
  });

  it("falha não trava: mantém sem informação", async () => {
    const h = new HelixInfo(async () => {
      throw new Error("rede");
    }, "canal", log);
    await h.refresh();
    expect(h.current).toBeNull();
  });
});
