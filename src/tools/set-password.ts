// npm run set-password: define ou troca a senha da dashboard (ARCHITECTURE_BOT.md, seção 13).
// Pede a senha com a digitação escondida, grava só o hash no .env e apaga as sessões (desloga todos os aparelhos).
// O streamer roda este comando; a senha nunca é impressa nem gravada em texto.
import fs from "node:fs";
import { hashPassword, SESSIONS_FILE } from "../web/auth.js";
import { paths } from "../paths.js";

const MIN_LENGTH = 8;

function askHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const stdin = process.stdin;
    process.stdout.write(question);
    let value = "";
    const raw = stdin.isTTY;
    if (raw) stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    const onData = (chunk: string): void => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") {
          stdin.off("data", onData);
          if (raw) stdin.setRawMode(false);
          stdin.pause();
          process.stdout.write("\n");
          resolve(value);
          return;
        }
        if (ch === "\u0003") {
          process.stdout.write("\nCancelado.\n");
          process.exit(130);
        }
        if (ch === "\u007f" || ch === "\b") value = value.slice(0, -1);
        else value += ch;
      }
    };
    stdin.on("data", onData);
  });
}

/** Troca (ou acrescenta) a linha DASHBOARD_PASSWORD_HASH, preservando o resto do arquivo. */
export function upsertEnvLine(content: string, key: string, value: string): string {
  const line = `${key}=${value}`;
  const re = new RegExp(`^${key}=.*$`, "m");
  if (re.test(content)) return content.replace(re, line);
  return `${content}${content.endsWith("\n") || content === "" ? "" : "\n"}${line}\n`;
}

async function main(): Promise<void> {
  if (!fs.existsSync(paths.env)) {
    console.error("Não achei o .env na raiz do projeto. Copie o .env.example para .env antes.");
    process.exit(1);
  }
  const a = await askHidden("Nova senha da dashboard: ");
  if (a.length < MIN_LENGTH) {
    console.error(`A senha precisa ter pelo menos ${MIN_LENGTH} caracteres. Nada foi alterado.`);
    process.exit(1);
  }
  const b = await askHidden("Repita a senha: ");
  if (a !== b) {
    console.error("As senhas não conferem. Nada foi alterado.");
    process.exit(1);
  }
  const env = fs.readFileSync(paths.env, "utf8");
  fs.writeFileSync(paths.env, upsertEnvLine(env, "DASHBOARD_PASSWORD_HASH", hashPassword(a)), "utf8");
  fs.rmSync(SESSIONS_FILE, { force: true });
  console.log("Senha definida. Só o hash foi gravado no .env, e todos os aparelhos foram deslogados.");
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("tools/set-password.js")) void main();
