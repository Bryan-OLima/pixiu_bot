// Comandos no terminal para a fila de aprovação (marco 4, até a página /alerts do marco 5).
// O texto dos itens aparece SÓ na tela, quando o streamer pede; nunca vai para data/logs/.
import readline from "node:readline";
import type { ReviewItem, ReviewQueue } from "./moderation/queue.js";

const HELP = [
  "Comandos:",
  "  fila          mostra os itens aguardando decisão (com o texto)",
  "  aprovar N     aprova o item N",
  "  rejeitar N    rejeita o item N (vai a recusa da persona)",
  "  ajuda         mostra esta lista",
].join("\n");

export function formatItem(i: ReviewItem, now: number): string {
  const left = Math.max(0, Math.ceil((i.expiresAt - now) / 1000));
  const kind = i.kind === "request" ? "pedido (ainda sem resposta)" : "resposta da IA";
  const lines = [
    `[${i.n}] ${kind} | ${i.user} | ${i.action}/${i.persona} | ${i.category}: ${i.flagged.join(", ")} | expira em ${left}s`,
    `    pedido:   ${i.request}`,
  ];
  if (i.response !== null) lines.push(`    resposta: ${i.response}`);
  return lines.join("\n");
}

/** Interpreta uma linha digitada. Devolve o texto a mostrar. */
export function runCommand(line: string, queue: ReviewQueue, now = Date.now()): string {
  const [cmd, arg] = line.trim().toLowerCase().split(/\s+/);
  if (!cmd) return "";
  if (cmd === "ajuda" || cmd === "help") return HELP;
  if (cmd === "fila") {
    const items = queue.list();
    return items.length === 0 ? "Fila vazia." : items.map((i) => formatItem(i, now)).join("\n");
  }
  if (cmd === "aprovar" || cmd === "rejeitar") {
    const n = Number(arg);
    if (!Number.isInteger(n)) return `Use: ${cmd} N (veja os números com "fila").`;
    const item = queue.decide(n, cmd === "aprovar" ? "approved" : "rejected", now);
    if (!item) return `Item ${n} não está na fila (já foi decidido ou expirou).`;
    return `Item ${n} ${cmd === "aprovar" ? "aprovado" : "rejeitado"}.`;
  }
  return `Comando desconhecido. ${HELP}`;
}

export function startConsole(queue: ReviewQueue): readline.Interface | null {
  if (!process.stdin.readable) return null;
  const rl = readline.createInterface({ input: process.stdin });
  rl.on("line", (line) => {
    const out = runCommand(line, queue);
    if (out) process.stdout.write(`${out}\n`);
  });
  return rl;
}
