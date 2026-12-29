// Sessão do bot (STATS_BOT.md, seção 2): nome dos arquivos de estatística e de moderação.
// Uma sessão nova a cada início, exceto depois de uma queda: se o bot voltar em até N minutos
// da última atividade e a sessão anterior não foi encerrada, continua a mesma.
import fs from "node:fs";
import path from "node:path";
import { paths } from "./paths.js";

export const SESSION_FILE = path.join(paths.data, "session.json");

interface SessionState {
  id: string;
  lastActivity: number;
  closed: boolean;
}

/** AAAA-MM-DD_HHMMSS no horário local. */
export function sessionId(now: number): string {
  const d = new Date(now);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

export class Session {
  private timer: NodeJS.Timeout | null = null;
  private constructor(
    readonly id: string,
    readonly resumed: boolean,
    private readonly file: string,
  ) {}

  static open(now: number, resumeWindowMin: number, file = SESSION_FILE): Session {
    let prev: SessionState | null = null;
    try {
      prev = JSON.parse(fs.readFileSync(file, "utf8")) as SessionState;
    } catch {
      prev = null;
    }
    const resume = prev !== null && !prev.closed && typeof prev.id === "string" && now - prev.lastActivity <= resumeWindowMin * 60_000;
    const s = new Session(resume ? prev!.id : sessionId(now), resume, file);
    s.write({ id: s.id, lastActivity: now, closed: false });
    return s;
  }

  /** Atualiza a última atividade a cada minuto. */
  startHeartbeat(): void {
    this.timer = setInterval(() => this.write({ id: this.id, lastActivity: Date.now(), closed: false }), 60_000);
    this.timer.unref();
  }

  /** Encerramento intencional: o próximo início abre outra sessão. */
  close(now = Date.now()): void {
    if (this.timer) clearInterval(this.timer);
    this.write({ id: this.id, lastActivity: now, closed: true });
  }

  private write(state: SessionState): void {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), "utf8");
    fs.renameSync(tmp, this.file);
  }
}
