// Buffer do chat em memória (SPECS_BOT.md, "Fluxo Técnico"; FILTERS_BOT.md, "Buffer do chat"; ARCHITECTURE_BOT.md, seção 8).
// Só em memória: nunca é gravado em arquivo nem em log.

export interface BufferEntry {
  userId: string;
  userName: string;
  text: string;
  at: number;
  /** Reply: trecho curto da mensagem original, como contexto. */
  replyTo?: { userName: string; snippet: string };
}

export interface IncomingChat {
  userId: string;
  userName: string;
  text: string;
  /** Posições dos emotes nativos da Twitch ("início-fim", inclusivo), como a Twitch envia. */
  emoteRanges: string[];
  replyTo?: { userName: string; text: string };
}

export interface BufferRead {
  historySize: number;
  maxChars: number | null;
  maxAgeMin: number;
}

const LINK = /https?:\/\/|www\.|\b[\w-]+\.(com|net|org|br|tv|gg|io|ly|me|xyz|app)\b/i;

function cut(text: string, max: number): string {
  const chars = Array.from(text);
  return chars.length <= max ? text : chars.slice(0, max).join("").trimEnd() + "…";
}

/** Tira os emotes nativos pelas posições (contadas em code points, como a Twitch faz). */
export function stripEmotes(text: string, ranges: string[]): string {
  if (ranges.length === 0) return text;
  const chars = Array.from(text);
  const drop = new Set<number>();
  for (const r of ranges) {
    const [a, b] = r.split("-").map(Number);
    if (a === undefined || b === undefined || Number.isNaN(a) || Number.isNaN(b)) continue;
    for (let i = a; i <= b; i++) drop.add(i);
  }
  return chars.filter((_, i) => !drop.has(i)).join("");
}

/** Spam curto: menos de 3 letras/números, ou risada e caractere repetido ("kkkk", "hahaha", "aaaa"). */
export function isShortSpam(text: string): boolean {
  const alnum = text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  if (alnum.length < 3) return true;
  if (/^(k|rs|ha|he|hu|ah|eh|ja|lol|xd)+$/.test(alnum)) return true;
  return /^(.)\1+$/u.test(alnum);
}

export type RejectReason = "empty" | "link" | "spam" | "repeat";

export class ChatBuffer {
  private entries: BufferEntry[] = [];

  constructor(
    private capacity: number,
    private messageMaxChars: number,
    private replyContextChars: number,
  ) {}

  configure(capacity: number, messageMaxChars: number, replyContextChars: number): void {
    this.capacity = capacity;
    this.messageMaxChars = messageMaxChars;
    this.replyContextChars = replyContextChars;
    this.trim();
  }

  get size(): number {
    return this.entries.length;
  }

  /** Tenta guardar a mensagem. Devolve o motivo se ela não entrar. */
  add(m: IncomingChat, now: number): RejectReason | null {
    const visible = stripEmotes(m.text, m.emoteRanges).trim();
    if (visible === "") return "empty";
    if (LINK.test(m.text)) return "link";
    if (isShortSpam(visible)) return "spam";
    const text = cut(m.text.trim(), this.messageMaxChars);
    // Repetição exata de uma mensagem recente do mesmo usuário.
    if (this.entries.some((e) => e.userId === m.userId && e.text === text)) return "repeat";
    const entry: BufferEntry = { userId: m.userId, userName: m.userName, text, at: now };
    if (m.replyTo) entry.replyTo = { userName: m.replyTo.userName, snippet: cut(m.replyTo.text, this.replyContextChars) };
    this.entries.push(entry);
    this.trim();
    return null;
  }

  /** Opt-out: tira as mensagens da pessoa. */
  removeUser(userId: string): void {
    this.entries = this.entries.filter((e) => e.userId !== userId);
  }

  /** As mais recentes dentro da idade máxima, até historySize e até maxChars somados. Em ordem cronológica. */
  read(o: BufferRead, now: number): BufferEntry[] {
    const minAt = now - o.maxAgeMin * 60_000;
    const picked: BufferEntry[] = [];
    let chars = 0;
    for (let i = this.entries.length - 1; i >= 0 && picked.length < o.historySize; i--) {
      const e = this.entries[i]!;
      if (e.at < minAt) break;
      const len = Array.from(e.text).length;
      if (o.maxChars !== null && chars + len > o.maxChars) break;
      chars += len;
      picked.push(e);
    }
    return picked.reverse();
  }

  private trim(): void {
    if (this.entries.length > this.capacity) this.entries = this.entries.slice(-this.capacity);
  }
}

/** Linhas do buffer como vão para a IA: "nome: texto", com o contexto do reply quando houver. */
export function formatBuffer(entries: BufferEntry[]): string {
  return entries
    .map((e) => (e.replyTo ? `${e.userName} (respondendo ${e.replyTo.userName}: "${e.replyTo.snippet}"): ${e.text}` : `${e.userName}: ${e.text}`))
    .join("\n");
}
