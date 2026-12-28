// Ordem de verificação de cada mensagem (SPECS_BOT.md, "Fluxo Técnico").
// Marco 3: etapas 1 a 4, 6, 7, 8 e 10. Filtros (5, 9 e 11) vêm no marco 4.
// handle() é síncrono e decide; respond() chama a IA. O texto da mensagem nunca vai para o log.
import { buildPrompt } from "../ai/prompt.js";
import { lastCompleteSentence, type Prompt } from "../ai/providers.js";
import type { AiRouter, AttemptLog } from "../ai/router.js";
import type { Config, Persona, Role } from "../config/types.js";
import type { ChatBuffer } from "./buffer.js";
import { Cooldowns, PhraseGate, type CooldownLayer } from "./cooldowns.js";
import type { StreamInfo } from "./helix.js";
import { interpret } from "./interpret.js";
import { parseOptOutCommand, type OptOutStore } from "./optout.js";
import { canUse } from "./permissions.js";
import { fillPhrase, pickRandom } from "./phrases.js";

export interface MessageIn {
  userId: string;
  userName: string;
  displayName: string;
  roles: Role[];
  text: string;
}

export type Decision =
  | { kind: "optout"; command: "ignore" | "back"; changed: boolean; say?: string }
  | { kind: "ignored"; reason: "optout" | "noMention" | "noAction" | "noPermission"; action?: string }
  | { kind: "cooldown"; action: string; layers: CooldownLayer[]; remainingMs: number; say?: string }
  | { kind: "quota"; action: string; say?: string }
  | { kind: "idle"; action: string; personaId: string; found: number; needed: number; say?: string }
  | { kind: "accepted"; action: string; personaId: string; prompt: Prompt };

export type Outcome =
  | { kind: "answered"; provider: string; model: string; truncated: boolean; attempts: AttemptLog[]; say: string }
  | { kind: "safety"; provider: string; attempts: AttemptLog[]; say?: string }
  | { kind: "failure"; attempts: AttemptLog[]; say?: string }
  | { kind: "quota"; say?: string };

export interface PipelineDeps {
  getConfig: () => Config;
  optout: OptOutStore;
  buffer: ChatBuffer;
  router: AiRouter;
  getStream: () => StreamInfo | null;
  rng?: () => number;
}

/** Corta no teto da Twitch: tenta terminar numa frase completa; senão, corte seco com reticências. */
export function fitMessage(text: string, max: number): string {
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  const head = chars.slice(0, max - 1).join("");
  const sentence = lastCompleteSentence(head);
  return sentence.length >= max / 2 ? sentence : `${head.trimEnd()}…`;
}

export class Pipeline {
  private cooldowns = new Cooldowns();
  /** Limite das frases de cooldown, chat parado e falha (1 por usuário na janela + 1 a cada 10 s no total). */
  private phraseGate = new PhraseGate();
  private lastQuotaNotice: number | null = null;
  private readonly rng: () => number;

  constructor(private readonly d: PipelineDeps) {
    this.rng = d.rng ?? Math.random;
  }

  private persona(cfg: Config, id: string): Persona {
    return cfg.personas.personas.find((p) => p.id === id) ?? cfg.personas.personas[0]!;
  }

  /** Aviso global de cota esgotada: uma vez e, no máximo, a cada N minutos. */
  private quotaNotice(cfg: Config, now: number): string | undefined {
    const interval = cfg.settings.messages.quotaNoticeIntervalMin * 60_000;
    if (this.lastQuotaNotice !== null && now - this.lastQuotaNotice < interval) return undefined;
    const t = pickRandom(cfg.messages.quotaExhausted, this.rng);
    if (!t) return undefined;
    this.lastQuotaNotice = now;
    return fillPhrase(t, {});
  }

