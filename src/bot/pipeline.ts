// Ordem de verificação de cada mensagem (SPECS_BOT.md, "Fluxo Técnico"), etapas 1 a 11.
// handle() é síncrono e decide; respond() chama a IA e aplica o filtro de saída; reviewRequest() espera a fila.
// O texto da mensagem nunca vai para o log. Só o registro de moderação guarda texto.
import { buildPrompt } from "../ai/prompt.js";
import { lastCompleteSentence, type Prompt } from "../ai/providers.js";
import type { AiRouter, AttemptLog } from "../ai/router.js";
import type { Config, Persona, Role } from "../config/types.js";
import { FilterCache, type FilterHit } from "../filter/filter.js";
import type { ModerationLog } from "../moderation/log.js";
import type { ReviewDecision, ReviewItem, ReviewQueue } from "../moderation/queue.js";
import type { ChatBuffer } from "./buffer.js";
import { Cooldowns, PhraseGate, type CooldownLayer } from "./cooldowns.js";
import type { StreamInfo } from "./helix.js";
import { findPersona, interpret, stripBotMentions } from "./interpret.js";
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

export interface AcceptedDecision {
  kind: "accepted";
  action: string;
  personaId: string;
  prompt: Prompt;
  /** Pedido limpo (vai para o registro de moderação se a resposta cair no filtro). */
  request: string;
  /** Nomes a mascarar no filtro de saída (autores do buffer e marcados no pedido). */
  names: string[];
  /** Pedido com "xingamentos": segue, mas gerou alerta. */
  alert?: string;
}

export interface HeldDecision {
  kind: "held";
  action: string;
  personaId: string;
  category: string;
  request: string;
  /** Na fila: espere a decisão. Fila cheia: null (a recusa já está em `say`). */
  review: { item: ReviewItem; decision: Promise<ReviewDecision> } | null;
  say?: string;
}

/** Comando com ! (marco 8). sent: respondeu; os outros resultados ficam em silêncio. */
export type CommandResult = "sent" | "cooldown" | "noPermission" | "blocked" | "empty" | "unsupported";

export type Decision =
  | { kind: "optout"; command: "ignore" | "back"; changed: boolean; say?: string }
  | { kind: "command"; name: string; type: "texto" | "acao"; result: CommandResult; say?: string }
  | { kind: "ignored"; reason: "optout" | "noMention" | "noAction" | "disabled" | "noPermission"; action?: string; personaId?: string }
  | { kind: "blocked"; action: string; personaId: string; category: string }
  | { kind: "cooldown"; action: string; personaId: string; layers: CooldownLayer[]; remainingMs: number; say?: string }
  | { kind: "quota"; action: string; personaId: string; say?: string }
  | { kind: "idle"; action: string; personaId: string; found: number; needed: number; say?: string }
  | HeldDecision
  | AcceptedDecision;

/** Tentativas feitas à IA e provedores pulados (em pausa), para as estatísticas. */
export interface AiTrace {
  attempts: AttemptLog[];
  skipped: string[];
}

export type Outcome =
  | ({ kind: "answered"; provider: string; model: string; truncated: boolean; say: string; reviewed?: ReviewDecision } & AiTrace)
  | ({ kind: "safety"; provider: string; say?: string } & AiTrace)
  | ({ kind: "blocked_output"; category: string; say?: string } & AiTrace)
  | ({ kind: "review_refused"; decision: ReviewDecision | "queue_full"; category: string; say?: string } & AiTrace)
  | ({ kind: "failure"; say?: string } & AiTrace)
  | { kind: "quota"; say?: string };

export interface PipelineDeps {
  getConfig: () => Config;
  optout: OptOutStore;
  buffer: ChatBuffer;
  router: AiRouter;
  getStream: () => StreamInfo | null;
  moderation: ModerationLog;
  queue: ReviewQueue;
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

/** Nomes marcados (@fulano) num texto. */
function mentionedNames(text: string): string[] {
  return [...text.matchAll(/@([A-Za-z0-9_]{2,25})/g)].map((m) => m[1]!.toLowerCase());
}

export class Pipeline {
  private cooldowns = new Cooldowns();
  /** Limite das frases de cooldown, chat parado e falha (1 por usuário na janela + 1 a cada 10 s no total). */
  private phraseGate = new PhraseGate();
  private lastQuotaNotice: number | null = null;
  /** Última resposta de cada comando com ! (cooldown do comando, para o canal todo). */
  private commandLast = new Map<string, number>();
  private filters = new FilterCache();
  private readonly rng: () => number;

  constructor(private readonly d: PipelineDeps) {
    this.rng = d.rng ?? Math.random;
  }

