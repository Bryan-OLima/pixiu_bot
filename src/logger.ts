// Logs técnicos (TECH_STACK_BOT.md, seção 6).
// Um arquivo por dia em data/logs/, níveis erro/aviso/info/debug, retenção em dias.
// Regra: nunca registrar texto de mensagens do chat nem chaves e tokens.
import fs from "node:fs";
import path from "node:path";
import { LOG_LEVELS, type LogLevel } from "./env.js";
import { paths } from "./paths.js";

const RANK: Record<LogLevel, number> = { erro: 0, aviso: 1, info: 2, debug: 3 };
const LOG_FILE = /^(\d{4}-\d{2}-\d{2})\.log$/;

export interface LoggerOptions {
  level?: LogLevel;
  dir?: string | null; // null = só terminal (usado nos testes)
  console?: boolean;
}

export class Logger {
  private level: LogLevel;
  private readonly dir: string | null;
  private readonly toConsole: boolean;
  private secrets: string[] = [];

  constructor(opts: LoggerOptions = {}) {
    this.level = opts.level ?? "info";
    this.dir = opts.dir === undefined ? paths.logs : opts.dir;
    this.toConsole = opts.console ?? true;
  }

  setLevel(level: LogLevel): void {
    this.level = level;
  }

  /** Valores que nunca podem aparecer no log; são trocados por ***. */
  setSecrets(values: string[]): void {
    this.secrets = values.filter((v) => v.length >= 4).sort((a, b) => b.length - a.length);
  }

  redact(text: string): string {
    let out = text;
    for (const s of this.secrets) out = out.split(s).join("***");
    return out;
  }

  erro(msg: string): void {
    this.write("erro", msg);
  }
  aviso(msg: string): void {
    this.write("aviso", msg);
  }
  info(msg: string): void {
    this.write("info", msg);
  }
  debug(msg: string): void {
    this.write("debug", msg);
  }

  private write(level: LogLevel, msg: string): void {
    if (RANK[level] > RANK[this.level]) return;
    const now = new Date();
    const line = `${now.toISOString()} [${level}] ${this.redact(msg)}`;
    if (this.toConsole) {
      if (level === "erro") console.error(line);
      else if (level === "aviso") console.warn(line);
      else console.log(line);
    }
    if (this.dir) {
      try {
        fs.mkdirSync(this.dir, { recursive: true });
        fs.appendFileSync(path.join(this.dir, `${localDate(now)}.log`), line + "\n", "utf8");
      } catch {
        // Falha ao gravar log não pode derrubar o bot.
      }
    }
  }

  /** Apaga arquivos de log com mais de `days` dias. Devolve quantos apagou. */
  cleanup(days: number, today = new Date()): number {
    if (!this.dir || !fs.existsSync(this.dir)) return 0;
    const limit = new Date(today);
    limit.setHours(0, 0, 0, 0);
    limit.setDate(limit.getDate() - days);
    let removed = 0;
    for (const name of fs.readdirSync(this.dir)) {
      const m = LOG_FILE.exec(name);
      if (!m?.[1]) continue;
      const fileDate = new Date(`${m[1]}T00:00:00`);
      if (fileDate < limit) {
        fs.rmSync(path.join(this.dir, name), { force: true });
        removed++;
      }
    }
    return removed;
  }
}

function localDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export { LOG_LEVELS };
export const logger = new Logger();
