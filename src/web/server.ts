// Servidor web (API_BOT.md; ARCHITECTURE_BOT.md, seção 13). Express na rede local, mesma porta para páginas e API.
// Nunca devolve chaves, tokens, hash da senha nem configuração sensível.
import fs from "node:fs";
import type { Server } from "node:http";
import os from "node:os";
import path from "node:path";
import express, { type NextFunction, type Request, type Response } from "express";
import type { LoginLimiter, SessionStore } from "./auth.js";
import { verifyPassword } from "./auth.js";

export const COOKIE = "pixiu_session";

export interface StatusInfo {
  bot: string;
  channel: string;
  uptimeSec: number;
  url: string | null;
  /** Chips do cabeçalho: estado, texto no lugar do "OK" e motivo para o hover. */
  chips: Record<string, { state: "ok" | "warn" | "down"; label: string; detail: string | null }>;
  alertsPending: number;
  currentSession: string;
  /** Botão "Enviar relatório": configurado, motivo quando não está e último envio. */
  report?: { configured: boolean; reason: string | null; lastSentAt: string | null; busy: boolean };
}

export interface ServerDeps {
  webDir: string;
  sessions: SessionStore;
  limiter: LoginLimiter;
  getPasswordHash: () => string;
  getStatus: () => StatusInfo;
  /** Chamado depois de responder ao "Encerrar bot". */
  onShutdown: () => void;
  log: { info: (m: string) => void; aviso: (m: string) => void; erro: (m: string) => void };
  /** Rotas extras (alertas), montadas depois da autenticação. */
  extend?: (api: express.Router) => void;
  now?: () => number;
}

/** IPv4 privados da máquina (10.x, 172.16–31.x, 192.168.x). */
export function privateIPv4s(): string[] {
  const out: string[] = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family !== "IPv4" || a.internal) continue;
      const [x, y] = a.address.split(".").map(Number) as [number, number];
      if (x === 10 || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168)) out.push(a.address);
    }
  }
  return out;
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function apiError(res: Response, status: number, error: string, message: string, extra: Record<string, unknown> = {}): void {
  res.status(status).json({ error, message, ...extra });
}

type SessionState = "ok" | "no_session" | "session_expired";

