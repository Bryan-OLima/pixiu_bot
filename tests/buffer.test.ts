import { describe, expect, it } from "vitest";
import { ChatBuffer, formatBuffer, isShortSpam, stripEmotes, type IncomingChat } from "../src/bot/buffer.js";

const msg = (text: string, id = "1", extra: Partial<IncomingChat> = {}): IncomingChat => ({ userId: id, userName: `user${id}`, text, emoteRanges: [], ...extra });
const MIN = 60_000;

describe("filtros de entrada do buffer", () => {
  it("tira emotes nativos pela posição", () => {
    expect(stripEmotes("Kappa oi Kappa", ["0-4", "9-13"]).trim()).toBe("oi");
  });

  it("spam curto", () => {
    for (const s of ["F", "+1", "kkkkkk", "hahaha", "aaaaaa", "KKKKK"]) expect(isShortSpam(s)).toBe(true);
    for (const s of ["que boss difícil", "gg wp", "KEKW"]) expect(isShortSpam(s)).toBe(false);
  });

  it("recusa vazia, só emote, link, spam e repetição do mesmo usuário", () => {
    const b = new ChatBuffer(25, 150, 60);
    expect(b.add(msg("Kappa", "1", { emoteRanges: ["0-4"] }), 0)).toBe("empty");
    expect(b.add(msg("olha https://site.com"), 0)).toBe("link");
    expect(b.add(msg("segue lá no canal.tv/x"), 0)).toBe("link");
    expect(b.add(msg("kkkk"), 0)).toBe("spam");
    expect(b.add(msg("que boss difícil"), 0)).toBeNull();
    expect(b.add(msg("que boss difícil"), 1000)).toBe("repeat");
    expect(b.add(msg("que boss difícil", "2"), 1000)).toBeNull();
  });
});

describe("ChatBuffer", () => {
  it("corta em 150 caracteres e guarda o contexto do reply", () => {
    const b = new ChatBuffer(25, 150, 60);
    b.add(msg("abc ".repeat(75), "1", { replyTo: { userName: "fulano", text: "b".repeat(100) } }), 0);
    const [e] = b.read({ historySize: 25, maxChars: null, maxAgeMin: 15 }, 0);
    expect(Array.from(e!.text).length).toBe(151); // 150 + reticências
    expect(e!.replyTo!.snippet.length).toBe(61);
  });

  it("guarda só as últimas N", () => {
    const b = new ChatBuffer(3, 150, 60);
    for (let i = 0; i < 5; i++) b.add(msg(`mensagem numero ${i}`), i);
    expect(b.size).toBe(3);
  });

  it("lê as mais recentes, respeitando idade, quantidade e teto de caracteres", () => {
    const b = new ChatBuffer(25, 150, 60);
    b.add(msg("mensagem velha demais"), 0);
    for (let i = 0; i < 5; i++) b.add(msg(`texto ${i} com dez`), 20 * MIN + i); // 14 caracteres cada
    const now = 20 * MIN + 10;
    expect(b.read({ historySize: 25, maxChars: null, maxAgeMin: 15 }, now)).toHaveLength(5);
    expect(b.read({ historySize: 2, maxChars: null, maxAgeMin: 15 }, now).map((e) => e.text)).toEqual(["texto 3 com dez", "texto 4 com dez"]);
    expect(b.read({ historySize: 25, maxChars: 30, maxAgeMin: 15 }, now)).toHaveLength(2);
  });

  it("opt-out tira as mensagens da pessoa", () => {
    const b = new ChatBuffer(25, 150, 60);
    b.add(msg("mensagem do um", "1"), 0);
    b.add(msg("mensagem do dois", "2"), 0);
    b.removeUser("1");
    expect(b.read({ historySize: 25, maxChars: null, maxAgeMin: 15 }, 0).map((e) => e.userId)).toEqual(["2"]);
  });

  it("formata como nome: texto", () => {
    const b = new ChatBuffer(25, 150, 60);
    b.add(msg("boa jogada", "1", { replyTo: { userName: "fulano", text: "viu isso?" } }), 0);
    b.add(msg("que boss difícil", "2"), 0);
    expect(formatBuffer(b.read({ historySize: 25, maxChars: null, maxAgeMin: 15 }, 0))).toBe(
      'user1 (respondendo fulano: "viu isso?"): boa jogada\nuser2: que boss difícil',
    );
  });
});
