import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { Logger } from "../src/logger.js";

const tmpDirs: string[] = [];
function tmp(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "pixiu-log-"));
  tmpDirs.push(d);
  return d;
}
afterEach(() => {
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe("Logger", () => {
  it("mascara segredos registrados", () => {
    const log = new Logger({ dir: null, console: false });
    log.setSecrets(["segredo-super-123"]);
    expect(log.redact("token=segredo-super-123 ok")).toBe("token=*** ok");
  });

  it("respeita o nível e grava um arquivo por dia", () => {
    const dir = tmp();
    const log = new Logger({ dir, console: false, level: "aviso" });
    log.info("não deve aparecer");
    log.aviso("aparece");
    const files = fs.readdirSync(dir);
    expect(files).toHaveLength(1);
    const content = fs.readFileSync(path.join(dir, files[0]!), "utf8");
    expect(content).toContain("[aviso] aparece");
    expect(content).not.toContain("não deve aparecer");
  });

  it("apaga logs mais velhos que a retenção", () => {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, "2026-12-01.log"), "");
    fs.writeFileSync(path.join(dir, "2026-12-20.log"), "");
    fs.writeFileSync(path.join(dir, "outro.txt"), "");
    const log = new Logger({ dir, console: false });
    const removed = log.cleanup(14, new Date("2026-12-28T12:00:00"));
    expect(removed).toBe(1);
    expect(fs.readdirSync(dir).sort()).toEqual(["2026-12-20.log", "outro.txt"]);
  });
});
