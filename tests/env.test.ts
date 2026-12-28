import { describe, expect, it } from "vitest";
import { secretValues, validateEnv } from "../src/env.js";

const FAKE = {
  TWITCH_CLIENT_ID: "fake-client-id",
  TWITCH_CLIENT_SECRET: "fake-client-secret",
  TWITCH_CHANNEL: "Pixiu_Bot",
};

describe("validateEnv", () => {
  it("aceita o mínimo do marco 1 e aplica os padrões", () => {
    const r = validateEnv(FAKE, 1);
    expect(r.errors).toEqual([]);
    expect(r.env?.port).toBe(3737);
    expect(r.env?.logLevel).toBe("info");
    expect(r.env?.twitchChannel).toBe("pixiu_bot");
  });

  it("acusa as variáveis obrigatórias do marco atual pelo nome, sem valores", () => {
    const r = validateEnv({ TWITCH_CHANNEL: "pixiu_bot" }, 1);
    expect(r.env).toBeNull();
    expect(r.errors.join(" ")).toContain("TWITCH_CLIENT_ID");
    expect(r.errors.join(" ")).toContain("TWITCH_CLIENT_SECRET");
  });

  it("variáveis de marcos futuros vazias geram só aviso", () => {
    const r = validateEnv(FAKE, 1);
    expect(r.warnings.some((w) => w.includes("GEMINI_API_KEY"))).toBe(true);
    expect(r.warnings.some((w) => w.includes("DASHBOARD_PASSWORD_HASH"))).toBe(true);
  });

  it("no marco 3 as chaves de IA passam a ser obrigatórias", () => {
    const r = validateEnv(FAKE, 3);
    expect(r.errors.some((e) => e.includes("GEMINI_API_KEY"))).toBe(true);
  });

  it("rejeita PORT, LOG_LEVEL e canal inválidos", () => {
    expect(validateEnv({ ...FAKE, PORT: "abc" }, 1).errors.length).toBe(1);
    expect(validateEnv({ ...FAKE, LOG_LEVEL: "verbose" }, 1).errors.length).toBe(1);
    expect(validateEnv({ ...FAKE, TWITCH_CHANNEL: "https://twitch.tv/x" }, 1).errors.length).toBe(1);
  });

  it("resolve REPORTS_REPO_PATH relativo a partir da raiz do projeto", () => {
    const r = validateEnv({ ...FAKE, REPORTS_REPO_PATH: "../pixiu_reports" }, 1);
    expect(r.env?.reportsRepoPath).toMatch(/pixiu_reports$/);
    expect(r.env?.reportsRepoPath).not.toContain("..");
  });

  it("lista só os valores secretos", () => {
    const s = secretValues({ ...FAKE, GROQ_API_KEY: "gsk_fake_123" });
    expect(s).toContain("fake-client-secret");
    expect(s).toContain("gsk_fake_123");
    expect(s).not.toContain("fake-client-id");
  });
});
