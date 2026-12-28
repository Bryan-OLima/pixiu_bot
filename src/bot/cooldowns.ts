// Cooldowns em três camadas (ARCHITECTURE_BOT.md, seções 6 e 8). Lógica pura, relógio passado por parâmetro.
// - individual: por usuário (settings.cooldowns.userMs);
// - por ação: compartilhado por todos (actions[x].cooldownMs);
// - global: no máximo N pedidos por minuto (settings.cooldowns.globalPerMinute).
// Só o pedido que passa pelas três inicia os cooldowns (reserva no início, antes da IA).
// O broadcaster é isento do individual e do por ação, mas conta no global.

export type CooldownLayer = "usuario" | "acao" | "global";

export interface CooldownLimits {
  userMs: number;
  actionMs: number;
  globalPerMinute: number;
}

export type CooldownResult = { ok: true } | { ok: false; layers: CooldownLayer[]; remainingMs: number };

const MINUTE = 60_000;

export class Cooldowns {
  private userLast = new Map<string, number>();
  private actionLast = new Map<string, number>();
  private globalHits: number[] = [];

  /** Verifica as três camadas; se todas passarem, reserva os cooldowns na hora. */
  tryConsume(userId: string, action: string, isBroadcaster: boolean, now: number, limits: CooldownLimits): CooldownResult {
    const blocked: { layer: CooldownLayer; remaining: number }[] = [];

    if (!isBroadcaster) {
      const u = this.userLast.get(userId);
      if (u !== undefined && now - u < limits.userMs) blocked.push({ layer: "usuario", remaining: u + limits.userMs - now });
      const a = this.actionLast.get(action);
      if (a !== undefined && now - a < limits.actionMs) blocked.push({ layer: "acao", remaining: a + limits.actionMs - now });
    }

    this.globalHits = this.globalHits.filter((t) => now - t < MINUTE);
    if (this.globalHits.length >= limits.globalPerMinute) {
      // Libera quando o pedido mais antigo da janela sair dela.
      const oldest = this.globalHits[this.globalHits.length - limits.globalPerMinute] ?? now;
      blocked.push({ layer: "global", remaining: oldest + MINUTE - now });
    }

    if (blocked.length > 0) {
      return { ok: false, layers: blocked.map((b) => b.layer), remainingMs: Math.max(...blocked.map((b) => b.remaining)) };
    }
    if (!isBroadcaster) {
      this.userLast.set(userId, now);
      this.actionLast.set(action, now);
    }
    this.globalHits.push(now);
    return { ok: true };
  }
}

/**
 * Limite de envio das frases fixas (MESSAGES_BOT.md, tabela do topo):
 * uma vez por usuário durante a janela e, somando todos, no máximo 1 frase a cada N ms.
 * O excedente é ignorado em silêncio.
 */
export class PhraseGate {
  private userUntil = new Map<string, number>();
  private lastGlobal: number | null = null;

  /** Devolve true (e registra o envio) se a frase pode sair agora. */
  tryUser(userId: string, now: number, windowMs: number, globalMinIntervalMs: number): boolean {
    const until = this.userUntil.get(userId);
    if (until !== undefined && now < until) return false;
    if (this.lastGlobal !== null && now - this.lastGlobal < globalMinIntervalMs) return false;
    this.userUntil.set(userId, now + windowMs);
    this.lastGlobal = now;
    return true;
  }
}
