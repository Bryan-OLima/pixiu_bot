import { describe, expect, it } from "vitest";
import { Cooldowns, PhraseGate } from "../src/bot/cooldowns.js";
import { fillPhrase, pickRandom } from "../src/bot/phrases.js";

const L = { userMs: 60_000, actionMs: 45_000, globalPerMinute: 5 };

describe("Cooldowns", () => {
  it("o primeiro pedido passa e reserva as camadas", () => {
    const c = new Cooldowns();
    expect(c.tryConsume("u1", "resumo", false, 0, L)).toEqual({ ok: true });
    expect(c.tryConsume("u1", "explica", false, 1000, L)).toEqual({ ok: false, layers: ["usuario"], remainingMs: 59_000 });
  });

  it("cooldown por ação vale para todos os usuários", () => {
    const c = new Cooldowns();
    c.tryConsume("u1", "resumo", false, 0, L);
    expect(c.tryConsume("u2", "resumo", false, 10_000, L)).toEqual({ ok: false, layers: ["acao"], remainingMs: 35_000 });
    expect(c.tryConsume("u2", "vibe", false, 10_000, L)).toEqual({ ok: true });
  });

  it("pedido barrado não inicia nem estende nada", () => {
    const c = new Cooldowns();
    c.tryConsume("u1", "resumo", false, 0, L);
    c.tryConsume("u2", "resumo", false, 10_000, L); // barrado pela ação
    expect(c.tryConsume("u2", "vibe", false, 11_000, L)).toEqual({ ok: true }); // u2 não ganhou cooldown individual
    expect(c.tryConsume("u3", "resumo", false, 45_000, L)).toEqual({ ok: true }); // ação não foi estendida
  });

  it("global: no máximo N por minuto, em janela deslizante", () => {
    const c = new Cooldowns();
    for (let i = 0; i < 5; i++) expect(c.tryConsume(`u${i}`, `a${i}`, false, i * 1000, L).ok).toBe(true);
    expect(c.tryConsume("u9", "a9", false, 5000, L)).toEqual({ ok: false, layers: ["global"], remainingMs: 55_000 });
    expect(c.tryConsume("u9", "a9", false, 60_000, L)).toEqual({ ok: true });
  });

  it("broadcaster é isento do individual e do por ação, mas conta no global", () => {
    const c = new Cooldowns();
    expect(c.tryConsume("b", "resumo", true, 0, L).ok).toBe(true);
    expect(c.tryConsume("b", "resumo", true, 1000, L).ok).toBe(true);
    expect(c.tryConsume("u1", "resumo", false, 2000, L).ok).toBe(true); // broadcaster não reserva a ação
    for (let i = 0; i < 2; i++) c.tryConsume("b", "resumo", true, 3000 + i, L);
    expect(c.tryConsume("b", "resumo", true, 5000, L)).toMatchObject({ ok: false, layers: ["global"] });
  });

  it("com várias camadas barrando, vale o maior tempo restante", () => {
    const c = new Cooldowns();
    c.tryConsume("u1", "resumo", false, 0, L);
    expect(c.tryConsume("u1", "resumo", false, 1000, L)).toEqual({ ok: false, layers: ["usuario", "acao"], remainingMs: 59_000 });
  });
});

describe("PhraseGate", () => {
  it("uma vez por usuário durante a janela", () => {
    const g = new PhraseGate();
    expect(g.tryUser("u1", 0, 30_000, 10_000)).toBe(true);
    expect(g.tryUser("u1", 15_000, 30_000, 10_000)).toBe(false);
    expect(g.tryUser("u1", 30_000, 30_000, 10_000)).toBe(true);
  });

  it("teto global de 1 frase a cada 10s somando usuários", () => {
    const g = new PhraseGate();
    expect(g.tryUser("u1", 0, 60_000, 10_000)).toBe(true);
    expect(g.tryUser("u2", 5_000, 60_000, 10_000)).toBe(false);
    expect(g.tryUser("u2", 10_000, 60_000, 10_000)).toBe(true); // u2 não foi marcado quando barrado
  });
});

describe("frases", () => {
  it("troca {usuario} e {segundos}, arredondando para cima", () => {
    expect(fillPhrase("Calma, {usuario}! Volto em {segundos}s.", { displayName: "Fulano", remainingMs: 4100 })).toBe(
      "Calma, @Fulano! Volto em 5s.",
    );
  });

  it("sorteia da coleção", () => {
    expect(pickRandom(["a", "b", "c"], () => 0.99)).toBe("c");
    expect(pickRandom([], () => 0)).toBeUndefined();
  });
});