  private persona(cfg: Config, id: string): Persona {
    return cfg.personas.personas.find((p) => p.id === id) ?? cfg.personas.personas[0]!;
  }

  /** Mensagem com termo do nível 1 não entra no buffer (sem registro: é só a memória do chat). */
  hasLevel1(text: string): boolean {
    return this.filters.get(this.d.getConfig().blocklist).check(text).level1 !== null;
  }

  /** Recusa da persona (coleção 4); sem frases próprias, a genérica, sem emoji. */
  refusal(personaId: string, displayName: string): string | undefined {
    const cfg = this.d.getConfig();
    const own = cfg.messages.refusal[personaId];
    const t = pickRandom(own ?? cfg.messages.refusal.generica ?? [], this.rng);
    if (!t) return undefined;
    const text = fillPhrase(t, { displayName });
    return own ? `${this.persona(cfg, personaId).emoji} ${text}` : text;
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

  private logHit(m: MessageIn, type: "auto_input_n1" | "input_n2" | "auto_output_n1" | "ai_refused", hit: Pick<FilterHit, "category" | "terms">, action: string, persona: string, request: string, response: string | null): void {
    this.d.moderation.append({
      user: m.userName,
      type,
      direction: type === "auto_output_n1" || type === "ai_refused" ? "output" : "input",
      category: hit.category,
      flagged: hit.terms,
      action,
      persona,
      request,
      response,
    });
  }

  /** Etapas 8 a 10: buffer suficiente e prompt. Também usado depois de aprovar um pedido segurado. */
  private prepare(m: MessageIn, actionId: string, personaId: string, request: string, now: number): AcceptedDecision | Extract<Decision, { kind: "idle" }> {
    const cfg = this.d.getConfig();
    const s = cfg.settings;
    const action = cfg.actions[actionId]!;
    const entries =
      action.historySize > 0
        ? this.d.buffer.read({ historySize: action.historySize, maxChars: action.maxChars ?? null, maxAgeMin: action.maxAgeMin ?? 15 }, now)
        : [];
    const needed = action.minMessages ?? 0;
    if (action.historySize > 0 && entries.length < needed) {
      const base = { kind: "idle" as const, action: actionId, personaId, found: entries.length, needed };
      if (!this.phraseGate.tryUser(m.userId, now, s.cooldowns.userMs, s.messages.globalMinIntervalMs)) return base;
      // Frases da persona; sem frases próprias, as da persona reserva (com o emoji dela).
      const who = cfg.messages.chatIdle[personaId] ? personaId : cfg.messages.chatIdleFallback;
      const template = pickRandom(cfg.messages.chatIdle[who] ?? [], this.rng);
      if (!template) return base;
      return { ...base, say: fitMessage(`${this.persona(cfg, who).emoji} ${fillPhrase(template, { displayName: m.displayName })}`, s.text.responseMaxChars) };
    }
    const prompt = buildPrompt({ action, persona: this.persona(cfg, personaId), baseRule: s.baseRule, buffer: entries, request, stream: this.d.getStream() });
    const names = [...new Set([...entries.map((e) => e.userName), ...mentionedNames(request), m.userName])];
    return { kind: "accepted", action: actionId, personaId, prompt, request, names };
  }

  /** Comando com ! como primeira palavra; null se não for um comando cadastrado e ligado. */
  private command(m: MessageIn, cfg: Config, now: number): Decision | null {
    const first = m.text.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
    if (!first.startsWith("!")) return null;
    const cmd = cfg.commands.commands.find((c) => c.name === first.slice(1) && c.enabled !== false);
    if (!cmd) return null;
    const base = { kind: "command" as const, name: cmd.name, type: cmd.type };
    const allowed = m.roles.includes("broadcaster") || cmd.roles.includes("todos") || m.roles.some((r) => cmd.roles.includes(r));
    if (!allowed) return { ...base, result: "noPermission" };
    const last = this.commandLast.get(cmd.name);
    if (last !== undefined && now - last < cmd.cooldownMs) return { ...base, result: "cooldown" };
    if (cmd.type === "acao") {
      // Comando com IA: o resto da mensagem é o pedido; segue o fluxo de uma marcação (filtros, cooldowns, cota, persona).
      const action = cfg.actions[cmd.action ?? ""];
      if (!action) return { ...base, result: "unsupported" };
      const rest = m.text.trim().split(/\s+/).slice(1).join(" ");
      if (!rest && action.historySize === 0) return { ...base, result: "empty" };
      const p = findPersona(rest, cfg.personas);
      const request = Array.from(p.cleaned).slice(0, cfg.settings.text.requestMaxChars).join("");
      const d = this.proceed(m, cfg, { action: cmd.action!, personaId: cmd.persona || p.personaId, request }, rest, false, now);
      if (d.kind === "accepted" || d.kind === "held") this.commandLast.set(cmd.name, now);
      return d;
    }
    // Filtro de saída: um texto fixo com termo bloqueado não vai para o chat.
    const text = fillPhrase(cmd.text ?? "", { displayName: m.displayName });
    const check = this.filters.get(cfg.blocklist).check(text);
    if (check.level1 || check.level2) return { ...base, result: "blocked" };
    this.commandLast.set(cmd.name, now);
    return { ...base, result: "sent", say: fitMessage(text, cfg.settings.text.responseMaxChars) };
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

    // 2b. Comandos com ! (não exigem marcar o bot).
    const command = this.command(m, cfg, now);
    if (command) return command;

    // 3. Ação e persona.
    const it = interpret(m.text, {
      botUsername: s.twitch.botUsername,
      actions: cfg.actions,
      personas: cfg.personas,
      windowWords: s.keywordWindowWords,
      requestMaxChars: s.text.requestMaxChars,
    });
    if (it.kind !== "request") return { kind: "ignored", reason: it.kind };
    return this.proceed(m, cfg, it, stripBotMentions(m.text, s.twitch.botUsername) ?? m.text, true, now);
  }

  /**
   * Passos 4 a 9 de um pedido já interpretado (marcação ou comando com IA).
   * checkPermission false: o comando com ! já conferiu os papéis dele.
   */
  private proceed(m: MessageIn, cfg: Config, it: { action: string; personaId: string; request: string }, fullRequest: string, checkPermission: boolean, now: number): Decision {
    const s = cfg.settings;
    // Ação desligada na página Configurações: ignora em silêncio, para todos (sem estatística).
    if (cfg.actions[it.action]?.enabled === false) return { kind: "ignored", reason: "disabled", action: it.action };

    // 4. Permissão: sem permissão, ignora em silêncio.
    if (checkPermission && !canUse(m.roles, it.action, cfg.permissions)) return { kind: "ignored", reason: "noPermission", action: it.action, personaId: it.personaId };

    // 5. Filtro de entrada, nível 1: barra, registra e alerta, sem API e sem responder no chat.
    const inCheck = this.filters.get(cfg.blocklist).check(fullRequest, mentionedNames(fullRequest));
    if (inCheck.level1) {
      this.logHit(m, "auto_input_n1", inCheck.level1, it.action, it.personaId, fullRequest, null);
      return { kind: "blocked", action: it.action, personaId: it.personaId, category: inCheck.level1.category };
    }

    // 6. Cooldowns.
    const action = cfg.actions[it.action]!;
    const cd = this.cooldowns.tryConsume(m.userId, it.action, m.roles.includes("broadcaster"), now, {
      userMs: s.cooldowns.userMs,
      actionMs: action.cooldownMs,
      globalPerMinute: s.cooldowns.globalPerMinute,
    });
    if (!cd.ok) {
      const base = { kind: "cooldown" as const, action: it.action, personaId: it.personaId, layers: cd.layers, remainingMs: cd.remainingMs };
      if (!this.phraseGate.tryUser(m.userId, now, cd.remainingMs, s.messages.globalMinIntervalMs)) return base;
      const template = pickRandom(cfg.messages.cooldown, this.rng);
      return template ? { ...base, say: fillPhrase(template, { displayName: m.displayName, remainingMs: cd.remainingMs }) } : base;
    }

    // 7. Orçamento diário: todos sem cota → aviso global e silêncio.
    if (this.d.router.allExhausted(now)) {
      const say = this.quotaNotice(cfg, now);
      return say ? { kind: "quota", action: it.action, personaId: it.personaId, say } : { kind: "quota", action: it.action, personaId: it.personaId };
    }

    // 8. Buffer suficiente: dentro de prepare(), antes do filtro de nível 2 (o cooldown já foi consumido).
    // 9. Filtro de entrada, nível 2: "ofensas" segura o pedido na fila; "xingamentos" só alerta.
    const l2 = inCheck.level2;
    if (l2?.entrada === "segurar") {
      const idle = this.prepare(m, it.action, it.personaId, it.request, now);
      if (idle.kind === "idle") return idle;
      const review = this.d.queue.add(
        { kind: "request", user: m.userName, action: it.action, persona: it.personaId, category: l2.category, flagged: l2.terms, request: fullRequest, response: null },
        now,
      );
      const held: HeldDecision = { kind: "held", action: it.action, personaId: it.personaId, category: l2.category, request: it.request, review };
      const t = review ? pickRandom(cfg.messages.underReview, this.rng) : undefined;
      const say = review ? (t ? fillPhrase(t, { displayName: m.displayName }) : undefined) : this.refusal(it.personaId, m.displayName);
      return say ? { ...held, say } : held;
    }
    const prepared = this.prepare(m, it.action, it.personaId, it.request, now);
    if (prepared.kind === "idle") return prepared;
    if (l2) {
      this.logHit(m, "input_n2", l2, it.action, it.personaId, fullRequest, null);
      return { ...prepared, alert: l2.category };
    }
    return prepared;
  }

  /** Pedido segurado: espera a decisão. Aprovado → segue para a IA (com o filtro de saída). */
  async reviewRequest(m: MessageIn, d: HeldDecision, now: () => number): Promise<{ decision: ReviewDecision; next?: Decision; say?: string }> {
    if (!d.review) return { decision: "rejected" };
    const decision = await d.review.decision;
    if (decision === "approved") {
      const next = this.prepare(m, d.action, d.personaId, d.request, now());
      return { decision, next };
    }
    if (decision === "shutdown") return { decision };
    const say = this.refusal(d.personaId, m.displayName);
    return say ? { decision, say } : { decision };
  }

  /** 10 e 11. Chama a IA, aplica o filtro de saída e monta a mensagem final (emoji, @usuário, teto de 500). */
  async respond(m: MessageIn, d: AcceptedDecision, now: () => number): Promise<Outcome> {
    const r = await this.d.router.generate(d.prompt, now);
    const cfg = this.d.getConfig();
    const s = cfg.settings;
    if (r.kind === "quota") {
      const say = this.quotaNotice(cfg, now());
      return say ? { kind: "quota", say } : { kind: "quota" };
    }
    if (r.kind === "safety") {
      // O próprio provedor recusou: resposta barrada (coleção 3), registrada como recusa da IA (sem som na página).
      this.logHit(m, "ai_refused", { category: r.provider, terms: [] }, d.action, d.personaId, d.request, null);
      const t = pickRandom(cfg.messages.blockedResponse, this.rng);
      const out: Outcome = { kind: "safety", provider: r.provider, attempts: r.attempts, skipped: r.skipped };
      return t ? { ...out, say: fillPhrase(t, { displayName: m.displayName }) } : out;
    }
    if (r.kind === "failure") {
      const out: Outcome = { kind: "failure", attempts: r.attempts, skipped: r.skipped };
      if (!this.phraseGate.tryUser(`falha:${m.userId}`, now(), s.cooldowns.userMs, s.messages.globalMinIntervalMs)) return out;
      const t = pickRandom(cfg.messages.providerFailure, this.rng);
      return t ? { ...out, say: fillPhrase(t, { displayName: m.displayName }) } : out;
    }

    const trace: AiTrace = { attempts: r.attempts, skipped: r.skipped };
    // 11. Filtro de saída: roda só sobre o texto da IA (o @usuário entra depois), com os nomes mascarados.
    const text = r.text.replace(/\s+/g, " ").trim();
    const out = this.filters.get(cfg.blocklist).check(text, d.names);
    if (out.level1) {
      this.logHit(m, "auto_output_n1", out.level1, d.action, d.personaId, d.request, text);
      const t = pickRandom(cfg.messages.blockedResponse, this.rng);
      const o: Outcome = { kind: "blocked_output", category: out.level1.category, ...trace };
      return t ? { ...o, say: fillPhrase(t, { displayName: m.displayName }) } : o;
    }

    const action = cfg.actions[d.action];
    const mention = action?.replyStyle === "mention" ? `@${m.displayName} ` : "";
    const final = fitMessage(`${this.persona(cfg, d.personaId).emoji} ${mention}${text}`, s.text.responseMaxChars);
    const answered = { kind: "answered" as const, provider: r.provider, model: r.model, truncated: r.truncated, ...trace, say: final };

    if (out.level2) {
      const l2 = out.level2;
      const review = this.d.queue.add(
        { kind: "response", user: m.userName, action: d.action, persona: d.personaId, category: l2.category, flagged: l2.terms, request: d.request, response: text },
        now(),
      );
      if (!review) {
        const say = this.refusal(d.personaId, m.displayName);
        const o: Outcome = { kind: "review_refused", decision: "queue_full", category: l2.category, ...trace };
        return say ? { ...o, say } : o;
      }
      const decision = await review.decision;
      if (decision === "approved") return { ...answered, reviewed: decision };
      const o: Outcome = { kind: "review_refused", decision, category: l2.category, ...trace };
      if (decision === "shutdown") return o;
      const say = this.refusal(d.personaId, m.displayName);
      return say ? { ...o, say } : o;
    }
    return answered;
  }
}
