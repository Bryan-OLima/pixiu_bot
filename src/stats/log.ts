// Gravação das estatísticas (STATS_BOT.md, seção 2): data/stats/<sessão>.jsonl, uma linha por evento, só append.
// Sem texto de mensagem. Sem apagamento automático: é o histórico de uso.
import fs from "node:fs";
import path from "node:path";
import { paths } from "../paths.js";
import type { StatsLine } from "./events.js";

export const STATS_DIR = path.join(paths.data, "stats");

export class StatsLog {
  readonly file: string;

  constructor(
    readonly sessionId: string,
    readonly dir = STATS_DIR,
  ) {
    this.file = path.join(dir, `${sessionId}.jsonl`);
  }

  append(line: StatsLine): void {
    fs.mkdirSync(this.dir, { recursive: true });
    fs.appendFileSync(this.file, `${JSON.stringify(line)}\n`, "utf8");
  }

  /** Lê as linhas de uma sessão (linhas quebradas, de uma queda no meio da escrita, são puladas). */
  static read(file: string): StatsLine[] {
    let raw: string;
    try {
      raw = fs.readFileSync(file, "utf8");
    } catch {
      return [];
    }
    return raw
      .split("\n")
      .filter(Boolean)
      .flatMap((l) => {
        try {
          return [JSON.parse(l) as StatsLine];
        } catch {
          return [];
        }
      });
  }
}
