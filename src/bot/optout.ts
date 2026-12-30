// Opt-out: !ignorar e !voltar (SPECS_BOT.md, "Opt-out"; MESSAGES_BOT.md, seção 6).
// data/optout.json nunca sai do PC. Guardado por id da Twitch (o nome pode mudar).
import fs from "node:fs";
import path from "node:path";
import { paths } from "../paths.js";
import { writeFileAtomic } from "../fsutil.js";

export const OPTOUT_FILE = path.join(paths.data, "optout.json");

export type OptOutCommand = "ignore" | "back";

/** Reconhece !ignorar ou !voltar como primeira palavra da mensagem. Não exige marcar o bot. */
export function parseOptOutCommand(text: string): OptOutCommand | null {
  const first = text.trim().split(/\s+/)[0]?.toLowerCase();
  if (first === "!ignorar") return "ignore";
  if (first === "!voltar") return "back";
  return null;
}

export interface OptOutResult {
  /** A lista mudou (comando repetido não muda nada e é ignorado em silêncio). */
  changed: boolean;
  /** Mandar a frase de confirmação (no máximo 1 vez a cada N minutos por usuário). */
  confirm: boolean;
}

export class OptOutStore {
  /** id da Twitch → nome (o nome só ajuda a ler o arquivo à mão). */
  private users = new Map<string, string>();
  private lastConfirm = new Map<string, number>();

  constructor(private readonly file = OPTOUT_FILE) {
    try {
      const data = JSON.parse(fs.readFileSync(file, "utf8")) as { users?: Record<string, string> };
      for (const [id, name] of Object.entries(data.users ?? {})) this.users.set(id, name);
    } catch {
      // Sem arquivo (ou ilegível): lista vazia.
    }
  }

  has(userId: string): boolean {
    return this.users.has(userId);
  }

  get size(): number {
    return this.users.size;
  }

  /** Nomes (minúsculas) de quem está em opt-out: tirados do ranking da dashboard. */
  names(): Set<string> {
    return new Set([...this.users.values()].map((n) => n.toLowerCase()));
  }

  /** Lista para a página Configurações (só na rede local; o arquivo nunca sai do PC). */
  list(): { id: string; name: string }[] {
    return [...this.users].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Remove pela página Configurações. Devolve false se a pessoa não estava na lista. */
  remove(userId: string): boolean {
    if (!this.users.delete(userId)) return false;
    this.save();
    return true;
  }

  apply(cmd: OptOutCommand, userId: string, userName: string, now: number, confirmIntervalMs: number): OptOutResult {
    const inList = this.users.has(userId);
    const changed = cmd === "ignore" ? !inList : inList;
    if (!changed) return { changed: false, confirm: false };
    if (cmd === "ignore") this.users.set(userId, userName);
    else this.users.delete(userId);
    this.save();
    const last = this.lastConfirm.get(userId);
    const confirm = last === undefined || now - last >= confirmIntervalMs;
    if (confirm) this.lastConfirm.set(userId, now);
    return { changed: true, confirm };
  }

  /** Gravação atômica (temporário + renomear). */
  private save(): void {
    writeFileAtomic(this.file, JSON.stringify({ users: Object.fromEntries(this.users) }, null, 2));
  }
}
