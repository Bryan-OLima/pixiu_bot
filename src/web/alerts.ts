// API da página /alerts (API_BOT.md, seção 5): estado inicial, tempo real (SSE) e ações sobre a fila.
// O texto do chat aparece aqui de propósito (é moderação), só para quem tem a senha, na rede local.
import type { Request, Response, Router } from "express";
import type { ModerationEntry, ModerationLog } from "../moderation/log.js";
import type { ReviewItem, ReviewQueue } from "../moderation/queue.js";
import { apiError } from "./server.js";

const LIST_LIMIT = 50;
/** Itens da fila que não foram enviados: entram em "Bloqueios (recentes)", sem som (o aviso tocou na entrada da fila). */
const QUEUE_BLOCKS = new Set(["review_rejected", "review_expired", "queue_full"]);

export function pendingView(i: ReviewItem) {
  return {
    id: i.id,
    direction: i.kind === "request" ? "input" : "output",
    user: i.user,
    action: i.action,
    persona: i.persona,
    category: i.category,
    request: i.request,
    response: i.response,
    flagged: i.flagged,
    createdAt: new Date(i.createdAt).toISOString(),
    expiresAt: new Date(i.expiresAt).toISOString(),
  };
}

export function blockView(e: ModerationEntry) {
  return { id: e.id, ts: e.ts, type: e.type, user: e.user, category: e.category, direction: e.direction, flagged: e.flagged, request: e.request, response: e.response };
}

export function inputView(e: ModerationEntry) {
  return { id: e.id, ts: e.ts, user: e.user, flagged: e.flagged, request: e.request };
}

/** Som do nível 1: só no primeiro de cada usuário; os seguintes ficam mudos por N minutos (em memória). */
export class SoundGate {
  private last = new Map<string, number>();
  allow(user: string, now: number, muteMin: number): boolean {
    const t = this.last.get(user);
    if (t !== undefined && now - t < muteMin * 60_000) return false;
    this.last.set(user, now);
    return true;
  }
}

export interface AlertsDeps {
  queue: ReviewQueue;
  moderation: ModerationLog;
  getSettings: () => { queueMax: number; reviewTimeoutMs: number; level1SoundMuteMin: number };
  log: { info: (m: string) => void };
  now?: () => number;
  pingMs?: number;
}

export class AlertsHub {
  private clients = new Set<Response>();
  private sound = new SoundGate();
  private timer: NodeJS.Timeout;
  private readonly now: () => number;

  constructor(private readonly d: AlertsDeps) {
    this.now = d.now ?? Date.now;
    d.queue.on((event, item, decision) => {
      if (event === "added") this.broadcast("queue.new", pendingView(item));
      else if (decision && decision !== "shutdown") this.broadcast("queue.done", { id: item.id, result: decision });
    });
    d.moderation.onAppend((e) => {
      if (e.type === "auto_input_n1" || e.type === "auto_output_n1") {
        const sound = this.sound.allow(e.user, this.now(), d.getSettings().level1SoundMuteMin);
        this.broadcast("block.new", { ...blockView(e), sound });
      } else if (e.type === "ai_refused" || QUEUE_BLOCKS.has(e.type)) {
        this.broadcast("block.new", { ...blockView(e), sound: false }); // recusa da IA e itens da fila: sem som
      } else if (e.type === "input_n2") this.broadcast("input.new", inputView(e));
    });
    this.timer = setInterval(() => this.broadcast("ping", {}), d.pingMs ?? 20_000);
    this.timer.unref();
  }

  get connections(): number {
    return this.clients.size;
  }

  broadcast(event: string, data: unknown): void {
    const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const c of this.clients) c.write(msg);
  }

  close(): void {
    clearInterval(this.timer);
    for (const c of this.clients) c.end();
    this.clients.clear();
  }

  /** Monta as rotas em /api (já autenticadas). */
  mount(api: Router): void {
    const { queue, moderation } = this.d;

    api.get("/alerts", (_req, res) => {
      const s = this.d.getSettings();
      res.json({
        serverNow: new Date(this.now()).toISOString(),
        pending: queue.list().map(pendingView),
        blocksN1: moderation.recent(["auto_input_n1", "auto_output_n1", "ai_refused", "review_rejected", "review_expired", "queue_full"], LIST_LIMIT).map(blockView),
        inputN2: moderation.recent(["input_n2"], LIST_LIMIT).map(inputView),
        limits: { queueMax: s.queueMax, reviewTimeoutSec: Math.round(s.reviewTimeoutMs / 1000) },
      });
    });

    api.get("/alerts/stream", (req: Request, res: Response) => {
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive" });
      res.write(`event: hello\ndata: ${JSON.stringify({ serverNow: new Date(this.now()).toISOString() })}\n\n`);
      this.clients.add(res);
      req.on("close", () => this.clients.delete(res));
    });

    const decide = (decision: "approved" | "rejected") => (req: Request, res: Response) => {
      const id = String(req.params.id);
      const n = queue.findN(id);
      if (n === null) {
        if (moderation.findById(id)) return apiError(res, 409, "already_resolved", "Este item já foi decidido ou expirou.");
        return apiError(res, 404, "not_found", "Item não encontrado.");
      }
      const item = queue.decide(n, decision, this.now());
      if (!item) return apiError(res, 409, "already_resolved", "Este item já foi decidido ou expirou.");
      this.d.log.info(`Alertas: item ${item.n} ${decision === "approved" ? "aprovado" : "rejeitado"} pela página.`);
      res.json({ ok: true });
    };
    api.post("/alerts/:id/approve", decide("approved"));
    api.post("/alerts/:id/reject", decide("rejected"));

    api.post("/alerts/:id/mark-user", (req, res) => {
      const id = String(req.params.id);
      const item = moderation.findById(id);
      if (!item) return apiError(res, 404, "not_found", "Item não encontrado.");
      const raw = (req.body as { note?: unknown } | undefined)?.note;
      if (raw !== undefined && typeof raw !== "string") return apiError(res, 400, "bad_request", "A observação precisa ser texto.");
      const note = typeof raw === "string" && raw.trim() ? raw.trim().slice(0, 500) : undefined;
      moderation.append(
        {
          user: item.user,
          type: "manual",
          direction: item.direction,
          category: item.category,
          flagged: item.flagged,
          action: item.action,
          persona: item.persona,
          request: item.request,
          response: item.response,
          ref: id,
          ...(note ? { note } : {}),
        },
        this.now(),
      );
      this.d.log.info(`Alertas: usuário ${item.user} marcado manualmente.`);
      res.json({ ok: true });
    });

    api.get("/moderation/user/:nome", (req, res) => {
      const nome = String(req.params.nome);
      if (!/^[A-Za-z0-9_]{1,25}$/.test(nome)) return apiError(res, 400, "bad_request", "Nome de usuário inválido.");
      const items = moderation.userHistory(nome).map((e) => ({
        id: e.id,
        ts: e.ts,
        type: e.type,
        category: e.category,
        direction: e.direction,
        request: e.request,
        response: e.response,
        note: e.note ?? null,
      }));
      res.json({ user: nome.toLowerCase(), items });
    });
  }
}
