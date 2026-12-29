// Envio do relatório com git de verdade, mas contra um "remoto" local (repositório bare numa pasta temporária). Sem rede.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ReportSender, anonymize, explainGitFailure, type GitRunner } from "../src/report/report.js";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const c of cleanups.splice(0)) c();
});
const quiet = { info: () => {}, erro: () => {} };
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" });

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pixiu-report-"));
  cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
  const code = path.join(dir, "Bot");
  const stats = path.join(code, "data", "stats");
  const moderation = path.join(code, "data", "moderation");
  fs.mkdirSync(stats, { recursive: true });
  fs.mkdirSync(moderation, { recursive: true });
  const remote = path.join(dir, "remote.git");
  git(dir, "init", "-q", "--bare", "-b", "main", remote);
  const clone = path.join(dir, "pixiu_reports");
  git(dir, "clone", "-q", remote, clone);
  git(clone, "config", "user.name", "Teste");
  git(clone, "config", "user.email", "teste@example.invalid");
  git(clone, "commit", "-q", "--allow-empty", "-m", "inicio");
  git(clone, "push", "-q", "-u", "origin", "main");
  const line = (user: string) => JSON.stringify({ ts: "2026-12-29T21:00:00Z", action: "resumo", persona: "narrador", user, outcome: "ok", provider: "gemini", attempts: [], skipped: [] });
  fs.writeFileSync(path.join(stats, "2026-12-29_190000.jsonl"), `${line("fulano")}\n${line("sumido")}\n{"quebrada":\n`);
  fs.writeFileSync(path.join(stats, "anotacao.txt"), "nao vai");
  fs.writeFileSync(path.join(moderation, "2026-12-29_190000.jsonl"), "texto de moderação que nunca sai do PC\n");
  const sender = new ReportSender({ statsDir: stats, repoPath: clone, codeRoot: code, optoutNames: () => new Set(["sumido"]), log: quiet, now: () => Date.UTC(2026, 11, 29, 22, 10) });
  return { dir, code, stats, remote, clone, sender, line };
}

describe("anonymize", () => {
  it("troca por null o usuário em opt-out e descarta linhas quebradas", () => {
    const out = anonymize('{"user":"Sumido","a":1}\n{"user":"fulano"}\nlixo\n{"type":"restart"}\n', new Set(["sumido"]));
    expect(out).toBe('{"user":null,"a":1}\n{"user":"fulano"}\n{"type":"restart"}\n');
  });
});

describe("ReportSender", () => {
  it("copia só as sessões para stats/, com opt-out aplicado, e faz commit e push", async () => {
    const s = setup();
    const r = await s.sender.send();
    expect(r).toMatchObject({ ok: true, committed: true, sessions: 1 });
    expect(fs.readdirSync(path.join(s.clone, "stats"))).toEqual(["2026-12-29_190000.jsonl"]);
    const sent = fs.readFileSync(path.join(s.clone, "stats", "2026-12-29_190000.jsonl"), "utf8");
    expect(sent).toContain('"user":"fulano"');
    expect(sent).toContain('"user":null');
    expect(sent).not.toContain("sumido");
    // No remoto: o commit chegou, só com stats/, sem nada de moderação.
    const files = git(s.remote, "ls-tree", "-r", "--name-only", "main").trim().split("\n");
    expect(files).toEqual(["stats/2026-12-29_190000.jsonl"]);
    expect(git(s.remote, "log", "-1", "--format=%s", "main").trim()).toMatch(/^relatório: \d{2}\/\d{2}\/2026 \d{2}:\d{2} \(1 sessão\)$/);
    expect(s.sender.status()).toMatchObject({ configured: true, lastSentAt: "2026-12-29T22:10:00.000Z" });
  });

  it("sem mudança desde o último envio: não cria commit novo, mas responde sucesso", async () => {
    const s = setup();
    await s.sender.send();
    const before = git(s.remote, "rev-parse", "main");
    expect(await s.sender.send()).toMatchObject({ ok: true, committed: false });
    expect(git(s.remote, "rev-parse", "main")).toBe(before);
  });

  it("um envio por vez: o segundo recebe report_busy", async () => {
    const s = setup();
    const [a, b] = await Promise.all([s.sender.send(), s.sender.send()]);
    expect([a, b].map((x) => (x.ok ? "ok" : x.error)).sort()).toEqual(["ok", "report_busy"]);
  });

  it("não configurado: sem caminho, sem .git ou dentro da pasta do bot", async () => {
    const s = setup();
    const mk = (repoPath: string | null) => new ReportSender({ statsDir: s.stats, repoPath, codeRoot: s.code, optoutNames: () => new Set(), log: quiet });
    expect(await mk(null).send()).toMatchObject({ ok: false, error: "report_not_configured" });
    expect(mk(path.join(s.dir, "nao-existe")).status().configured).toBe(false);
    const inside = path.join(s.code, "relatorios");
    fs.mkdirSync(path.join(inside, ".git"), { recursive: true });
    expect(mk(inside).problem()).toBe("o repositório de relatórios não pode ficar dentro da pasta do bot");
    expect(mk(s.code).problem()).toBe("o repositório de relatórios não pode ficar dentro da pasta do bot");
  });

  it("push recusado vira motivo curto, sem caminho nem URL", async () => {
    const s = setup();
    const fake: GitRunner = async (args) =>
      args[0] === "push"
        ? { code: 128, stdout: "", stderr: "remote: Permission to x/y denied.\nfatal: unable to access 'https://github.com/x/y.git/': The requested URL returned error: 403", timedOut: false }
        : { code: args[0] === "diff" ? 1 : 0, stdout: "", stderr: "", timedOut: false };
    const sender = new ReportSender({ statsDir: s.stats, repoPath: s.clone, codeRoot: s.code, optoutNames: () => new Set(), log: quiet, git: fake });
    const r = await sender.send();
    expect(r).toEqual({ ok: false, error: "report_failed", detail: "git push recusado (sem acesso ao repositório)" });
  });

  it("explica as falhas comuns do git", () => {
    const f = (stderr: string, timedOut = false) => explainGitFailure({ code: 1, stdout: "", stderr, timedOut });
    expect(f("", true)).toBe("o git demorou demais (mais de 60 s)");
    expect(f("*** Please tell me who you are.")).toBe("git sem nome/e-mail configurado");
    expect(f(" ! [rejected] main -> main (fetch first)")).toBe("o repositório remoto tem mudanças novas (rode git pull no clone)");
    expect(f("fatal: Could not resolve host: github.com")).toBe("sem internet ou GitHub fora do ar");
    expect(f(" spawn git ENOENT")).toBe("git não encontrado no PC");
    expect(f("algo estranho")).toBe("erro no git (veja o terminal do bot)");
  });
});
