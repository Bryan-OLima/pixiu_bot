// Login da dashboard (ARCHITECTURE_BOT.md, seção 13): senha única com scrypt, sessões em arquivo e limite de tentativas.
// Nunca registrar senha, hash ou identificador de sessão em log.
import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { paths } from "../paths.js";

const N = 16384;
const R = 8;
const P = 1;
const KEYLEN = 64;

/** Formato: scrypt:N:r:p:sal(base64):hash(base64). Sem "$", para não confundir o leitor do .env. */
export function hashPassword(password: string, salt = randomBytes(16)): string {
  const key = scryptSync(password, salt, KEYLEN, { N, r: R, p: P });
  return `scrypt:${N}:${R}:${P}:${salt.toString("base64")}:${key.toString("base64")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(":");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, n, r, p, saltB64, keyB64] = parts as [string, string, string, string, string, string];
  try {
    const expected = Buffer.from(keyB64, "base64");
    const key = scryptSync(password, Buffer.from(saltB64, "base64"), expected.length, { N: Number(n), r: Number(r), p: Number(p) });
    return key.length === expected.length && timingSafeEqual(key, expected);
  } catch {
    return false;
  }
}

export function isValidHashFormat(stored: string): boolean {
  const parts = stored.split(":");
  return parts.length === 6 && parts[0] === "scrypt" && parts.slice(1, 4).every((x) => /^\d+$/.test(x));
}

export const SESSIONS_FILE = path.join(paths.auth, "sessions.json");
const SESSION_DAYS = 30;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

/** Sessões: o arquivo guarda só o hash do identificador e a validade. Sobrevive a reinícios. */
export class SessionStore {
  private sessions = new Map<string, number>(); // hash → expira em (ms)

  constructor(
    private readonly file = SESSIONS_FILE,
    private readonly ttlMs = SESSION_DAYS * 24 * 60 * 60_000,
  ) {
    try {
      const data = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, number>;
      for (const [h, exp] of Object.entries(data)) this.sessions.set(h, exp);
    } catch {
      // sem arquivo: nenhuma sessão
    }
  }

  get maxAgeMs(): number {
    return this.ttlMs;
  }

  /** Cria uma sessão e devolve o identificador (vai só no cookie). */
  create(now = Date.now()): string {
    const id = randomBytes(32).toString("base64url");
    this.sessions.set(sha(id), now + this.ttlMs);
    this.save(now);
    return id;
  }

  /** Válida → renova (30 dias a partir de agora) e devolve true. */
  touch(id: string, now = Date.now()): boolean {
    const h = sha(id);
    const exp = this.sessions.get(h);
    if (exp === undefined || exp <= now) {
      if (exp !== undefined) {
        this.sessions.delete(h);
        this.save(now);
      }
      return false;
    }
    this.sessions.set(h, now + this.ttlMs);
    this.save(now);
    return true;
  }

  delete(id: string, now = Date.now()): void {
    if (this.sessions.delete(sha(id))) this.save(now);
  }

  private save(now: number): void {
    for (const [h, exp] of this.sessions) if (exp <= now) this.sessions.delete(h);
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(this.sessions)), { encoding: "utf8", mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }
}

export type LoginCheck = { ok: true } | { ok: false; locked: true; retryAfterSec: number };

/** No máximo N erros por IP numa janela; depois, bloqueio até a janela acabar (mesmo com a senha certa). */
export class LoginLimiter {
  private failures = new Map<string, number[]>();

  constructor(
    private readonly max = 5,
    private readonly windowMs = 15 * 60_000,
  ) {}

  private recent(ip: string, now: number): number[] {
    const list = (this.failures.get(ip) ?? []).filter((t) => now - t < this.windowMs);
    this.failures.set(ip, list);
    return list;
  }

  check(ip: string, now = Date.now()): LoginCheck {
    const list = this.recent(ip, now);
    if (list.length < this.max) return { ok: true };
    return { ok: false, locked: true, retryAfterSec: Math.ceil((list[0]! + this.windowMs - now) / 1000) };
  }

  /** Registra um erro e devolve quantas tentativas restam. */
  fail(ip: string, now = Date.now()): number {
    const list = this.recent(ip, now);
    list.push(now);
    return Math.max(0, this.max - list.length);
  }

  reset(ip: string): void {
    this.failures.delete(ip);
  }
}
