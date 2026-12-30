// Tokens da Twitch em data/auth/tokens.json (fora do git; TECH_STACK_BOT.md, seção 3).
// Nunca registrar o conteúdo deste arquivo em log.
import fs from "node:fs";
import path from "node:path";
import type { AccessToken } from "@twurple/auth";
import { paths } from "../paths.js";
import { writeFileAtomic } from "../fsutil.js";

export interface StoredTokens {
  userId: string;
  userName: string;
  token: AccessToken;
}

export const TOKENS_FILE = path.join(paths.auth, "tokens.json");

export function readTokens(file = TOKENS_FILE): StoredTokens | null {
  try {
    const data = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<StoredTokens>;
    if (!data.userId || !data.userName || !data.token?.accessToken) return null;
    return data as StoredTokens;
  } catch {
    return null;
  }
}

/** Grava de forma atômica (arquivo temporário + renomear), para uma queda no meio não corromper. */
export function writeTokens(tokens: StoredTokens, file = TOKENS_FILE): void {
  writeFileAtomic(file, JSON.stringify(tokens, null, 2), 0o600);
}

export function deleteTokens(file = TOKENS_FILE): void {
  fs.rmSync(file, { force: true });
}