export function createApp(d: ServerDeps): express.Express {
  const now = d.now ?? Date.now;
  const app = express();
  app.disable("x-powered-by");
  // Corpo pequeno em toda a API; as rotas de configuração aceitam mais (system prompts longos).
  const smallJson = express.json({ limit: "16kb" });
  const configJson = express.json({ limit: "256kb" });
  app.use((req, res, next) => (req.path.startsWith("/api/config/") ? configJson : smallJson)(req, res, next));

  const sessionOf = (req: Request): { state: SessionState; id?: string } => {
    const id = parseCookies(req.headers.cookie)[COOKIE];
    if (!id) return { state: "no_session" };
    return d.sessions.touch(id, now()) ? { state: "ok", id } : { state: "session_expired" };
  };
  const setCookie = (res: Response, id: string): void => {
    res.setHeader("Set-Cookie", `${COOKIE}=${id}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${Math.floor(d.sessions.maxAgeMs / 1000)}`);
  };

  // ---- API ----
  const api = express.Router();
  api.use((_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  // CSRF: escrita (POST, PUT, DELETE) só da mesma origem (o navegador sempre manda Origin nesses métodos).
  api.use((req, res, next) => {
    if (req.method === "GET" || req.method === "HEAD") return next();
    const origin = req.headers.origin;
    if (!origin || origin !== `http://${req.headers.host}`) return apiError(res, 403, "bad_origin", "Origem da requisição não confere.");
    next();
  });

  api.post("/login", (req, res) => {
    const ip = req.socket.remoteAddress ?? "?";
    const lock = d.limiter.check(ip, now());
    if (!lock.ok) return apiError(res, 429, "locked", "Muitas tentativas. Tente mais tarde.", { retryAfterSec: lock.retryAfterSec });
    const password = (req.body as { password?: unknown } | undefined)?.password;
    if (typeof password !== "string" || password.length === 0) return apiError(res, 400, "bad_request", "Informe a senha.");
    if (!verifyPassword(password, d.getPasswordHash())) {
      const attemptsLeft = d.limiter.fail(ip, now());
      d.log.aviso(`Login: senha errada de ${ip} (restam ${attemptsLeft} tentativa(s)).`);
      if (attemptsLeft === 0) {
        const l = d.limiter.check(ip, now());
        return apiError(res, 429, "locked", "Muitas tentativas. Tente mais tarde.", { retryAfterSec: l.ok ? 0 : l.retryAfterSec });
      }
      return apiError(res, 401, "invalid_password", "Senha incorreta.", { attemptsLeft });
    }
    d.limiter.reset(ip);
    setCookie(res, d.sessions.create(now()));
    d.log.info(`Login: novo acesso de ${ip}.`);
    res.json({ ok: true });
  });

  // Daqui para baixo, toda rota exige sessão.
  api.use((req, res, next) => {
    const s = sessionOf(req);
    if (s.state !== "ok") return apiError(res, 401, s.state, s.state === "no_session" ? "Sem sessão." : "Sua sessão expirou.");
    res.locals.sessionId = s.id;
    next();
  });

  api.get("/session", (_req, res) => {
    res.json({ ok: true });
  });

  api.get("/status", (_req, res) => {
    res.json({ ...d.getStatus(), serverNow: new Date(now()).toISOString() });
  });

  // Tempo real do cabeçalho: avisa na hora quando um chip ou o número de alertas muda.
  // Confere a cada segundo, só enquanto houver página aberta. O /api/status de 5 s fica como reserva.
  const streams = new Set<Response>();
  let lastKey = "";
  let watcher: NodeJS.Timeout | null = null;
  const statusEvent = (): string => `event: status\ndata: ${JSON.stringify({ ...d.getStatus(), serverNow: new Date(now()).toISOString() })}\n\n`;
  const tick = (): void => {
    const s = d.getStatus();
    const key = JSON.stringify([s.chips, s.alertsPending]);
    if (key === lastKey) return;
    lastKey = key;
    const msg = statusEvent();
    for (const c of streams) c.write(msg);
  };
  let pings = 0;
  api.get("/status/stream", (req, res) => {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive" });
    res.write(statusEvent());
    streams.add(res);
    if (!watcher) {
      lastKey = JSON.stringify([d.getStatus().chips, d.getStatus().alertsPending]);
      watcher = setInterval(() => {
        tick();
        if (++pings % 20 === 0) for (const c of streams) c.write("event: ping\ndata: {}\n\n");
      }, 1000);
      watcher.unref();
    }
    req.on("close", () => {
      streams.delete(res);
      if (streams.size === 0 && watcher) {
        clearInterval(watcher);
        watcher = null;
      }
    });
  });

  api.post("/shutdown", (_req, res) => {
    d.sessions.delete(res.locals.sessionId as string, now());
    res.json({ ok: true });
    res.on("finish", () => setTimeout(d.onShutdown, 100));
  });

  d.extend?.(api);

  api.use((_req, res) => apiError(res, 404, "not_found", "Rota inexistente."));
  app.use("/api", api);

  // ---- Páginas ----
  const page = (file: string) => (req: Request, res: Response) => {
    if (sessionOf(req).state !== "ok") return res.redirect(302, "/login");
    res.setHeader("Cache-Control", "no-store");
    res.sendFile(path.join(d.webDir, file));
  };
  app.get("/", page("index.html"));
  app.get("/alerts", page("alerts.html"));
  app.get("/settings", page("settings.html"));
  app.get("/login", (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.sendFile(path.join(d.webDir, "login.html"));
  });
  app.use("/assets", express.static(path.join(d.webDir, "assets"), { index: false, fallthrough: false }));

  // Erros nunca derrubam o bot.
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return;
    const status = (err as { status?: number }).status;
    if (status === 400 && req.path.startsWith("/api")) return apiError(res, 400, "bad_request", "Corpo mal formado.");
    if (status === 404) return res.status(404).send("Não encontrado.");
    d.log.erro(`Servidor: erro inesperado em ${req.method} ${req.path} (${err instanceof Error ? err.message : String(err)}).`);
    if (req.path.startsWith("/api")) return apiError(res, 500, "internal_error", "Erro inesperado.");
    res.status(500).send("Erro inesperado.");
  });
  return app;
}

export function startServer(app: express.Express, port: number): Promise<Server> {
  return new Promise((resolve, reject) => {
    const server = app.listen(port, "0.0.0.0", () => resolve(server));
    server.on("error", reject);
  });
}

export function webDirExists(dir: string): boolean {
  return fs.existsSync(path.join(dir, "login.html"));
}
