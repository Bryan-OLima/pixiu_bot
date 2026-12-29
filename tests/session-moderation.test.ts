import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ModerationLog, type NewEntry } from "../src/moderation/log.js";
import { Session, sessionId } from "../src/session.js";

const tmpDirs: string[] = [];
afterEach(() => {
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});
function tmp(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "pixiu-mod-"));
  tmpDirs.push(d);
  return d;
}

const MIN = 60_000;
const T0 = new Date(2026, 11, 29, 20, 5, 9).getTime();

describe("Session", () => {
  it("id no formato AAAA-MM-DD_HHMMSS", () => {
    expect(sessionId(T0)).toBe("2026-12-29_200509");
  });

  it("continua a sessão depois de uma queda dentro da janela", () => {
    const file = path.join(tmp(), "session.json");
    const a = Session.open(T0, 10, file);
    expect(a.resumed).toBe(false);
    const b = Session.open(T0 + 5 * MIN, 10, file);
    expect(b).toMatchObject({ id: a.id, resumed: true });
  });

  it("abre outra sessão fora da janela ou depois de encerrar", () => {
    const file = path.join(tmp(), "session.json");
    const a = Session.open(T0, 10, file);
    expect(Session.open(T0 + 11 * MIN, 10, file).id).not.toBe(a.id);
    const c = Session.open(T0 + 20 * MIN, 10, file);
    c.close(T0 + 20 * MIN);
    expect(Session.open(T0 + 21 * MIN, 10, file).resumed).toBe(false);
  });
});

const entry = (over: Partial<NewEntry> = {}): NewEntry => ({
  user: "fulano",
  type: "auto_input_n1",
  direction: "input",
  category: "ameacas",
  flagged: ["termo"],
  action: "explica",
  persona: "narrador",
  request: "texto do pedido",
  response: null,
  ...over,
});

describe("ModerationLog", () => {
  it("só acrescenta linhas, com UUID e horário", () => {
    const dir = tmp();
    const log = new ModerationLog("2026-12-29_200509", dir);
    const id = log.append(entry(), T0);
    log.append(entry({ type: "input_n2" }), T0);
    const lines = fs.readFileSync(log.file, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ id, user: "fulano", request: "texto do pedido", ts: new Date(T0).toISOString() });
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("depois de uma queda, pendentes sem decisão viram review_expired", () => {
    const dir = tmp();
    const old = new ModerationLog("2026-12-29_190000", dir);
    const pending = old.append(entry({ type: "review_pending" }));
    const decided = old.append(entry({ type: "review_pending" }));
    old.append(entry({ id: decided, type: "review_approved" }));
    const now = new ModerationLog("2026-12-29_200000", dir);
    expect(now.expireOrphans()).toBe(1);
    const lines = fs.readFileSync(old.file, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    expect(lines.at(-1)).toMatchObject({ id: pending, type: "review_expired" });
    expect(now.expireOrphans()).toBe(0);
  });

  it("apaga arquivos com mais de 30 dias, nunca o da sessão atual", () => {
    const dir = tmp();
    new ModerationLog("2026-11-01_100000", dir).append(entry());
    new ModerationLog("2026-12-20_100000", dir).append(entry());
    const cur = new ModerationLog("2026-12-29_100000", dir);
    cur.append(entry());
    expect(cur.cleanup(30, T0)).toBe(1);
    expect(fs.readdirSync(dir).sort()).toEqual(["2026-12-20_100000.jsonl", "2026-12-29_100000.jsonl"]);
  });
});
