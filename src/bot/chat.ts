// Conexão com o chat da Twitch: buffer, pipeline e envio das respostas (marco 3).
// Regra de privacidade: o texto das mensagens nunca vai para o log.
import type { RefreshingAuthProvider } from "@twurple/auth";
import { ChatClient, type ChatMessage } from "@twurple/chat";
import type { Role } from "../config/types.js";
import type { Logger } from "../logger.js";
import type { AttemptLog } from "../ai/router.js";
import type { ChatBuffer } from "./buffer.js";
import type { OptOutStore } from "./optout.js";
import type { AcceptedDecision, Decision, Outcome, Pipeline } from "./pipeline.js";
import { fromDecision, fromHeldDecision, fromOutcome, type StatsLine } from "../stats/events.js";

/** Dados mínimos de uma mensagem recebida, sem o texto (facilita testar sem rede). */
export interface IncomingInfo {
  userName: string;
  isBroadcaster: boolean;
  isMod: boolean;
  isVip: boolean;
  isSubscriber: boolean;
  /** Canal de origem no Shared Chat; null quando a mensagem é do próprio canal. */
  sourceChannelId: string | null;
  channelId: string | null;
  /** Resposta nativa (reply) da Twitch: nunca aciona o bot. */
  isReply: boolean;
}

export type Classified = { ignore: "own" | "shared" | "reply" } | { ignore: null; userName: string; role: Role };

/** Papel mais alto do usuário, na ordem broadcaster > mods > vips > inscritos > todos. */
export function roleOf(info: IncomingInfo): Role {
  if (info.isBroadcaster) return "broadcaster";
  if (info.isMod) return "mods";
  if (info.isVip) return "vips";
  if (info.isSubscriber) return "inscritos";
  return "todos";
}

/** Decide se a mensagem é ignorada (do próprio bot ou de outro canal no Shared Chat). */
export function classify(info: IncomingInfo, botUsername: string): Classified {
  const userName = info.userName.toLowerCase();
  if (userName === botUsername.toLowerCase()) return { ignore: "own" };
  if (info.sourceChannelId && info.sourceChannelId !== info.channelId) return { ignore: "shared" };
  if (info.isReply) return { ignore: "reply" };
  return { ignore: null, userName, role: roleOf(info) };
}

function toInfo(msg: ChatMessage): IncomingInfo {
  const u = msg.userInfo;
  return {
    userName: u.userName,
    isBroadcaster: u.isBroadcaster,
    isMod: u.isMod,
    isVip: u.isVip,
    isSubscriber: u.isSubscriber,
    sourceChannelId: msg.sourceChannelId,
    channelId: msg.channelId,
    isReply: msg.isReply,
  };
}

/** Todos os papéis do usuário (para as permissões, vale qualquer um deles). */
export function rolesOf(info: IncomingInfo): Role[] {
  const roles: Role[] = [];
  if (info.isBroadcaster) roles.push("broadcaster");
  if (info.isMod) roles.push("mods");
  if (info.isVip) roles.push("vips");
  if (info.isSubscriber) roles.push("inscritos");
  return roles;
}

