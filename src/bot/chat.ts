// Conexão com o chat da Twitch. Marco 2: interpreta e envia só as frases fixas (opt-out e cooldown).
// Regra de privacidade: o texto das mensagens nunca vai para o log.
import type { RefreshingAuthProvider } from "@twurple/auth";
import { ChatClient, type ChatMessage } from "@twurple/chat";
import type { Role } from "../config/types.js";
import type { Logger } from "../logger.js";
import type { Decision, Pipeline } from "./pipeline.js";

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
    case "ignored":
      if (d.reason === "noMention" || d.reason === "optout") return null;
      if (d.reason === "noAction") return `${userName}: marcou o bot sem ação reconhecida (ignorado).`;
      return `${userName} → ${d.action}: sem permissão (ignorado).`;
    case "cooldown":
      return `${userName} → ${d.action}: cooldown (${d.layers.join(", ")}, faltam ${Math.ceil(d.remainingMs / 1000)}s${d.say ? ", frase enviada" : ", em silêncio"}).`;
    case "accepted":
      return `${userName} → ${d.action}/${d.personaId}: aceito (a resposta da IA vem no marco 3).`;
  }
}

/** Conecta no chat do canal, passa cada mensagem pelo pipeline e envia as frases fixas. */
export function connectChat(
  provider: RefreshingAuthProvider,
  channel: string,
  botUsername: string,
  pipeline: Pipeline,
  log: Logger,
): ChatClient {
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
  chat.onMessage((ch, _user, text, msg) => {
    const info = toInfo(msg);
    const c = classify(info, botUsername);
    if (c.ignore) return;
    received++;
    log.debug(`Mensagens recebidas nesta execução: ${received}.`);

    const d = pipeline.handle(
      { userId: msg.userInfo.userId, userName: c.userName, displayName: msg.userInfo.displayName, roles: rolesOf(info), text },
      Date.now(),
    );
    const line = describeDecision(c.userName, d);
    if (line) log.info(line);
    if ("say" in d && d.say) {
      chat.say(ch, d.say).catch((e: unknown) => log.aviso(`Chat: não consegui enviar a frase (${e instanceof Error ? e.message : String(e)}).`));
    }
  });

  chat.connect();
  return chat;
}
