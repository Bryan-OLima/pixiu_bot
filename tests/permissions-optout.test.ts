import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { OptOutStore, parseOptOutCommand } from "../src/bot/optout.js";
import { canUse } from "../src/bot/permissions.js";
import type { Permissions } from "../src/config/types.js";

const perms: Permissions = { resumo: ["vips", "inscritos", "mods"], enquete: ["mods"], livre: ["todos"] };

describe("canUse", () => {
  it("broadcaster sempre pode, até em ação sem permissão definida", () => {
    expect(canUse(["broadcaster"], "enquete", perms)).toBe(true);
    expect(canUse(["broadcaster"], "nova", perms)).toBe(true);
  });

  it("ação sem permissão definida fica só para o broadcaster", () => {
    expect(canUse(["mods"], "nova", perms)).toBe(false);
  });

  it("vale qualquer papel do usuário", () => {
    expect(canUse(["inscritos"], "resumo", perms)).toBe(true);
    expect(canUse([], "resumo", perms)).toBe(false);
    expect(canUse(["inscritos"], "enquete", perms)).toBe(false);
    expect(canUse(["inscritos", "mods"], "enquete", perms)).toBe(true);
  });

  it('"todos" libera para qualquer um', () => {
    expect(canUse([], "livre", perms)).toBe(true);
  });
});

describe("parseOptOutCommand", () => {
  it("reconhece só como primeira palavra", () => {
    expect(parseOptOutCommand("!ignorar")).toBe("ignore");
    expect(parseOptOutCommand("  !VOLTAR agora")).toBe("back");
    expect(parseOptOutCommand("quero !ignorar")).toBeNull();
    expect(parseOptOutCommand("!ignorarr")).toBeNull();
  });
});

const tmpDirs: string[] = [];
afterEach(() => {
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});
function tmpFile(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pixiu-optout-"));
  tmpDirs.push(dir);
  return path.join(dir, "optout.json");
}

describe("OptOutStore", () => {
  const FIVE_MIN = 5 * 60_000;

  it("entra, sai e grava no arquivo", () => {
    const file = tmpFile();
    const s = new OptOutStore(file);
    expect(s.apply("ignore", "1", "fulano", 0, FIVE_MIN)).toEqual({ changed: true, confirm: true });
    expect(s.has("1")).toBe(true);
    expect(new OptOutStore(file).has("1")).toBe(true);
    s.apply("back", "1", "fulano", FIVE_MIN, FIVE_MIN);
    expect(new OptOutStore(file).has("1")).toBe(false);
  });

  it("comando repetido não muda nada e fica em silêncio", () => {
    const s = new OptOutStore(tmpFile());
    s.apply("ignore", "1", "fulano", 0, FIVE_MIN);
    expect(s.apply("ignore", "1", "fulano", 1000, FIVE_MIN)).toEqual({ changed: false, confirm: false });
    expect(s.apply("back", "2", "beltrano", 0, FIVE_MIN)).toEqual({ changed: false, confirm: false });
  });

  it("confirmação no máximo 1 vez a cada 5 minutos por usuário, mas a mudança vale na hora", () => {
    const s = new OptOutStore(tmpFile());
    s.apply("ignore", "1", "fulano", 0, FIVE_MIN);
    expect(s.apply("back", "1", "fulano", 60_000, FIVE_MIN)).toEqual({ changed: true, confirm: false });
    expect(s.has("1")).toBe(false);
    expect(s.apply("ignore", "1", "fulano", FIVE_MIN, FIVE_MIN)).toEqual({ changed: true, confirm: true });
  });

  it("arquivo inexistente vira lista vazia", () => {
    expect(new OptOutStore(tmpFile()).size).toBe(0);
  });
});
