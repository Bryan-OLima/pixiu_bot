// Escolha do provedor: principal, depois fallback (ARCHITECTURE_BOT.md, seções 3 e 8).
// Pula quem está sem cota (teto de 95%) ou em pausa. Conta toda tentativa no orçamento.
import type { Limits, ProviderLimits } from "../config/types.js";
import { Breaker } from "./breaker.js";
import { callGemini, callGroq, type CallResult, type FetchLike, type Prompt } from "./providers.js";
import type { UsageTracker } from "./usage.js";

export type GenerateResult =
  | { kind: "ok"; text: string; provider: string; model: string; truncated: boolean; attempts: AttemptLog[]; skipped: string[] }
  | { kind: "safety"; provider: string; attempts: AttemptLog[]; skipped: string[] }
  | { kind: "quota" }
  | { kind: "failure"; attempts: AttemptLog[]; skipped: string[] };

export interface AttemptLog {
  provider: string;
  model: string;
  /** "ok", "safety" ou o tipo de falha. Nunca inclui texto. */
  outcome: string;
  status?: number;
  pausedMs?: number;
  /** Para as estatísticas (STATS_BOT.md, seção 1). */
  latencyMs: number;
  tokensIn: number | null;
  tokensOut: number | null;
}

/** Estado de um provedor para o chip do cabeçalho (FRONTEND_BOT.md, seção 3.1). */
export interface ProviderHealth {
  id: string;
  state: "ok" | "warn" | "down";
  /** Vai no lugar do "OK": "429", "timeout", "erro", "vazia" ou "cota". */
  label: string;
  /** Explicação curta para o hover; null quando está ok. */
  detail: string | null;
}

const FAILURE_LABEL: Record<string, string> = { rate_limit: "429", timeout: "timeout", error: "erro", empty: "vazia", model_missing: "erro" };

export interface RouterDeps {
  getLimits: () => Limits;
  usage: UsageTracker;
  keys: Record<string, string | null>; // por kind
  fetchImpl?: FetchLike;
  breaker?: Breaker;
}

export class AiRouter {
  readonly breaker: Breaker;
  /** Última falha de cada provedor (apagada no próximo sucesso). Só em memória. */
  private lastFailure = new Map<string, { kind: string; at: number }>();
  constructor(private readonly d: RouterDeps) {
    this.breaker = d.breaker ?? new Breaker();
  }

  private call(p: ProviderLimits, model: string, prompt: Prompt): Promise<CallResult> {
    const key = this.d.keys[p.kind];
    if (!key) return Promise.resolve({ ok: false, kind: "error" });
    const fn = p.kind === "gemini" ? callGemini : callGroq;
    return fn(p, model, key, prompt, this.d.fetchImpl ?? fetch);
  }

  /** Estado resumido para log/painel: quem está sem cota ou em pausa. */
  status(now: number): { id: string; used: number; cap: number; paused: boolean }[] {
    return this.d.getLimits().providers.map((p) => ({
      id: p.id,
      used: this.d.usage.used(p, now),
      cap: this.d.usage.cap(p),
      paused: this.breaker.isPaused(p.id, now),
    }));
  }

  /**
   * Verde: tudo certo. Amarelo: a última tentativa falhou (o pedido foi para o fallback ou deu erro).
   * Vermelho: sem cota, ou em pausa automática (3 falhas seguidas ou 429) até o próximo sucesso.
   */
  health(now: number): ProviderHealth[] {
    const hhmm = (t: number): string => new Date(t).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    return this.d.getLimits().providers.map((p): ProviderHealth => {
      if (this.d.usage.isExhausted(p, now)) return { id: p.id, state: "down", label: "cota", detail: "Cota do dia esgotada." };
      const fail = this.lastFailure.get(p.id);
      const label = fail ? (FAILURE_LABEL[fail.kind] ?? "erro") : "erro";
      const until = this.breaker.pausedUntilAt(p.id);
      if (until !== undefined) {
        const pause = now < until ? "Em pausa até " + hhmm(until) + "." : "A pausa acabou; o próximo pedido testa o provedor.";
        return { id: p.id, state: "down", label, detail: fail ? label + " às " + hhmm(fail.at) + ". " + pause : pause };
      }
      if (fail) return { id: p.id, state: "warn", label, detail: "Falhou (" + label + ") às " + hhmm(fail.at) + "." };
      return { id: p.id, state: "ok", label: "OK", detail: null };
    });
  }

  /** Todos sem cota: o pipeline usa antes de qualquer coisa para avisar o chat. */
  allExhausted(now: number): boolean {
    return this.d.getLimits().providers.every((p) => this.d.usage.isExhausted(p, now));
  }

  async generate(prompt: Prompt, now: () => number): Promise<GenerateResult> {
    const limits = this.d.getLimits();
    const attempts: AttemptLog[] = [];
    /** Provedores pulados por estarem em pausa automática. */
    const skipped: string[] = [];
    let anyAvailable = false;

    for (const p of limits.providers) {
      if (this.d.usage.isExhausted(p, now())) continue;
      anyAvailable = true;
      if (this.breaker.isPaused(p.id, now())) {
        skipped.push(p.id);
        continue;
      }

      const maxTokens = p.maxTokens ?? prompt.maxTokens;
      for (const model of p.models) {
        if (p.daily.unit === "requests") this.d.usage.add(p, 1, now());
        const t0 = now();
        const r = await this.call(p, model, { ...prompt, maxTokens });
        const base = { provider: p.id, model, latencyMs: Math.max(0, now() - t0), tokensIn: r.ok ? r.tokensIn : null, tokensOut: r.ok ? r.tokensOut : null };
        if (p.daily.unit === "tokens") {
          const tokens = r.ok && r.tokens !== null ? r.tokens : Math.ceil((prompt.system.length + prompt.user.length) / limits.charsPerToken);
          this.d.usage.add(p, tokens, now());
        }
        if (r.ok) {
          this.breaker.onSuccess(p.id);
          this.lastFailure.delete(p.id);
          attempts.push({ ...base, outcome: "ok" });
          return { kind: "ok", text: r.text, provider: p.id, model, truncated: r.truncated, attempts, skipped };
        }
        if (r.kind === "safety") {
          // Recusa por conteúdo: sem fallback (o outro provavelmente geraria algo parecido).
          this.breaker.onSuccess(p.id);
          this.lastFailure.delete(p.id);
          attempts.push({ ...base, outcome: "safety" });
          return { kind: "safety", provider: p.id, attempts, skipped };
        }
        const log: AttemptLog = { ...base, outcome: r.kind };
        this.lastFailure.set(p.id, { kind: r.kind, at: now() });
        if (r.status !== undefined) log.status = r.status;
        if (r.kind === "model_missing") {
          attempts.push(log);
          continue; // tenta o modelo reserva do mesmo provedor
        }
        const paused = this.breaker.onFailure(p, now(), r.kind === "rate_limit", r.retryAfterMs);
        if (paused !== null) log.pausedMs = paused;
        attempts.push(log);
        break; // próximo provedor
      }
    }
    if (!anyAvailable) return { kind: "quota" };
    return { kind: "failure", attempts, skipped };
  }
}
