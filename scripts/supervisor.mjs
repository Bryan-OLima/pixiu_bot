// Reinicia o bot se ele cair (TECH_STACK_BOT.md, seção 4).
// Código 0: saída intencional (botão "Encerrar bot"), não reinicia.
// Código 2: erro fatal de configuração ao iniciar, não reinicia (o erro já foi mostrado).
// Qualquer outro código: queda, reinicia após 5s.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const RESTART_DELAY_MS = 5000;
const EXIT_OK = 0;
const EXIT_CONFIG_ERROR = 2;

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const entry = path.join(root, "dist", "index.js");

let child = null;
let stopping = false;

function start() {
  child = spawn(process.execPath, [entry], { cwd: root, stdio: "inherit" });
  child.on("exit", (code, signal) => {
    child = null;
    if (stopping) return process.exit(0);
    if (code === EXIT_OK) {
      console.log("[supervisor] Bot encerrado de propósito. Não vou reiniciar.");
      return process.exit(0);
    }
    if (code === EXIT_CONFIG_ERROR) {
      console.error("[supervisor] Erro de configuração ao iniciar. Corrija e rode `npm start` de novo.");
      return process.exit(EXIT_CONFIG_ERROR);
    }
    console.error(`[supervisor] Bot caiu (código ${code ?? signal}). Reiniciando em ${RESTART_DELAY_MS / 1000}s...`);
    setTimeout(start, RESTART_DELAY_MS);
  });
}

function shutdown() {
  stopping = true;
  if (child) child.kill("SIGINT");
  else process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

start();
