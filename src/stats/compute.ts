// Resumo da sessão para a dashboard (API_BOT.md, seção 4). Calculado na hora a partir dos eventos; função pura.
import type { StatsEvent, StatsLine, StatsOutcome } from "./events.js";

const BUCKET_MS = 15 * 60_000;
const TOP_USERS = 5;

export interface ProviderStats {
  calls: number;
  errors: { "429": number; timeout: number; erro: number; vazia: number; recusa: number };
  skipped: number;
  /** Pedidos em que este provedor respondeu depois de falha ou pausa de um anterior. */
  fallbacks: number;
  avgLatencyMs: number | null;
}

export interface SessionStats {
  session: string;
  requests: { total: number; ok: number; cooldown: number; denied: number; modQuota: number };
  blocks: {
    cooldown: { total: number; user: number; action: number; global: number };
    denied: { total: number; permission: number; idle: number };
    blockedInput: { total: number };
    queue: { rejected: number; expired: number; full: number; approved: number };
    blockedOutput: { total: number; filter: number; aiRefused: number };
    quotaError: { total: number };
  };
  providers: Record<string, ProviderStats>;
  tokens: { in: number; out: number; inByProvider: Record<string, number> };
  timeline: ({ start: string } & Record<string, number | string>)[];
  actions: { id: string; count: number }[];
  personas: { id: string; name: string; count: number; default: boolean }[];
  topUsers: { user: string; count: number }[];
  optoutCount: number;
  restarts: number;
}

export interface ComputeInput {
  session: string;
  /** Início da sessão (ms): começo da linha do tempo. */
  startedAt: number;
  now: number;
  lines: StatsLine[];
  /** Ordem dos provedores (a do limits.json). */
  providerIds: string[];
  personas: { id: string; name: string }[];
  defaultPersona: string;
  optoutNames: Set<string>;
}

const isEvent = (l: StatsLine): l is StatsEvent => !("type" in l);

function count(evs: StatsEvent[], ...outcomes: StatsOutcome[]): number {
  const set = new Set(outcomes);
  return evs.filter((e) => set.has(e.outcome)).length;
}

function ranking(map: Map<string, number>): { id: string; count: number }[] {
  return [...map.entries()].map(([id, c]) => ({ id, count: c })).sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));
}

