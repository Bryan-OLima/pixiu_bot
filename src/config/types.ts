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
  /** Recebe a linha "Jogo atual: ... Título da live: ..." no prompt. Ausente = false. */
  gameContext?: boolean;
  /** Desligada: o bot ignora a ação em silêncio, até para o broadcaster. Ausente = ligada. */
  enabled?: boolean;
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
  /** Palavras legítimas que contêm um termo bloqueado (vale para todas as categorias). */
  permitidos?: string[];
  nivel1: Record<string, BlocklistCategory>;
  nivel2: Record<string, BlocklistCategory>;
}

// limits.json (ARCHITECTURE_BOT.md, seções 3, 3.1 e 8).
export type ProviderKind = "gemini" | "groq";
/** "default": não envia parâmetro de raciocínio. Outros valores vão como estão (ex.: reasoning_effort da Groq). */
export type Thinking = "default" | "off" | "low" | "medium" | "high";
/** daily: zera num horário fixo do fuso indicado. rolling24h: janela deslizante de 24 h. */
export type QuotaReset = { type: "daily"; timeZone: string } | { type: "rolling24h" };
export interface ProviderLimits {
  id: string;
  kind: ProviderKind;
  /** O primeiro é o principal; os seguintes são reserva (usados se o modelo não existir mais). */
  models: string[];
  thinking: Thinking;
  /** Teto de tokens de saída deste provedor; null = usa o maxTokens da ação. */
  maxTokens: number | null;
  timeoutMs: number;
  /** providerMax: teto do plano do provedor (o que a conta mostra); o limit não pode passar dele. */
  daily: { unit: "requests" | "tokens"; limit: number; providerMax?: number; thresholdPct: number; reset: QuotaReset };
  pause: { on429Ms: number; failuresInRow: number; failurePauseMs: number };
}
export interface Limits {
  /** Ordem de tentativa: o primeiro é o principal, o seguinte é o fallback. */
  providers: ProviderLimits[];
  /** Estimativa de tokens quando o provedor não informa (unit "tokens"). */
  charsPerToken: number;
}

// commands.json (marco 8, etapas 7 e 8; ROADMAP_BOT.md, "Comandos com !").
export type CommandType = "texto" | "acao";
export interface Command {
  /** Sem o "!", minúsculas (ex.: "personas" responde a "!personas"). */
  name: string;
  type: CommandType;
  /** Desligado: ignorado. Ausente = ligado. */
  enabled?: boolean;
  /** Tipo texto: a resposta fixa. Aceita {usuario}. */
  text?: string;
  /** Tipo acao: a ação de IA que o comando dispara e, se quiser, a persona. */
  action?: string;
  persona?: string | null;
  /** Intervalo mínimo entre duas respostas do comando (para o canal todo). */
  cooldownMs: number;
  /** Quem pode usar (o broadcaster sempre pode). */
  roles: Role[];
}
export interface Commands {
  commands: Command[];
}

export interface Config {
  actions: Actions;
  permissions: Permissions;
  personas: Personas;
  messages: Messages;
  settings: Settings;
  blocklist: Blocklist;
  limits: Limits;
  commands: Commands;
}

export const CONFIG_FILES = {
  actions: "actions.json",
  permissions: "permissions.json",
  personas: "personas.json",
  messages: "messages.json",
  settings: "settings.json",
  blocklist: "blocklist.json",
  limits: "limits.json",
  commands: "commands.json",
} as const satisfies Record<keyof Config, string>;
