// Caminhos do projeto, sempre resolvidos a partir da raiz (a pasta Bot/),
// nunca da pasta de onde o terminal foi aberto.
import path from "node:path";
import { fileURLToPath } from "node:url";

// Este arquivo compila para dist/paths.js; a raiz é a pasta acima de dist/ (ou de src/ nos testes).
export const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const paths = {
  root: ROOT_DIR,
  env: path.join(ROOT_DIR, ".env"),
  config: path.join(ROOT_DIR, "config"),
  data: path.join(ROOT_DIR, "data"),
  logs: path.join(ROOT_DIR, "data", "logs"),
  auth: path.join(ROOT_DIR, "data", "auth"),
  web: path.join(ROOT_DIR, "web"),
};

/** Resolve um caminho do .env: absoluto fica como está; relativo parte da raiz do projeto. */
export function resolveFromRoot(p: string): string {
  return path.isAbsolute(p) ? p : path.resolve(ROOT_DIR, p);
}
