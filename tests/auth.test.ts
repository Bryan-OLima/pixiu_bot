import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildAuthorizeUrl, isExpectedAccount, redirectUri, stateMatches } from "../src/bot/auth.js";
import { readTokens, writeTokens } from "../src/bot/tokens.js";

describe("autorização", () => {
  it("monta a URL da Twitch com o redirect cadastrado e só os escopos de chat", () => {
    const u = new URL(buildAuthorizeUrl("cid", 3737, "abc"));
    expect(u.origin + u.pathname).toBe("https://id.twitch.tv/oauth2/authorize");
    expect(u.searchParams.get("redirect_uri")).toBe("http://localhost:3737/auth/callback");
    expect(u.searchParams.get("scope")).toBe("chat:read chat:edit");
    expect(u.searchParams.get("state")).toBe("abc");
    expect(u.searchParams.get("force_verify")).toBe("true");
    expect(redirectUri(3737)).toBe("http://localhost:3737/auth/callback");
  });

  it("aceita só a conta esperada", () => {
    expect(isExpectedAccount("Pixiu_Bot", "pixiu_bot")).toBe(true);
    expect(isExpectedAccount("siujoga", "pixiu_bot")).toBe(false);
    expect(isExpectedAccount(null, "pixiu_bot")).toBe(false);
  });

  it("confere o state", () => {
    expect(stateMatches("abc", "abc")).toBe(true);
    expect(stateMatches("abd", "abc")).toBe(false);
    expect(stateMatches(undefined, "abc")).toBe(false);
    expect(stateMatches("ab", "abc")).toBe(false);
  });

  it("grava e lê os tokens", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pixiu-tok-"));
    const file = path.join(dir, "auth", "tokens.json");
    writeTokens(
      { userId: "1", userName: "pixiu_bot", token: { accessToken: "a", refreshToken: "r", scope: [], expiresIn: 1, obtainmentTimestamp: 0 } },
      file,
    );
    expect(readTokens(file)?.userName).toBe("pixiu_bot");
    expect(readTokens(path.join(dir, "nada.json"))).toBeNull();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
