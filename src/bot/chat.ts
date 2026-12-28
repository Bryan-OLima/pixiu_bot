// Conexão com o chat da Twitch (marco 1: só leitura).
// Regra de privacidade: o texto das mensagens nunca vai para o log.
import type { RefreshingAuthProvider } from "@twurple/auth";
import { ChatClient, type ChatMessage } from "@twurple/chat";
import type { Role } from "../config/types.js";
import type { Logger } from "../logger.js";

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

/** Conecta no chat do canal e registra a chegada das mensagens, sem o texto. */
export function connectChat(provider: RefreshingAuthProvider, channel: string, botUsername: string, log: Logger): ChatClient {
  const chat = new ChatClient({ authProvider: provider, channels: [channel] });
  let received = 0;

  chat.onConnect(() => log.info("Chat: conectado à Twitch."));
  chat.onJoin((ch, user) => {
    if (user.toLowerCase() === botUsername.toLowerCase()) log.info(`Chat: lendo o canal #${ch} (só leitura).`);
  });
  chat.onJoinFailure((ch, reason) => log.erro(`Chat: não entrou em #${ch} (${reason}).`));
  chat.onDisconnect((manually, reason) => {
    if (manually) return;
    log.aviso(`Chat: conexão caiu${reason ? ` (${reason.message})` : ""}. Reconectando...`);
  });
  chat.onAuthenticationFailure((_text, retry) =>
    log.erro(`Chat: falha de autenticação (tentativa ${retry}). Se continuar, apague data/auth/tokens.json e autorize de novo.`),
  );

  // O texto (3º parâmetro) é descartado de propósito.
  chat.onMessage((_ch, _user, _text, msg) => {
    const c = classify(toInfo(msg), botUsername);
    if (c.ignore) return;
    received++;
    log.info(`Mensagem recebida (usuário: ${c.userName}, papel: ${c.role}).`);
    log.debug(`Mensagens recebidas nesta execução: ${received}.`);
  });

  chat.connect();
  return chat;
}
