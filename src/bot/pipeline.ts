// Ordem de verificação de cada mensagem (SPECS_BOT.md, "Fluxo Técnico").
// Marco 2: etapas 1 a 4 e 6. Filtros (5 e 9) vêm no marco 4; cota, buffer e IA (7, 8 e 10) no marco 3.
// Lógica sem rede: devolve a decisão e, se for o caso, a frase a enviar. O texto da mensagem nunca vai para o log.
import type { Config, Role } from "../config/types.js";
import { Cooldowns, PhraseGate, type CooldownLayer } from "./cooldowns.js";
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
  | { kind: "accepted"; action: string; personaId: string; request: string };

export class Pipeline {
  private cooldowns = new Cooldowns();
  private phraseGate = new PhraseGate();

  constructor(
    private readonly getConfig: () => Config,
    private readonly optout: OptOutStore,
    private readonly rng: () => number = Math.random,
  ) {}

  handle(m: MessageIn, now: number): Decision {
    const cfg = this.getConfig();
    const s = cfg.settings;

    // Opt-out: não exige marcar o bot e vale para qualquer papel.
    const cmd = parseOptOutCommand(m.text);
    if (cmd) {
      const r = this.optout.apply(cmd, m.userId, m.userName, now, s.messages.optoutConfirmIntervalMin * 60_000);
      const template = cmd === "ignore" ? cfg.messages.optout.ignore : cfg.messages.optout.back;
      return r.confirm
        ? { kind: "optout", command: cmd, changed: r.changed, say: fillPhrase(template, { displayName: m.displayName }) }
        : { kind: "optout", command: cmd, changed: r.changed };
    }

    // 2. Opt-out: ignorado por completo.
    if (this.optout.has(m.userId)) return { kind: "ignored", reason: "optout" };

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
    const action = cfg.actions[it.action];
    const cd = this.cooldowns.tryConsume(m.userId, it.action, m.roles.includes("broadcaster"), now, {
      userMs: s.cooldowns.userMs,
      actionMs: action?.cooldownMs ?? 0,
      globalPerMinute: s.cooldowns.globalPerMinute,
    });
    if (!cd.ok) {
      const base = { kind: "cooldown" as const, action: it.action, layers: cd.layers, remainingMs: cd.remainingMs };
      if (!this.phraseGate.tryUser(m.userId, now, cd.remainingMs, s.messages.globalMinIntervalMs)) return base;
      const template = pickRandom(cfg.messages.cooldown, this.rng);
      return template ? { ...base, say: fillPhrase(template, { displayName: m.displayName, remainingMs: cd.remainingMs }) } : base;
    }

    // 7 a 11 (cota, buffer, filtro nível 2, IA e filtro de saída): marcos 3 e 4.
    return { kind: "accepted", action: it.action, personaId: it.personaId, request: it.request };
  }
}
