import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { upsertEnvLine } from "../src/tools/set-password.js";
import { LoginLimiter, SessionStore, hashPassword, isValidHashFormat, verifyPassword } from "../src/web/auth.js";

const tmpDirs: string[] = [];
afterEach(() => {
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});
function tmpFile(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "pixiu-web-"));
  tmpDirs.push(d);
  return path.join(d, "sessions.json");
}

describe("senha", () => {
  it("hash scrypt confere só com a senha certa, e o sal muda o hash", () => {
    const h = hashPassword("senha-de-teste");
    expect(isValidHashFormat(h)).toBe(true);
    expect(h).not.toContain("senha-de-teste");
    expect(h).not.toContain("$");
    expect(verifyPassword("senha-de-teste", h)).toBe(true);
    expect(verifyPassword("outra", h)).toBe(false);
    expect(hashPassword("senha-de-teste")).not.toBe(h);
  });

  it("hash mal formado nunca confere", () => {
    expect(verifyPassword("x", "lixo")).toBe(false);
    expect(isValidHashFormat("lixo")).toBe(false);
  });

  it("grava a linha no .env sem mexer no resto", () => {
    expect(upsertEnvLine("A=1\nDASHBOARD_PASSWORD_HASH=\nB=2\n", "DASHBOARD_PASSWORD_HASH", "h")).toBe("A=1\nDASHBOARD_PASSWORD_HASH=h\nB=2\n");
    expect(upsertEnvLine("A=1", "DASHBOARD_PASSWORD_HASH", "h")).toBe("A=1\nDASHBOARD_PASSWORD_HASH=h\n");
  });
});

describe("SessionStore", () => {
  const DAY = 24 * 60 * 60_000;

  it("cria, valida, renova e expira; o arquivo não guarda o identificador", () => {
    const file = tmpFile();
    const s = new SessionStore(file, 30 * DAY);
    const id = s.create(0);
    expect(fs.readFileSync(file, "utf8")).not.toContain(id);
    expect(s.touch(id, 29 * DAY)).toBe(true); // renova até o dia 59
    expect(new SessionStore(file, 30 * DAY).touch(id, 58 * DAY)).toBe(true);
    expect(s.touch(id, 200 * DAY)).toBe(false);
  });

  it("apagar encerra a sessão só daquele aparelho", () => {
    const s = new SessionStore(tmpFile());
    const a = s.create();
    const b = s.create();
    s.delete(a);
    expect(s.touch(a)).toBe(false);
    expect(s.touch(b)).toBe(true);
  });
});

describe("LoginLimiter", () => {
  it("5 erros em 15 min bloqueiam o IP, mesmo com a senha certa, até a janela acabar", () => {
    const l = new LoginLimiter(5, 15 * 60_000);
    for (let i = 0; i < 4; i++) l.fail("1.1.1.1", i * 1000);
    expect(l.fail("1.1.1.1", 4000)).toBe(0);
    expect(l.check("1.1.1.1", 5000)).toEqual({ ok: false, locked: true, retryAfterSec: 895 });
    expect(l.check("2.2.2.2", 5000)).toEqual({ ok: true });
    expect(l.check("1.1.1.1", 15 * 60_000 + 1000)).toEqual({ ok: true });
  });

  it("acerto zera os erros", () => {
    const l = new LoginLimiter();
    l.fail("ip");
    l.reset("ip");
    expect(l.fail("ip")).toBe(4);
  });
});
