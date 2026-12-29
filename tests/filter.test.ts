// Testes com uma lista FALSA de palavras neutras: nenhum termo real do blocklist aparece aqui.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ContentFilter, FilterCache, maskNames, normalizeForFilter } from "../src/filter/filter.js";
import type { Blocklist } from "../src/config/types.js";
import { paths } from "../src/paths.js";

const fake: Blocklist = {
  permitidos: ["bananada"],
  nivel1: {
    frutas: { match: "palavra", termos: ["banana"] },
    frases: { match: "trecho", termos: ["pera podre"] },
    dados: { match: "regex", termos: ["\\b\\d{3}\\.\\d{3}\\.\\d{3}-\\d{2}\\b"] },
  },
  nivel2: {
    segura: { match: "palavra", entrada: "segurar", termos: ["abacaxi", "seu kiwi"] },
    alerta: { match: "palavra", entrada: "alertar", termos: ["caju-doce", "limao"], permitidos: ["limonada"] },
  },
};
const f = new ContentFilter(fake);

describe("normalizeForFilter", () => {
  it("minúsculas, sem acento, leetspeak, pontuação e repetições 3+", () => {
    expect(normalizeForFilter("B4N4NA!!!")).toBe("b4n4na"); // 4 não é leet
    expect(normalizeForFilter("Abac@x1")).toBe("abacaxi");
    expect(normalizeForFilter("LIMÃÃÃÃO")).toBe("limao");
    expect(normalizeForFilter("carro passa")).toBe("carro passa"); // duplas ficam
    expect(normalizeForFilter("caju-doce, né?")).toBe("caju doce ne");
  });
});

describe("ContentFilter", () => {
  it("palavra inteira não pega palavra maior", () => {
    expect(f.check("adoro banana").level1).toMatchObject({ category: "frutas", terms: ["banana"] });
    expect(f.check("bananeira bonita").level1).toBeNull();
  });

  it("trecho pega dentro do texto, com pontuação no meio", () => {
    expect(f.check("que PERA... podre!").level1).toMatchObject({ category: "frases" });
  });

  it("regex roda no texto original", () => {
    expect(f.check("meu cpf 123.456.789-00").level1).toMatchObject({ category: "dados" });
    expect(f.check("meu cpf 12345678900").level1).toBeNull();
  });

  it("leetspeak e repetições disfarçadas são pegos", () => {
    expect(f.check("4b4c4x1").level2).toBeNull(); // 4 não vira a
    expect(f.check("abac@x1").level2).toMatchObject({ category: "segura" });
    expect(f.check("limããããão").level2).toMatchObject({ category: "alerta" });
  });

  it("termo com hífen bate também sem hífen; frase fixa bate", () => {
    expect(f.check("caju doce").level2).toMatchObject({ category: "alerta" });
    expect(f.check("caju-doce").level2).toMatchObject({ category: "alerta" });
    expect(f.check("olha, seu kiwi").level2).toMatchObject({ category: "segura" });
  });

  it("permitidos (global e da categoria) evitam falso positivo", () => {
    expect(f.check("bananada caseira").level1).toBeNull();
    expect(f.check("limonada gelada").level2).toBeNull();
  });

  it("nível 2: segurar tem prioridade sobre alertar", () => {
    const r = f.check("limao e abacaxi");
    expect(r.level2).toMatchObject({ category: "segura", entrada: "segurar" });
    expect(r.hits).toHaveLength(2);
  });

  it("nomes de usuário citados são mascarados", () => {
    expect(f.check("o banana falou", ["Banana"]).level1).toBeNull();
    expect(f.check("@banana boa jogada", ["banana"]).level1).toBeNull();
    expect(maskNames("oi @Fulano e fulano2", ["fulano"])).toBe("oi usuario e fulano2");
  });

  it("texto limpo passa", () => {
    expect(f.check("que boss difícil")).toEqual({ hits: [], level1: null, level2: null });
  });
});

describe("FilterCache", () => {
  it("recompila só quando o blocklist muda", () => {
    const c = new FilterCache();
    const a = c.get(fake);
    expect(c.get(fake)).toBe(a);
    expect(c.get({ ...fake })).not.toBe(a);
  });

  it("o blocklist real compila sem erro", () => {
    const real = JSON.parse(fs.readFileSync(path.join(paths.config, "blocklist.json"), "utf8")) as Blocklist;
    expect(() => new ContentFilter(real).check("que boss difícil")).not.toThrow();
  });
});
