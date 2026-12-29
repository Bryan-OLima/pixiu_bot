// Eventos de estatística (STATS_BOT.md, seção 1): um por pedido ao bot, sem nenhum texto de mensagem.
// Funções puras: transformam a decisão/resultado do pipeline no evento gravado em data/stats/.
import type { AttemptLog } from "../ai/router.js";
import type { ReviewDecision } from "../moderation/queue.js";
import type { AiTrace, Decision, Outcome } from "../bot/pipeline.js";

export type StatsOutcome =
  | "ok"
  | "cooldown_user"
  | "cooldown_action"
  | "cooldown_global"
  | "denied"
  | "idle"
  | "blocked_input"
  | "blocked_output"
  | "review_approved"
  | "review_rejected"
  | "review_expired"
  | "queue_full"
  | "quota_error";

export type AttemptError = "429" | "timeout" | "erro" | "vazia" | "recusa" | null;

export interface StatsAttempt {
  provider: string;
  error: AttemptError;
  latencyMs: number;
  tokensIn: number | null;
  tokensOut: number | null;
}

export interface StatsEvent {
  ts: string;
  action: string;
  persona: string | null;
  user: string;
  outcome: StatsOutcome;
  /** Quem respondeu de fato (null se nada foi enviado). */
  provider: string | null;
  attempts: StatsAttempt[];
  skipped: string[];
}

export interface RestartEvent {
  ts: string;
  type: "restart";
}

export type StatsLine = StatsEvent | RestartEvent;

/** Pedido, sem o texto: só quem pediu, a ação e a persona. */
export interface RequestInfo {
  user: string;
  action: string;
  persona: string | null;
}

function attemptError(outcome: string): AttemptError {
  switch (outcome) {
    case "ok":
      return null;
    case "rate_limit":
      return "429";
    case "timeout":
      return "timeout";
    case "empty":
      return "vazia";
    case "safety":
      return "recusa";
    default:
      return "erro";
  }
}

export function toAttempts(attempts: AttemptLog[]): StatsAttempt[] {
  return attempts.map((a) => ({ provider: a.provider, error: attemptError(a.outcome), latencyMs: a.latencyMs, tokensIn: a.tokensIn, tokensOut: a.tokensOut }));
}

function event(r: RequestInfo, now: number, outcome: StatsOutcome, provider: string | null = null, trace?: AiTrace): StatsEvent {
  return {
    ts: new Date(now).toISOString(),
    action: r.action,
    persona: r.persona,
    user: r.user,
    outcome,
    provider,
    attempts: trace ? toAttempts(trace.attempts) : [],
    skipped: trace ? [...trace.skipped] : [],
  };
}

const COOLDOWN: Record<string, StatsOutcome> = { usuario: "cooldown_user", acao: "cooldown_action", global: "cooldown_global" };

/**
 * Evento de uma decisão do pipeline. null: não é pedido ao bot (opt-out, sem marcação, sem ação)
 * ou o evento sai depois (pedido aceito espera a IA; pedido segurado espera a fila).
 */
export function fromDecision(user: string, d: Decision, now: number): StatsEvent | null {
  switch (d.kind) {
    case "ignored":
      return d.reason === "noPermission" && d.action ? event({ user, action: d.action, persona: d.personaId ?? null }, now, "denied") : null;
    case "blocked":
      return event({ user, action: d.action, persona: d.personaId }, now, "blocked_input");
    case "cooldown":
      // Mais de uma camada ao mesmo tempo: vale a primeira (usuário, depois ação, depois global).
      return event({ user, action: d.action, persona: d.personaId }, now, COOLDOWN[d.layers[0] ?? "global"] ?? "cooldown_global");
    case "quota":
      return event({ user, action: d.action, persona: d.personaId }, now, "quota_error");
    case "idle":
      return event({ user, action: d.action, persona: d.personaId }, now, "idle");
    case "held":
      return d.review ? null : event({ user, action: d.action, persona: d.personaId }, now, "queue_full");
    default:
      return null;
  }
}

const REVIEW: Record<ReviewDecision, StatsOutcome> = {
  approved: "review_approved",
  rejected: "review_rejected",
  expired: "review_expired",
  shutdown: "review_expired",
};

/** Pedido segurado que não foi aprovado (aprovado segue para a IA e gera o evento no resultado). */
export function fromHeldDecision(r: RequestInfo, decision: ReviewDecision, now: number): StatsEvent | null {
  return decision === "approved" ? null : event(r, now, REVIEW[decision]);
}

/** Evento do resultado da IA. `approvedRequest`: o pedido tinha sido segurado e aprovado na fila. */
export function fromOutcome(r: RequestInfo, o: Outcome, now: number, approvedRequest = false): StatsEvent {
  switch (o.kind) {
    case "answered":
      return event(r, now, o.reviewed === "approved" || approvedRequest ? "review_approved" : "ok", o.provider, o);
    case "safety":
    case "blocked_output":
      return event(r, now, "blocked_output", null, o);
    case "review_refused":
      return event(r, now, o.decision === "queue_full" ? "queue_full" : REVIEW[o.decision], null, o);
    case "failure":
      return event(r, now, "quota_error", null, o);
    case "quota":
      return event(r, now, "quota_error");
  }
}
