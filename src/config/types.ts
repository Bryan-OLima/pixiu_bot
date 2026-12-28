// Formato dos arquivos de config/ (ARCHITECTURE_BOT.md, seção 11).

export type ReplyStyle = "mention" | "none";

export interface Action {
  keywords: string[];
  cooldownMs: number;
  maxTokens: number;
  historySize: number;
  maxChars?: number | null;
  maxAgeMin?: number;
  minMessages?: number;
  replyStyle: ReplyStyle;
  systemPrompt: string;
}
export type Actions = Record<string, Action>;

export const ROLES = ["todos", "inscritos", "vips", "mods", "broadcaster"] as const;
export type Role = (typeof ROLES)[number];
export type Permissions = Record<string, Role[]>;

export interface Persona {
  id: string;
  name: string;
  properName: string;
  emoji: string;
  tags: string[];
  systemPrompt: string;
}
export interface Personas {
  default: string;
  personas: Persona[];
}

export interface Messages {
  cooldown: string[];
  quotaExhausted: string[];
  providerFailure: string[];
  blockedResponse: string[];
  refusal: Record<string, string[]>; // por id de persona + "generica"
  underReview: string[];
  optout: { ignore: string; back: string };
  chatIdle: Record<string, string[]>; // por id de persona
  chatIdleFallback: string;
}

export interface Settings {
  twitch: { botUsername: string };
  keywordWindowWords: number;
  cooldowns: { userMs: number; globalPerMinute: number };
  queue: { maxItems: number; decisionTimeoutMs: number };
  text: { requestMaxChars: number; bufferMessageMaxChars: number; replyContextChars: number; responseMaxChars: number };
  messages: { globalMinIntervalMs: number; quotaNoticeIntervalMin: number; optoutConfirmIntervalMin: number };
  alerts: { level1SoundMuteMin: number };
  retention: { moderationDays: number; logsDays: number };
  helix: { pollIntervalMin: number };
  session: { resumeWindowMin: number };
  baseRule: string[];
}

export type MatchType = "palavra" | "trecho" | "regex";
export interface BlocklistCategory {
  match: MatchType;
  entrada?: "segurar" | "alertar";
  termos: string[];
  permitidos?: string[];
}
export interface Blocklist {
  nivel1: Record<string, BlocklistCategory>;
  nivel2: Record<string, BlocklistCategory>;
}

export interface Config {
  actions: Actions;
  permissions: Permissions;
  personas: Personas;
  messages: Messages;
  settings: Settings;
  blocklist: Blocklist;
}

export const CONFIG_FILES = {
  actions: "actions.json",
  permissions: "permissions.json",
  personas: "personas.json",
  messages: "messages.json",
  settings: "settings.json",
  blocklist: "blocklist.json",
} as const satisfies Record<keyof Config, string>;
