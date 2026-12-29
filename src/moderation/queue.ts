// Fila de aprovação (MODERATION_BOT.md, seção 2). Em memória; cada passo vai para o registro de moderação.
// Dois tipos de item: pedido com "ofensas" (antes da IA) e resposta da IA com termo do nível 2.
import type { ModerationLog } from "./log.js";

export type ReviewDecision = "approved" | "rejected" | "expired" | "shutdown";

export interface ReviewInput {
  kind: "request" | "response";
  user: string;
  action: string;
  persona: string;
  category: string;
  flagged: string[];
  request: string;
  response: string | null;
}

export interface ReviewItem extends ReviewInput {
  id: string;
  /** Número curto para os comandos do terminal (aprovar 1). */
  n: number;
  createdAt: number;
  expiresAt: number;
}

interface Pending {
  item: ReviewItem;
  timer: NodeJS.Timeout;
  resolve: (d: ReviewDecision) => void;
}

export type QueueListener = (event: "added" | "decided", item: ReviewItem, decision?: ReviewDecision) => void;

export class ReviewQueue {
  private pending = new Map<number, Pending>();
  private nextN = 1;
  private listeners: QueueListener[] = [];

  constructor(
    private readonly log: ModerationLog,
    private readonly getLimits: () => { maxItems: number; decisionTimeoutMs: number },
    onChange?: QueueListener,
  ) {
    if (onChange) this.listeners.push(onChange);
  }

  /** Mais um ouvinte (ex.: a página /alerts, em tempo real). */
  on(listener: QueueListener): void {
    this.listeners.push(listener);
  }

  private emit(event: "added" | "decided", item: ReviewItem, decision?: ReviewDecision): void {
    for (const l of this.listeners) l(event, item, decision);
  }

  /** Número do item pendente com esse id, ou null. */
  findN(id: string): number | null {
    for (const [n, p] of this.pending) if (p.item.id === id) return n;
    return null;
  }

  private entry(i: ReviewInput) {
    return {
      user: i.user,
      direction: i.kind === "request" ? ("input" as const) : ("output" as const),
      category: i.category,
      flagged: i.flagged,
      action: i.action,
      persona: i.persona,
      request: i.request,
      response: i.response,
    };
  }

  list(): ReviewItem[] {
    return [...this.pending.values()].map((p) => p.item).sort((a, b) => a.n - b.n);
  }

  get size(): number {
    return this.pending.size;
  }

  /**
   * Põe o item na fila e devolve a decisão (aprovado, rejeitado, expirado ou encerramento).
   * Fila cheia: grava "queue_full" e devolve null na hora (quem chama envia a recusa).
   */
  add(input: ReviewInput, now = Date.now()): { item: ReviewItem; decision: Promise<ReviewDecision> } | null {
    const { maxItems, decisionTimeoutMs } = this.getLimits();
    if (this.pending.size >= maxItems) {
      this.log.append({ ...this.entry(input), type: "queue_full" }, now);
      return null;
    }
    const id = this.log.append({ ...this.entry(input), type: "review_pending" }, now);
    const item: ReviewItem = { ...input, id, n: this.nextN++, createdAt: now, expiresAt: now + decisionTimeoutMs };
    const decision = new Promise<ReviewDecision>((resolve) => {
      const timer = setTimeout(() => this.decide(item.n, "expired"), decisionTimeoutMs);
      timer.unref();
      this.pending.set(item.n, { item, timer, resolve });
    });
    this.emit("added", item);
    return { item, decision };
  }

  /** Aprovar ou rejeitar pelo número. Devolve o item, ou null se não existir (já decidido ou expirado). */
  decide(n: number, decision: ReviewDecision, now = Date.now()): ReviewItem | null {
    const p = this.pending.get(n);
    if (!p) return null;
    clearTimeout(p.timer);
    this.pending.delete(n);
    const type = decision === "approved" ? "review_approved" : decision === "rejected" ? "review_rejected" : "review_expired";
    this.log.append({ ...this.entry(p.item), id: p.item.id, type }, now);
    p.resolve(decision);
    this.emit("decided", p.item, decision);
    return p.item;
  }

  /** Encerramento: pendentes viram "review_expired", sem mensagem no chat. */
  shutdown(): number {
    const ns = [...this.pending.keys()];
    for (const n of ns) this.decide(n, "shutdown");
    return ns.length;
  }
}
