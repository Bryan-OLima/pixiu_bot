// Botão "Enviar relatório" (STATS_BOT.md, seção 3.1): copia data/stats/ para o clone do repositório
// privado de relatórios, troca por null o nome de quem deu opt-out e faz commit e push com o git do PC.
// Só data/stats/. Nunca data/moderation/, data/optout.json nem outro arquivo. Nenhum token no bot.
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

/** Só arquivos de sessão: AAAA-MM-DD_HHMMSS.jsonl (ou o formato antigo, sem segundos). */
const SESSION_FILE = /^\d{4}-\d{2}-\d{2}_\d{4}(\d{2})?\.jsonl$/;
const GIT_TIMEOUT_MS = 60_000;
/** Pasta dentro do clone onde os arquivos ficam. */
export const REPORT_SUBDIR = "stats";

export interface GitResult {
  code: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}
export type GitRunner = (args: string[], cwd: string) => Promise<GitResult>;

/** Roda o git sem terminal: se ele pedir senha, falha em vez de travar o bot. */
export const runGit: GitRunner = (args, cwd) =>
  new Promise((resolve) => {
    execFile(
      "git",
      args,
      { cwd, timeout: GIT_TIMEOUT_MS, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never" } },
      (err, stdout, stderr) => {
        const e = err as (NodeJS.ErrnoException & { killed?: boolean; code?: number | string }) | null;
        resolve({
          code: e ? (typeof e.code === "number" ? e.code : 1) : 0,
          stdout: String(stdout),
          stderr: String(stderr) + (e && typeof e.code === "string" ? ` ${e.code}` : ""),
          timedOut: Boolean(e?.killed),
        });
      },
    );
  });

/** Motivo curto para a caixa vermelha. Nunca leva caminho, URL nem a saída crua do git. */
export function explainGitFailure(r: GitResult): string {
  const s = r.stderr;
  if (r.timedOut) return "o git demorou demais (mais de 60 s)";
  if (/ENOENT/.test(s)) return "git não encontrado no PC";
  if (/Please tell me who you are|user\.email|user\.name|empty ident/i.test(s)) return "git sem nome/e-mail configurado";
  if (/rejected|non-fast-forward|fetch first/i.test(s)) return "o repositório remoto tem mudanças novas (rode git pull no clone)";
  if (/Authentication failed|Permission denied|could not read Username|terminal prompts disabled|403|Repository not found/i.test(s)) return "git push recusado (sem acesso ao repositório)";
  if (/Could not resolve host|unable to access|timed out|Connection|Network|Failed to connect/i.test(s)) return "sem internet ou GitHub fora do ar";
  if (/no upstream|has no upstream/i.test(s)) return "o clone não tem repositório remoto configurado";
  return "erro no git (veja o terminal do bot)";
}

/** Primeira linha do erro, sem URLs (para o log do terminal). */
function logLine(r: GitResult): string {
  const line = r.stderr.split("\n").map((l) => l.trim()).find(Boolean) ?? `código ${r.code}`;
  return line.replace(/https?:\/\/\S+/g, "<url>").slice(0, 200);
}

/** Troca por null o `user` de quem está em opt-out; descarta linhas quebradas. */
export function anonymize(raw: string, optout: Set<string>): string {
  return raw
    .split("\n")
    .filter(Boolean)
    .flatMap((l) => {
      try {
        const o = JSON.parse(l) as Record<string, unknown>;
        if (typeof o.user === "string" && optout.has(o.user.toLowerCase())) o.user = null;
        return [JSON.stringify(o)];
      } catch {
        return [];
      }
    })
    .map((l) => `${l}\n`)
    .join("");
}

export type ReportResult =
  | { ok: true; sentAt: string; committed: boolean; sessions: number }
  | { ok: false; error: "report_busy" | "report_not_configured" | "report_failed"; detail?: string };

export interface ReportDeps {
  statsDir: string;
  /** Caminho já resolvido do clone (REPORTS_REPO_PATH), ou null. */
  repoPath: string | null;
  /** Pasta do código: o clone nunca pode estar dentro dela. */
  codeRoot: string;
  optoutNames: () => Set<string>;
  log: { info: (m: string) => void; erro: (m: string) => void };
  git?: GitRunner;
  now?: () => number;
}

export class ReportSender {
  private busy = false;
  private lastSentAt: string | null = null;
  private readonly git: GitRunner;
  private readonly now: () => number;

  constructor(private readonly d: ReportDeps) {
    this.git = d.git ?? runGit;
    this.now = d.now ?? Date.now;
  }

  /** null = configurado; senão, o motivo (para o aviso do botão desativado). */
  problem(): string | null {
    const p = this.d.repoPath;
    if (!p) return "repositório de relatórios não configurado";
    const rel = path.relative(path.resolve(this.d.codeRoot), path.resolve(p));
    if (rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel))) return "o repositório de relatórios não pode ficar dentro da pasta do bot";
    if (!fs.existsSync(path.join(p, ".git"))) return "repositório de relatórios não configurado";
    return null;
  }

  status(): { configured: boolean; reason: string | null; lastSentAt: string | null; busy: boolean } {
    const reason = this.problem();
    return { configured: reason === null, reason, lastSentAt: this.lastSentAt, busy: this.busy };
  }

  async send(): Promise<ReportResult> {
    if (this.busy) return { ok: false, error: "report_busy" };
    const problem = this.problem();
    if (problem) return { ok: false, error: "report_not_configured", detail: problem };
    this.busy = true;
    try {
      return await this.run(this.d.repoPath!);
    } catch (e) {
      this.d.log.erro(`Relatório: erro inesperado (${e instanceof Error ? e.message : String(e)}).`);
      return { ok: false, error: "report_failed", detail: "erro ao copiar os arquivos (veja o terminal do bot)" };
    } finally {
      this.busy = false;
    }
  }

  private async run(repo: string): Promise<ReportResult> {
    const fail = (step: string, r: GitResult): ReportResult => {
      this.d.log.erro(`Relatório: falha no git ${step} (${logLine(r)}).`);
      return { ok: false, error: "report_failed", detail: explainGitFailure(r) };
    };

    // 1. Copia só os arquivos de sessão, com o opt-out aplicado.
    let files: string[] = [];
    try {
      files = fs.readdirSync(this.d.statsDir).filter((f) => SESSION_FILE.test(f));
    } catch {
      files = [];
    }
    const dest = path.join(repo, REPORT_SUBDIR);
    fs.mkdirSync(dest, { recursive: true });
    const optout = this.d.optoutNames();
    for (const f of files) {
      const content = anonymize(fs.readFileSync(path.join(this.d.statsDir, f), "utf8"), optout);
      const target = path.join(dest, f);
      const old = fs.existsSync(target) ? fs.readFileSync(target, "utf8") : null;
      if (old !== content) fs.writeFileSync(target, content, "utf8");
    }

    // 2. Commit, se algo mudou.
    const add = await this.git(["add", "--", REPORT_SUBDIR], repo);
    if (add.code !== 0) return fail("add", add);
    const diff = await this.git(["diff", "--cached", "--quiet", "--", REPORT_SUBDIR], repo);
    const committed = diff.code === 1;
    if (committed) {
      const when = new Date(this.now()).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).replace(",", "");
      const commit = await this.git(["commit", "-q", "-m", `relatório: ${when} (${files.length} ${files.length === 1 ? "sessão" : "sessões"})`, "--", REPORT_SUBDIR], repo);
      if (commit.code !== 0) return fail("commit", commit);
    }

    // 3. Push sempre: também manda um commit que ficou para trás num envio que falhou.
    const push = await this.git(["push", "-q"], repo);
    if (push.code !== 0) return fail("push", push);

    this.lastSentAt = new Date(this.now()).toISOString();
    this.d.log.info(`Relatório: enviado (${files.length} sessão(ões)${committed ? "" : ", nada novo desde o último envio"}).`);
    return { ok: true, sentAt: this.lastSentAt, committed, sessions: files.length };
  }
}
