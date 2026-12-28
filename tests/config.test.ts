import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ConfigError, ConfigStore, loadConfig } from "../src/config/store.js";
import { validateBlocklist, validatePersonas } from "../src/config/validate.js";
import { Logger } from "../src/logger.js";
import { paths } from "../src/paths.js";

const tmpDirs: string[] = [];
afterEach(() => {
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

/** Copia o config/ real para uma pasta temporária, para os testes mexerem à vontade. */
function copyConfig(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pixiu-cfg-"));
  tmpDirs.push(dir);
  for (const f of fs.readdirSync(paths.config)) fs.copyFileSync(path.join(paths.config, f), path.join(dir, f));
  return dir;
}
function edit(dir: string, file: string, fn: (d: any) => void): void {
  const p = path.join(dir, file);
  const d = JSON.parse(fs.readFileSync(p, "utf8"));
  fn(d);
  fs.writeFileSync(p, JSON.stringify(d, null, 2));
}
function problems(fn: () => unknown): string[] {
  try {
    fn();
  } catch (e) {
    if (e instanceof ConfigError) return e.problems;
    throw e;
  }
  return [];
}
const quiet = (): Logger => new Logger({ dir: null, console: false });

describe("config/ do repositório", () => {
  it("é válido e carrega sem erros", () => {
    const { config } = loadConfig(paths.config);
    expect(config.personas.default).toBe("narrador");
    expect(Object.keys(config.actions)).toContain("pergunta");
    expect(config.settings.baseRule.length).toBeGreaterThan(0);
  });
});

describe("validação", () => {
  it("erro de sintaxe cita linha e coluna, sem o conteúdo", () => {
    const dir = copyConfig();
    fs.writeFileSync(path.join(dir, "blocklist.json"), '{\n  "nivel1": { "x": TERMO_SECRETO }\n}');
    const p = problems(() => loadConfig(dir));
    expect(p.join(" ")).toMatch(/blocklist\.json: JSON com erro de sintaxe/);
    expect(p.join(" ")).not.toContain("TERMO_SECRETO");
  });

  it("acusa persona padrão inexistente", () => {
    const dir = copyConfig();
    edit(dir, "personas.json", (d) => (d.default = "ninguem"));
    expect(problems(() => loadConfig(dir)).join(" ")).toContain("persona padrão");
  });

  it("acusa palavra-chave repetida entre ações", () => {
    const dir = copyConfig();
    edit(dir, "actions.json", (d) => d.vibe.keywords.push("resumo"));
    expect(problems(() => loadConfig(dir)).join(" ")).toContain('"resumo" já é palavra-chave');
  });

  it("acusa a mesma palavra ativando duas personas", () => {
    const r = validatePersonas({
      default: "a",
      personas: [
        { id: "a", name: "A", properName: "aa", emoji: "x", tags: ["raiva"], systemPrompt: "p" },
        { id: "b", name: "B", properName: "bb", emoji: "y", tags: ["Raiva"], systemPrompt: "p" },
      ],
    });
    expect(r.errors.join(" ")).toContain("ativa duas personas");
  });

  it("regex inválido no blocklist é erro e não cita o termo", () => {
    const r = validateBlocklist({
      nivel1: { dados: { match: "regex", termos: ["(abc_SEGREDO"] } },
      nivel2: { ofensas: { match: "palavra", entrada: "segurar", termos: [] } },
    });
    expect(r.errors.join(" ")).toContain("nivel1.dados.termos[0]");
    expect(r.errors.join(" ")).not.toContain("SEGREDO");
  });

  it("ação sem permissão e permissão sem ação viram avisos", () => {
    const dir = copyConfig();
    edit(dir, "permissions.json", (d) => {
      delete d.enquete;
      d.fantasma = ["mods"];
    });
    const { warnings } = loadConfig(dir);
    expect(warnings.join(" ")).toContain('"enquete" não tem permissão');
    expect(warnings.join(" ")).toContain('"fantasma" não existe');
  });

  it("normaliza tags e palavras-chave", () => {
    const dir = copyConfig();
    edit(dir, "personas.json", (d) => d.personas[0].tags.push("Irônico Mor"));
    const { config } = loadConfig(dir);
    expect(config.personas.personas[0]!.tags).toContain("ironico mor");
  });
});

describe("recarga", () => {
  it("arquivo inválido mantém a versão anterior", () => {
    const dir = copyConfig();
    const store = new ConfigStore(dir, quiet());
    fs.writeFileSync(path.join(dir, "settings.json"), "{ quebrado");
    expect(store.reload("settings")).toBe(false);
    expect(store.config.settings.keywordWindowWords).toBe(5);
  });

  it("arquivo válido passa a valer e avisa quem escuta", () => {
    const dir = copyConfig();
    const store = new ConfigStore(dir, quiet());
    let changed = "";
    store.onReload((_c, key) => (changed = key));
    edit(dir, "settings.json", (d) => (d.keywordWindowWords = 7));
    expect(store.reload("settings")).toBe(true);
    expect(store.config.settings.keywordWindowWords).toBe(7);
    expect(changed).toBe("settings");
  });

  it("recarga que quebra referência entre arquivos é recusada", () => {
    const dir = copyConfig();
    const store = new ConfigStore(dir, quiet());
    edit(dir, "personas.json", (d) => (d.personas = d.personas.filter((p: any) => p.id !== "rabugento")));
    expect(store.reload("personas")).toBe(false);
    expect(store.config.personas.personas.some((p) => p.id === "rabugento")).toBe(true);
  });
});
