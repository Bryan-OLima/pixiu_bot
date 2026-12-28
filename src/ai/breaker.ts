// Pausa automática por provedor, "circuit breaker" (ARCHITECTURE_BOT.md, seção 3). Só em memória.
// Normal → tentado. Em pausa → pulado. Fim da pausa → o próximo pedido testa (deu certo: normal; falhou: nova pausa).
import type { ProviderLimits } from "../config/types.js";

export class Breaker {
  private failures = new Map<string, number>();
  private pausedUntil = new Map<string, number>();

  isPaused(id: string, now: number): boolean {
    const until = this.pausedUntil.get(id);
    return until !== undefined && now < until;
  }

  /** Fim da pausa, se houver (para log). */
  pausedUntilAt(id: string): number | undefined {
    return this.pausedUntil.get(id);
  }

  onSuccess(id: string): void {
    this.failures.delete(id);
    this.pausedUntil.delete(id);
  }

  /** Registra a falha. Devolve a duração da pausa iniciada (ms) ou null. */
  onFailure(p: ProviderLimits, now: number, rateLimited: boolean, retryAfterMs?: number): number | null {
    const wasTesting = this.pausedUntil.has(p.id); // pausa já acabou e este era o pedido de teste
    if (rateLimited) return this.pause(p.id, now, retryAfterMs ?? p.pause.on429Ms);
    const n = (this.failures.get(p.id) ?? 0) + 1;
    this.failures.set(p.id, n);
    if (wasTesting || n >= p.pause.failuresInRow) return this.pause(p.id, now, p.pause.failurePauseMs);
    return null;
  }

  private pause(id: string, now: number, ms: number): number {
    this.pausedUntil.set(id, now + ms);
    this.failures.delete(id);
    return ms;
  }
}
