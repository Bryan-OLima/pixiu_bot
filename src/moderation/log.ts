// Registro de moderação (MODERATION_BOT.md, seção 5): data/moderation/<sessão>.jsonl, só append.
// É o ÚNICO lugar que guarda texto do chat (prova para punição). Fica só no PC; nunca vai para git nem para logs.
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { paths } from "../paths.js";

export const MODERATION_DIR = path.join(paths.data, "moderation");

export type ModerationType =
  | "auto_input_n1"
  | "auto_output_n1"
  | "input_n2"
  | "review_pending"
  | "review_approved"
  | "review_rejected"
  | "review_expired"
  | "queue_full"
  | "manual";

export interface ModerationEntry {
  id: string;
  ts: string;
  user: string;
  type: ModerationType;
  direction: "input" | "output" | null;
  category: string | null;
  flagged: string[];
  action: string | null;
  persona: string | null;
  request: string | null;
  response: string | null;
  ref?: string;
  note?: string;
}

export type NewEntry = Omit<ModerationEntry, "id" | "ts"> & { id?: string };

const DECISIONS = new Set<ModerationType>(["review_approved", "review_rejected", "review_expired"]);

export class ModerationLog {
  readonly file: string;

  constructor(
    sessionId: string,
    private readonly dir = MODERATION_DIR,
  ) {
    this.file = path.join(dir, `${sessionId}.jsonl`);
  }

  /** Grava uma linha. Devolve o id (UUID v4, ou o informado, para a decisão de um item da fila). */
  append(e: NewEntry, now = Date.now()): string {
    const entry: ModerationEntry = { ...e, id: e.id ?? randomUUID(), ts: new Date(now).toISOString() };
    fs.mkdirSync(this.dir, { recursive: true });
    fs.appendFileSync(this.file, `${JSON.stringify(entry)}\n`, "utf8");
    return entry.id;
  }

  private static read(file: string): ModerationEntry[] {
    try {
      return fs
        .readFileSync(file, "utf8")
        .split("\n")
        .filter(Boolean)
        .flatMap((l) => {
          try {
            return [JSON.parse(l) as ModerationEntry];
          } catch {
            return [];
          }
        });
    } catch {
      return [];
    }
  }

  private files(): string[] {
    try {
      return fs
        .readdirSync(this.dir)
        .filter((f) => f.endsWith(".jsonl"))
        .map((f) => path.join(this.dir, f));
    } catch {
      return [];
    }
  }

  /**
   * Depois de uma queda: itens "review_pending" sem decisão nunca voltam para a fila.
   * Grava "review_expired" para eles, em silêncio, no mesmo arquivo de origem. Devolve quantos.
   */
  expireOrphans(now = Date.now()): number {
    let n = 0;
    for (const file of this.files()) {
      const entries = ModerationLog.read(file);
      const decided = new Set(entries.filter((e) => DECISIONS.has(e.type)).map((e) => e.id));
      for (const p of entries.filter((e) => e.type === "review_pending" && !decided.has(e.id))) {
        const exp: ModerationEntry = { ...p, type: "review_expired", ts: new Date(now).toISOString() };
        fs.appendFileSync(file, `${JSON.stringify(exp)}\n`, "utf8");
        n++;
      }
    }
    return n;
  }

  /** Apaga arquivos com mais de N dias (pela data no nome; senão pela data de modificação). */
  cleanup(days: number, now = Date.now()): number {
    const limit = now - days * 24 * 60 * 60_000;
    let removed = 0;
    for (const file of this.files()) {
      if (file === this.file) continue;
      const m = /^(\d{4})-(\d{2})-(\d{2})_/.exec(path.basename(file));
      const at = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() : fs.statSync(file).mtimeMs;
      if (at < limit) {
        fs.rmSync(file, { force: true });
        removed++;
      }
    }
    return removed;
  }
}
