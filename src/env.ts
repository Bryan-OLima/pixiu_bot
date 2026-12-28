// Leitura e validação do .env (ARCHITECTURE_BOT.md, seção 11).
// Nunca imprime valores: só nomes de variáveis.
import fs from "node:fs";
import { paths, resolveFromRoot } from "./paths.js";

export const LOG_LEVELS = ["erro", "aviso", "info", "debug"] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export interface Env {
  twitchClientId: string;
  twitchClientSecret: string;
  twitchChannel: string;
  broadcasterUser: string | null;
  geminiApiKey: string | null;
  groqApiKey: string | null;
  dashboardPasswordHash: string | null;
  port: number;
  logLevel: LogLevel;
  reportsRepoPath: string | null;
}

/** Variáveis que guardam segredos: o logger as mascara se aparecerem em alguma mensagem. */
export const SECRET_VARS = [
  "TWITCH_CLIENT_SECRET",
  "GEMINI_API_KEY",
  "GROQ_API_KEY",
  "DASHBOARD_PASSWORD_HASH",
] as const;

/** Obrigatórias a partir de cada marco. Antes disso, se vazias, geram só aviso. */
const REQUIRED_FROM_MILESTONE: Record<string, number> = {
  TWITCH_CLIENT_ID: 1,
  TWITCH_CLIENT_SECRET: 1,
  TWITCH_CHANNEL: 1,
  GEMINI_API_KEY: 3,
  GROQ_API_KEY: 3,
  DASHBOARD_PASSWORD_HASH: 5,
};

export interface EnvResult {
  env: Env | null;
  errors: string[];
  warnings: string[];
}

type Raw = Record<string, string | undefined>;

function value(raw: Raw, name: string): string | null {
  const v = raw[name]?.trim();
  return v ? v : null;
}

/** Valida as variáveis já carregadas. `milestone` é o marco atual do projeto. */
export function validateEnv(raw: Raw, milestone: number): EnvResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  for (const [name, from] of Object.entries(REQUIRED_FROM_MILESTONE)) {
    if (value(raw, name)) continue;
    if (milestone >= from) errors.push(`${name} está vazia ou não existe no .env.`);
    else warnings.push(`${name} ainda está vazia (necessária a partir do marco ${from}).`);
  }

  let port = 3737;
  const rawPort = value(raw, "PORT");
  if (rawPort) {
    const n = Number(rawPort);
    if (!Number.isInteger(n) || n < 1 || n > 65535) errors.push("PORT precisa ser um número inteiro entre 1 e 65535.");
    else port = n;
  }

  let logLevel: LogLevel = "info";
  const rawLevel = value(raw, "LOG_LEVEL");
  if (rawLevel) {
    if ((LOG_LEVELS as readonly string[]).includes(rawLevel)) logLevel = rawLevel as LogLevel;
    else errors.push(`LOG_LEVEL precisa ser um destes: ${LOG_LEVELS.join(", ")}.`);
  }

  const channel = value(raw, "TWITCH_CHANNEL");
  if (channel && !/^[a-zA-Z0-9_]{3,25}$/.test(channel)) {
    errors.push("TWITCH_CHANNEL precisa ser o nome do canal (letras, números e _), sem @ nem URL.");
  }

  const reports = value(raw, "REPORTS_REPO_PATH");

  if (errors.length > 0) return { env: null, errors, warnings };

  return {
    env: {
      twitchClientId: value(raw, "TWITCH_CLIENT_ID") ?? "",
      twitchClientSecret: value(raw, "TWITCH_CLIENT_SECRET") ?? "",
      twitchChannel: (channel ?? "").toLowerCase(),
      broadcasterUser: value(raw, "BROADCASTER_USER")?.toLowerCase() ?? null,
      geminiApiKey: value(raw, "GEMINI_API_KEY"),
      groqApiKey: value(raw, "GROQ_API_KEY"),
      dashboardPasswordHash: value(raw, "DASHBOARD_PASSWORD_HASH"),
      port,
      logLevel,
      reportsRepoPath: reports ? resolveFromRoot(reports) : null,
    },
    errors,
    warnings,
  };
}

/** Carrega o .env da raiz do projeto (se existir) para process.env. */
export function loadEnvFile(file = paths.env): boolean {
  if (!fs.existsSync(file)) return false;
  process.loadEnvFile(file);
  return true;
}

/** Valores secretos presentes, para o logger mascarar. */
export function secretValues(raw: Raw): string[] {
  return SECRET_VARS.map((n) => value(raw, n)).filter((v): v is string => v !== null && v.length >= 4);
}