  handle(m: MessageIn, now: number): Decision {
    const cfg = this.d.getConfig();
    const s = cfg.settings;

    // Opt-out: não exige marcar o bot e vale para qualquer papel.
    const cmd = parseOptOutCommand(m.text);
    if (cmd) {
      const r = this.d.optout.apply(cmd, m.userId, m.userName, now, s.messages.optoutConfirmIntervalMin * 60_000);
      if (cmd === "ignore") this.d.buffer.removeUser(m.userId);
      const template = cmd === "ignore" ? cfg.messages.optout.ignore : cfg.messages.optout.back;
      return r.confirm
        ? { kind: "optout", command: cmd, changed: r.changed, say: fillPhrase(template, { displayName: m.displayName }) }
        : { kind: "optout", command: cmd, changed: r.changed };
    }

    // 2. Opt-out: ignorado por completo.
    if (this.d.optout.has(m.userId)) return { kind: "ignored", reason: "optout" };

    // 3. Ação e persona.
    const it = interpret(m.text, {
      botUsername: s.twitch.botUsername,
      actions: cfg.actions,
      personas: cfg.personas,
      windowWords: s.keywordWindowWords,
      requestMaxChars: s.text.requestMaxChars,
    });
    if (it.kind !== "request") return { kind: "ignored", reason: it.kind };

    // 4. Permissão: sem permissão, ignora em silêncio.
    if (!canUse(m.roles, it.action, cfg.permissions)) return { kind: "ignored", reason: "noPermission", action: it.action };

    // 5. Filtro de entrada nível 1: marco 4.

    // 6. Cooldowns.
    const action = cfg.actions[it.action]!;
    const cd = this.cooldowns.tryConsume(m.userId, it.action, m.roles.includes("broadcaster"), now, {
      userMs: s.cooldowns.userMs,
      actionMs: action.cooldownMs,
      globalPerMinute: s.cooldowns.globalPerMinute,
    });
    if (!cd.ok) {
      const base = { kind: "cooldown" as const, action: it.action, layers: cd.layers, remainingMs: cd.remainingMs };
      if (!this.phraseGate.tryUser(m.userId, now, cd.remainingMs, s.messages.globalMinIntervalMs)) return base;
      const template = pickRandom(cfg.messages.cooldown, this.rng);
      return template ? { ...base, say: fillPhrase(template, { displayName: m.displayName, remainingMs: cd.remainingMs }) } : base;
    }

    // 7. Orçamento diário: todos sem cota → aviso global e silêncio.
    if (this.d.router.allExhausted(now)) {
      const say = this.quotaNotice(cfg, now);
      return say ? { kind: "quota", action: it.action, say } : { kind: "quota", action: it.action };
    }

    // 8. Buffer suficiente (só ações que leem o chat). O cooldown já foi consumido.
    const entries =
      action.historySize > 0
        ? this.d.buffer.read({ historySize: action.historySize, maxChars: action.maxChars ?? null, maxAgeMin: action.maxAgeMin ?? 15 }, now)
        : [];
    const needed = action.minMessages ?? 0;
    if (action.historySize > 0 && entries.length < needed) {
      const base = { kind: "idle" as const, action: it.action, personaId: it.personaId, found: entries.length, needed };
      if (!this.phraseGate.tryUser(m.userId, now, s.cooldowns.userMs, s.messages.globalMinIntervalMs)) return base;
      // Frases da persona; sem frases próprias, as da persona reserva (com o emoji dela).
      const who = cfg.messages.chatIdle[it.personaId] ? it.personaId : cfg.messages.chatIdleFallback;
      const template = pickRandom(cfg.messages.chatIdle[who] ?? [], this.rng);
      if (!template) return base;
      const p = this.persona(cfg, who);
      return { ...base, say: fitMessage(`${p.emoji} ${fillPhrase(template, { displayName: m.displayName })}`, s.text.responseMaxChars) };
    }

    // 9. Filtro de entrada nível 2: marco 4.
    const prompt = buildPrompt({
      action,
      persona: this.persona(cfg, it.personaId),
      baseRule: s.baseRule,
      buffer: entries,
      request: it.request,
      stream: this.d.getStream(),
    });
    return { kind: "accepted", action: it.action, personaId: it.personaId, prompt };
  }

  /** 10. Chama a IA e monta a mensagem final (emoji da persona, @usuário quando a ação pede, teto de 500). */
  async respond(m: MessageIn, d: Extract<Decision, { kind: "accepted" }>, now: () => number): Promise<Outcome> {
    const r = await this.d.router.generate(d.prompt, now);
    const cfg = this.d.getConfig();
    const s = cfg.settings;
    if (r.kind === "quota") {
      const say = this.quotaNotice(cfg, now());
      return say ? { kind: "quota", say } : { kind: "quota" };
    }
    if (r.kind === "safety") {
      // 11 (parcial): recusa do provedor vira resposta barrada (coleção 3). Filtro próprio no marco 4.
      const t = pickRandom(cfg.messages.blockedResponse, this.rng);
      const out: Outcome = { kind: "safety", provider: r.provider, attempts: r.attempts };
      return t ? { ...out, say: fillPhrase(t, { displayName: m.displayName }) } : out;
    }
    if (r.kind === "failure") {
      const out: Outcome = { kind: "failure", attempts: r.attempts };
      if (!this.phraseGate.tryUser(`falha:${m.userId}`, now(), s.cooldowns.userMs, s.messages.globalMinIntervalMs)) return out;
      const t = pickRandom(cfg.messages.providerFailure, this.rng);
      return t ? { ...out, say: fillPhrase(t, { displayName: m.displayName }) } : out;
    }
    const action = cfg.actions[d.action];
    const persona = this.persona(cfg, d.personaId);
    const mention = action?.replyStyle === "mention" ? `@${m.displayName} ` : "";
    const say = fitMessage(`${persona.emoji} ${mention}${r.text.replace(/\s+/g, " ").trim()}`, s.text.responseMaxChars);
    return { kind: "answered", provider: r.provider, model: r.model, truncated: r.truncated, attempts: r.attempts, say };
  }
}
