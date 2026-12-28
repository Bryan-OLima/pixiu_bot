// Orçamento diário por provedor (ARCHITECTURE_BOT.md, seção 8).
// Contador em data/usage.json: sobrevive a reinícios. Relógio passado por parâmetro (testável).
// - reset "daily": zera quando o dia de cota (no fuso do provedor) vira;
// - reset "rolling24h": soma só o que foi usado nas últimas 24 h.
import fs from "node:fs";
import path from "node:path";
import type { ProviderLimits } from "../config/types.js";
import { paths } from "../paths.js";

export const USAGE_FILE = path.join(paths.data, "usage.json");
const DAY_MS = 24 * 60 * 60_000;

interface ProviderUsage {
  day?: string;
  used?: number;
  /** [momento, quantidade] para a janela deslizante. */
  events?: [number, number][];
}

/** Data (AAAA-MM-DD) no fuso indicado. */
export function dayKey(now: number, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(now));
}

export class UsageTracker {
  private state: Record<string, ProviderUsage> = {};

  constructor(private readonly file = USAGE_FILE) {
    try {
      this.state = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, ProviderUsage>;
    } catch {
      this.state = {};
    }
  }

  used(p: ProviderLimits, now: number): number {
    const u = this.state[p.id];
    if (!u) return 0;
    const r = p.daily.reset;
    if (r.type === "daily") return u.day === dayKey(now, r.timeZone) ? (u.used ?? 0) : 0;
    return (u.events ?? []).filter(([t]) => now - t < DAY_MS).reduce((s, [, n]) => s + n, 0);
  }

  /** Teto efetivo: limite × porcentagem ("perto do teto" conta como esgotado). */
  cap(p: ProviderLimits): number {
    return Math.floor((p.daily.limit * p.daily.thresholdPct) / 100);
  }

  isExhausted(p: ProviderLimits, now: number): boolean {
    return this.used(p, now) >= this.cap(p);
  }

  add(p: ProviderLimits, amount: number, now: number): void {
    const r = p.daily.reset;
    const u = this.state[p.id] ?? {};
    if (r.type === "daily") {
      const day = dayKey(now, r.timeZone);
      this.state[p.id] = { day, used: (u.day === day ? (u.used ?? 0) : 0) + amount };
    } else {
      const events = (u.events ?? []).filter(([t]) => now - t < DAY_MS);
      events.push([now, amount]);
      this.state[p.id] = { events };
    }
    this.save();
  }

  private save(): void {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), "utf8");
    fs.renameSync(tmp, this.file);
  }
}