/** Linha de log da decisão. Nunca inclui o texto da mensagem nem o pedido. */
export function describeDecision(userName: string, d: Decision): string | null {
  switch (d.kind) {
    case "optout": {
      const what = d.command === "ignore" ? "!ignorar" : "!voltar";
      return `${userName}: ${what} (${d.changed ? "lista atualizada" : "repetido, nada mudou"}${d.say ? ", confirmação enviada" : ""}).`;
    }
    case "command": {
      const why = { sent: "respondido", cooldown: "em cooldown, em silêncio", noPermission: "sem permissão (ignorado)", blocked: "texto barrado pelo filtro, não enviado", empty: "sem pedido depois do comando (ignorado)", unsupported: "ação do comando não existe (ignorado)" }[d.result];
      return `${userName}: !${d.name} (${why}).`;
    }
    case "ignored":
      if (d.reason === "noMention" || d.reason === "optout") return null;
      if (d.reason === "noAction") return `${userName}: marcou o bot sem ação reconhecida (ignorado).`;
      if (d.reason === "disabled") return `${userName} → ${d.action}: ação desligada (ignorado).`;
      return `${userName} → ${d.action}: sem permissão (ignorado).`;
    case "cooldown":
      return `${userName} → ${d.action}: cooldown (${d.layers.join(", ")}, faltam ${Math.ceil(d.remainingMs / 1000)}s${d.say ? ", frase enviada" : ", em silêncio"}).`;
    case "quota":
      return `${userName} → ${d.action}: cota do dia esgotada nos provedores (${d.say ? "aviso enviado" : "em silêncio"}).`;
    case "idle":
      return `${userName} → ${d.action}/${d.personaId}: chat parado (${d.found} de ${d.needed} mensagens${d.say ? ", frase enviada" : ", em silêncio"}).`;
    case "blocked":
      return `${userName} → ${d.action}: pedido barrado (nível 1, ${d.category}); registrado, sem resposta no chat.`;
    case "held":
      return d.review
        ? `${userName} → ${d.action}/${d.personaId}: pedido segurado para análise (${d.category}), item ${d.review.item.n} da fila. Digite "fila" para ver.`
        : `${userName} → ${d.action}/${d.personaId}: pedido segurado, mas a fila está cheia (recusa enviada).`;
    case "accepted":
      return `${userName} → ${d.action}/${d.personaId}: aceito, chamando a IA${d.alert ? ` (alerta: ${d.alert})` : ""}.`;
  }
}

function describeAttempts(attempts: AttemptLog[]): string {
  return attempts
    .map((a) => `${a.provider}/${a.model}: ${a.outcome}${a.status ? ` ${a.status}` : ""}${a.pausedMs ? `, pausado por ${Math.round(a.pausedMs / 1000)}s` : ""}`)
    .join("; ");
}

/** Linha de log do resultado da IA. Nunca inclui o texto da resposta. */
export function describeOutcome(userName: string, action: string, o: Outcome, ms: number): string {
  switch (o.kind) {
    case "answered": {
      const fallback = o.attempts.length > 1 ? ` (tentativas: ${describeAttempts(o.attempts)})` : "";
      const rev = o.reviewed ? ", aprovado na fila" : "";
      return `${userName} → ${action}: respondido por ${o.provider}/${o.model} em ${ms}ms${o.truncated ? ", cortado na última frase" : ""}${rev}${fallback}.`;
    }
    case "blocked_output":
      return `${userName} → ${action}: resposta da IA barrada (nível 1, ${o.category})${o.say ? ", frase enviada" : ""}.`;
    case "review_refused": {
      const why = { queue_full: "fila cheia", rejected: "rejeitada", expired: "expirou", shutdown: "bot encerrado", approved: "" }[o.decision];
      return `${userName} → ${action}: resposta não enviada (${o.category}, ${why})${o.say ? ", recusa enviada" : ""}.`;
    }
    case "safety":
      return `${userName} → ${action}: ${o.provider} recusou por segurança (resposta barrada${o.say ? ", frase enviada" : ""}).`;
    case "failure":
      return `${userName} → ${action}: os provedores falharam (${describeAttempts(o.attempts) || "nenhum disponível, em pausa"})${o.say ? ", frase enviada" : ""}.`;
    case "quota":
      return `${userName} → ${action}: cota esgotada durante o pedido${o.say ? ", aviso enviado" : ""}.`;
  }
}

export interface ChatDeps {
  provider: RefreshingAuthProvider;
  channel: string;
  botUsername: string;
  pipeline: Pipeline;
  buffer: ChatBuffer;
  optout: OptOutStore;
  log: Logger;
  /** Grava o evento de estatística (sem texto). */
  record?: (line: StatsLine) => void;
}

