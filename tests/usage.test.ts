import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { UsageTracker, dayKey } from "../src/ai/usage.js";
import { validateLimits } from "../src/config/validate.js";
import type { ProviderLimits } from "../src/config/types.js";
import { paths } from "../src/paths.js";

const tmpDirs: string[] = [];
afterEach(() => {
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});
function tmpFile(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pixiu-usage-"));
  tmpDirs.push(dir);
  return path.join(dir, "usage.json");
}

const base = {
  kind: "gemini",
  models: ["m"],
  thinking: "default",
  maxTokens: null,
  timeoutMs: 4000,
  pause: { on429Ms: 120000, failuresInRow: 3, failurePauseMs: 120000 },
} as const;
const daily: ProviderLimits = { ...base, id: "g", daily: { unit: "requests", limit: 10, thresholdPct: 95, reset: { type: "daily", timeZone: "America/Los_Angeles" } } };
const rolling: ProviderLimits = { ...base, id: "q", kind: "groq", daily: { unit: "requests", limit: 4, thresholdPct: 100, reset: { type: "rolling24h" } } };

// 28/12/2026 10:00 UTC = 02:00 em Los Angeles.
const T0 = Date.UTC(2026, 11, 28, 10, 0, 0);
const HOUR = 3_600_000;

describe("dayKey", () => {
  it("usa o fuso do provedor", () => {
    expect(dayKey(Date.UTC(2026, 11, 28, 5, 0, 0), "America/Los_Angeles")).toBe("2026-12-27");
    expect(dayKey(Date.UTC(2026, 11, 28, 5, 0, 0), "UTC")).toBe("2026-12-28");
  });
});

describe("UsageTracker", () => {
  it("diário: soma no dia, teto em 95% e zera quando o dia de cota vira", () => {
    const u = new UsageTracker(tmpFile());
    expect(u.cap(daily)).toBe(9);
    for (let i = 0; i < 9; i++) u.add(daily, 1, T0);
    expect(u.isExhausted(daily, T0)).toBe(true);
    expect(u.used(daily, T0 + 22 * HOUR)).toBe(0); // 00:00 do dia seguinte em LA
  });

  it("janela de 24 h: o uso antigo sai da conta aos poucos", () => {
    const u = new UsageTracker(tmpFile());
    u.add(rolling, 1, T0);
    u.add(rolling, 3, T0 + 12 * HOUR);
    expect(u.isExhausted(rolling, T0 + 12 * HOUR)).toBe(true);
    expect(u.used(rolling, T0 + 24 * HOUR)).toBe(3);
  });

  it("sobrevive a reinício", () => {
    const file = tmpFile();
    new UsageTracker(file).add(daily, 2, T0);
    expect(new UsageTracker(file).used(daily, T0)).toBe(2);
  });
});

describe("validateLimits", () => {
  it("o limits.json do projeto é válido", () => {
    const data = JSON.parse(fs.readFileSync(path.join(paths.config, "limits.json"), "utf8"));
    expect(validateLimits(data).errors).toEqual([]);
  });

  it("acusa fuso e unidade inválidos", () => {
    const bad = { charsPerToken: 2.7, providers: [{ ...daily, daily: { ...daily.daily, unit: "x", reset: { type: "daily", timeZone: "Lugar/Nenhum" } } }] };
    const errs = validateLimits(bad).errors.join("\n");
    expect(errs).toContain("daily.unit");
    expect(errs).toContain("timeZone");
  });
});