export function computeStats(i: ComputeInput): SessionStats {
  const evs = i.lines.filter(isEvent);
  const ok = evs.filter((e) => e.outcome === "ok" || e.outcome === "review_approved");

  const cd = { user: count(evs, "cooldown_user"), action: count(evs, "cooldown_action"), global: count(evs, "cooldown_global") };
  const denied = { permission: count(evs, "denied"), idle: count(evs, "idle") };
  const queue = { rejected: count(evs, "review_rejected"), expired: count(evs, "review_expired"), full: count(evs, "queue_full"), approved: count(evs, "review_approved") };
  const outEvs = evs.filter((e) => e.outcome === "blocked_output");
  const aiRefused = outEvs.filter((e) => e.attempts.some((a) => a.error === "recusa")).length;
  const blockedInput = count(evs, "blocked_input");
  const quotaError = count(evs, "quota_error");
  const cooldown = cd.user + cd.action + cd.global;
  const deniedTotal = denied.permission + denied.idle;
  const modQuota = blockedInput + queue.rejected + queue.expired + queue.full + outEvs.length + quotaError;

  // Provedores: todas as tentativas contam (toda chamada gasta cota).
  const ids = [...new Set([...i.providerIds, ...evs.flatMap((e) => e.attempts.map((a) => a.provider))])];
  const providers: Record<string, ProviderStats> = {};
  const inByProvider: Record<string, number> = {};
  let tokIn = 0;
  let tokOut = 0;
  for (const id of ids) {
    const at = evs.flatMap((e) => e.attempts.filter((a) => a.provider === id));
    const errors = { "429": 0, timeout: 0, erro: 0, vazia: 0, recusa: 0 };
    for (const a of at) if (a.error) errors[a.error]++;
    const lat = at.map((a) => a.latencyMs).filter((n) => typeof n === "number");
    // Respondeu depois que outro provedor falhou ou foi pulado (em pausa).
    const fallbacks = evs.filter((e) => e.provider === id && (e.attempts.some((a) => a.provider !== id) || e.skipped.length > 0)).length;
    providers[id] = {
      calls: at.length,
      errors,
      skipped: evs.filter((e) => e.skipped.includes(id)).length,
      fallbacks,
      avgLatencyMs: lat.length ? Math.round(lat.reduce((s, n) => s + n, 0) / lat.length) : null,
    };
    const tin = at.reduce((s, a) => s + (a.tokensIn ?? 0), 0);
    inByProvider[id] = tin;
    tokIn += tin;
    tokOut += at.reduce((s, a) => s + (a.tokensOut ?? 0), 0);
  }

  // Linha do tempo: buckets de 15 min do início da sessão até agora, inclusive os zerados.
  const first = Math.floor(i.startedAt / BUCKET_MS) * BUCKET_MS;
  const last = Math.floor(Math.max(i.now, i.startedAt) / BUCKET_MS) * BUCKET_MS;
  const timeline: SessionStats["timeline"] = [];
  const index = new Map<number, Record<string, number | string>>();
  for (let t = first; t <= last; t += BUCKET_MS) {
    const b: Record<string, number | string> = { start: new Date(t).toISOString() };
    for (const id of ids) b[id] = 0;
    index.set(t, b);
    timeline.push(b as SessionStats["timeline"][number]);
  }
  for (const e of evs) {
    const b = index.get(Math.floor(Date.parse(e.ts) / BUCKET_MS) * BUCKET_MS);
    if (!b) continue;
    for (const a of e.attempts) b[a.provider] = ((b[a.provider] as number | undefined) ?? 0) + 1;
  }

  // Comandos e personas: só respostas enviadas.
  const actions = ranking(ok.reduce((m, e) => m.set(e.action, (m.get(e.action) ?? 0) + 1), new Map<string, number>()));
  const perPersona = ok.reduce((m, e) => (e.persona ? m.set(e.persona, (m.get(e.persona) ?? 0) + 1) : m), new Map<string, number>());
  const personas = i.personas
    .map((p) => ({ id: p.id, name: p.name, count: perPersona.get(p.id) ?? 0, default: p.id === i.defaultPersona }))
    .sort((a, b) => b.count - a.count || Number(b.default) - Number(a.default));

  // Ranking de quem mais pediu ao bot, sem quem está em opt-out.
  const perUser = evs.reduce((m, e) => (i.optoutNames.has(e.user.toLowerCase()) ? m : m.set(e.user, (m.get(e.user) ?? 0) + 1)), new Map<string, number>());
  const topUsers = ranking(perUser)
    .slice(0, TOP_USERS)
    .map((r) => ({ user: r.id, count: r.count }));

  return {
    session: i.session,
    requests: { total: ok.length + cooldown + deniedTotal + modQuota, ok: ok.length, cooldown, denied: deniedTotal, modQuota },
    blocks: {
      cooldown: { total: cooldown, ...cd },
      denied: { total: deniedTotal, ...denied },
      blockedInput: { total: blockedInput },
      queue,
      blockedOutput: { total: outEvs.length, filter: outEvs.length - aiRefused, aiRefused },
      quotaError: { total: quotaError },
    },
    providers,
    tokens: { in: tokIn, out: tokOut, inByProvider },
    timeline,
    actions,
    personas,
    topUsers,
    optoutCount: i.optoutNames.size,
    restarts: i.lines.length - evs.length,
  };
}

/** Início da sessão pelo id (AAAA-MM-DD_HHMMSS, hora local do PC). */
export function sessionStart(id: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})_(\d{2})(\d{2})(\d{2})?$/.exec(id);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] ?? 0)).getTime();
}