/** Conecta no chat do canal, guarda o chat no buffer, passa cada marcação pelo pipeline e envia as respostas. */
export function connectChat({ provider, channel, botUsername, pipeline, buffer, optout, log, record = () => {} }: ChatDeps): ChatClient {
  const chat = new ChatClient({ authProvider: provider, channels: [channel] });
  let received = 0;

  chat.onConnect(() => log.info("Chat: conectado à Twitch."));
  chat.onJoin((ch, user) => {
    if (user.toLowerCase() === botUsername.toLowerCase()) log.info(`Chat: no canal #${ch}.`);
  });
  chat.onJoinFailure((ch, reason) => log.erro(`Chat: não entrou em #${ch} (${reason}).`));
  chat.onDisconnect((manually, reason) => {
    if (manually) return;
    log.aviso(`Chat: conexão caiu${reason ? ` (${reason.message})` : ""}. Reconectando...`);
  });
  chat.onAuthenticationFailure((_text, retry) =>
    log.erro(`Chat: falha de autenticação (tentativa ${retry}). Se continuar, apague data/auth/tokens.json e autorize de novo.`),
  );

  // O texto só passa pelo pipeline em memória; nunca vai para o log.
  const send = (ch: string, text: string): void => {
    chat.say(ch, text).catch((e: unknown) => log.aviso(`Chat: não consegui enviar a mensagem (${e instanceof Error ? e.message : String(e)}).`));
  };

  chat.onMessage((ch, _user, text, msg) => {
    const info = toInfo(msg);
    const c = classify(info, botUsername);
    const userId = msg.userInfo.userId;
    const toBuffer = (): void => {
      if (optout.has(userId)) return;
      if (pipeline.hasLevel1(text)) return; // o resumo nunca cita conteúdo do nível 1
      const replyTo = msg.isReply && msg.parentMessageUserName ? { userName: msg.parentMessageUserName, text: msg.parentMessageText ?? "" } : undefined;
      const emoteRanges = [...msg.emoteOffsets.values()].flat();
      buffer.add({ userId, userName: info.userName.toLowerCase(), text, emoteRanges, ...(replyTo ? { replyTo } : {}) }, Date.now());
    };

    // Replies nunca acionam o bot, mas entram no buffer com o contexto.
    if (c.ignore === "reply") return toBuffer();
    if (c.ignore) return;
    received++;
    log.debug(`Mensagens recebidas nesta execução: ${received}; no buffer: ${buffer.size}.`);

    const m = { userId, userName: c.userName, displayName: msg.userInfo.displayName, roles: rolesOf(info), text };
    const d = pipeline.handle(m, Date.now());
    if (d.kind === "ignored" && d.reason === "noMention") return toBuffer();
    const ev = fromDecision(c.userName, d, Date.now());
    if (ev) record(ev);
    const line = describeDecision(c.userName, d);
    if (line) log.info(line);
    if ("say" in d && d.say) send(ch, d.say);

    const fail = (e: unknown): void => log.erro(`Erro ao responder: ${e instanceof Error ? e.message : String(e)}`);
    const answer = (a: AcceptedDecision, approvedRequest = false): void => {
      const t0 = Date.now();
      pipeline
        .respond(m, a, Date.now)
        .then((o) => {
          log.info(describeOutcome(c.userName, a.action, o, Date.now() - t0));
          record(fromOutcome({ user: c.userName, action: a.action, persona: a.personaId }, o, Date.now(), approvedRequest));
          if (o.say) send(ch, o.say);
        })
        .catch(fail);
    };

    if (d.kind === "accepted") answer(d);
    if (d.kind === "held" && d.review) {
      pipeline
        .reviewRequest(m, d, Date.now)
        .then((r) => {
          const what = { approved: "aprovado", rejected: "rejeitado", expired: "expirou", shutdown: "bot encerrado" }[r.decision];
          log.info(`${c.userName} → ${d.action}: pedido segurado ${what}${r.say ? ", recusa enviada" : ""}.`);
          if (r.say) send(ch, r.say);
          const held = fromHeldDecision({ user: c.userName, action: d.action, persona: d.personaId }, r.decision, Date.now());
          if (held) record(held);
          if (!r.next) return;
          if (r.next.kind === "accepted") return answer(r.next, true);
          const ev2 = fromDecision(c.userName, r.next, Date.now());
          if (ev2) record(ev2);
          const line2 = describeDecision(c.userName, r.next);
          if (line2) log.info(line2);
          if ("say" in r.next && r.next.say) send(ch, r.next.say);
        })
        .catch(fail);
    }
  });

  chat.connect();
  return chat;
}
