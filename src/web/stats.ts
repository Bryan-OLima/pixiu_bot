// Rotas da dashboard (API_BOT.md, seções 3 e 4): sessões, estatísticas e cota. Só leitura, sem texto do chat.
import fs from "node:fs";
import path from "node:path";
import type { Router } from "express";
import type { Config } from "../config/types.js";
import type { UsageTracker } from "../ai/usage.js";
import { computeStats, sessionStart } from "../stats/compute.js";
import { StatsLog } from "../stats/log.js";
import { computeQuota } from "../stats/quota.js";
import { apiError } from "./server.js";

const SESSION_ID = /^\d{4}-\d{2}-\d{2}_\d{4}(\d{2})?$/;

export interface StatsDeps {
  dir: string;
  currentSession: string;
  getConfig: () => Config;
  usage: UsageTracker;
  optoutNames: () => Set<string>;
  now?: () => number;
}

/** Sessões com arquivo em data/stats/, mais a atual (mesmo antes do primeiro evento), da mais nova para a mais antiga. */
export function listSessions(dir: string, current: string): { id: string; startedAt: string | null; current: boolean }[] {
  let ids: string[] = [];
  try {
    ids = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith(".jsonl"))
      .map((f) => f.slice(0, -".jsonl".length))
      .filter((id) => SESSION_ID.test(id));
  } catch {
    ids = [];
  }
  if (!ids.includes(current)) ids.push(current);
  return ids
    .sort((a, b) => b.localeCompare(a))
    .map((id) => {
      const t = sessionStart(id);
      return { id, startedAt: t === null ? null : new Date(t).toISOString(), current: id === current };
    });
}

export function mountStats(api: Router, d: StatsDeps): void {
  const now = d.now ?? Date.now;

  api.get("/sessions", (_req, res) => {
    res.json({ sessions: listSessions(d.dir, d.currentSession) });
  });

  api.get("/stats", (req, res) => {
    const raw = req.query.session;
    const id = typeof raw === "string" && raw !== "" ? raw : d.currentSession;
    if (!SESSION_ID.test(id)) return apiError(res, 400, "bad_request", "Sessão inválida.");
    const file = path.join(d.dir, `${id}.jsonl`);
    if (id !== d.currentSession && !fs.existsSync(file)) return apiError(res, 404, "not_found", "Sessão não encontrada.");
    const lines = StatsLog.read(file);
    const cfg = d.getConfig();
    const startedAt = sessionStart(id) ?? now();
    // Sessão antiga: a linha do tempo termina no último evento, não agora.
    const lastTs = lines.reduce((m, l) => Math.max(m, Date.parse(l.ts) || 0), startedAt);
    res.json(
      computeStats({
        session: id,
        startedAt,
        now: id === d.currentSession ? now() : lastTs,
        lines,
        providerIds: cfg.limits.providers.map((p) => p.id),
        personas: cfg.personas.personas.map((p) => ({ id: p.id, name: p.name })),
        defaultPersona: cfg.personas.default,
        optoutNames: d.optoutNames(),
      }),
    );
  });

  api.get("/quota", (_req, res) => {
    const cfg = d.getConfig();
    res.json(computeQuota(cfg.limits, d.usage, cfg.actions, cfg.settings.cooldowns, now()));
  });
}
