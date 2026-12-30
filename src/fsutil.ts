// Utilitários de arquivo compartilhados.
import fs from "node:fs";
import path from "node:path";

/**
 * Grava de forma atômica (arquivo temporário + renomear), para uma queda no meio não corromper.
 * Cria a pasta se faltar. `mode` serve para arquivos sensíveis (tokens, sessões).
 */
export function writeFileAtomic(file: string, text: string, mode?: number): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, text, mode === undefined ? "utf8" : { encoding: "utf8", mode });
  fs.renameSync(tmp, file);
}
