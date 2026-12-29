import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runCommand } from "../src/console.js";
import { ModerationLog } from "../src/moderation/log.js";
import { ReviewQueue, type ReviewInput } from "../src/moderation/queue.js";

const tmpDirs: string[] = [];
afterEach(() => {
  vi.useRealTimers();
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});
function setup(maxItems = 5) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pixiu-q-"));
  tmpDirs.push(dir);
  const log = new ModerationLog("s", dir);
  const queue = new ReviewQueue(log, () => ({ maxItems, decisionTimeoutMs: 30_000 }));
  const lines = () => fs.readFileSync(log.file, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  return { queue, lines };
}
const item: ReviewInput = { kind: "response", user: "fulano", action: "explica", persona: "npc", category: "xingamentos", flagged: ["x"], request: "pedido", response: "resposta" };

describe("ReviewQueue", () => {
  it("expira em 30 s e registra review_expired com o mesmo id", async () => {
    vi.useFakeTimers();
    const { queue, lines } = setup();
    const r = queue.add(item)!;
    vi.advanceTimersByTime(30_000);
    expect(await r.decision).toBe("expired");
    const [a, b] = lines();
    expect(a).toMatchObject({ type: "review_pending" });
    expect(b).toMatchObject({ type: "review_expired", id: a.id });
  });

  it("limite de itens: o excedente é recusado e registrado como queue_full", () => {
    const { queue, lines } = setup(1);
    expect(queue.add(item)).not.toBeNull();
    expect(queue.add(item)).toBeNull();
    expect(lines().map((l) => l.type)).toEqual(["review_pending", "queue_full"]);
  });

  it("encerramento marca os pendentes como expirados", async () => {
    const { queue, lines } = setup();
    const r = queue.add(item)!;
    expect(queue.shutdown()).toBe(1);
    expect(await r.decision).toBe("shutdown");
    expect(lines().at(-1)).toMatchObject({ type: "review_expired" });
  });
});

describe("comandos do terminal", () => {
  it("fila, aprovar e rejeitar", async () => {
    const { queue } = setup();
    expect(runCommand("fila", queue)).toBe("Fila vazia.");
    const a = queue.add(item, 0)!;
    const b = queue.add(item, 0)!;
    const shown = runCommand("fila", queue, 10_000);
    expect(shown).toContain("[1] resposta da IA | fulano | explica/npc | xingamentos: x | expira em 20s");
    expect(shown).toContain("resposta: resposta");
    expect(runCommand("aprovar 1", queue)).toBe("Item 1 aprovado.");
    expect(runCommand("REJEITAR 2", queue)).toBe("Item 2 rejeitado.");
    expect(runCommand("aprovar 1", queue)).toContain("não está na fila");
    expect(runCommand("aprovar x", queue)).toContain("Use:");
    expect(await a.decision).toBe("approved");
    expect(await b.decision).toBe("rejected");
  });
});
