// Autorização da conta do bot na Twitch (OAuth, "authorization code").
// Fluxo: /auth/start → página da Twitch → /auth/callback → troca do código pelos tokens.
// O bot nunca vê a senha da conta. Código, tokens e segredo nunca vão para o log.
import crypto from "node:crypto";
import type { Server } from "node:http";
import express from "express";
import { RefreshingAuthProvider, exchangeCode, getTokenInfo } from "@twurple/auth";
import type { Env } from "../env.js";
import type { Logger } from "../logger.js";
import { readTokens, writeTokens, type StoredTokens } from "./tokens.js";

export const SCOPES = ["chat:read", "chat:edit"];
export const CALLBACK_PATH = "/auth/callback";
export const START_PATH = "/auth/start";

export function redirectUri(port: number): string {
  return `http://localhost:${port}${CALLBACK_PATH}`;
}

/** URL da página de autorização da Twitch. `force_verify` obriga a Twitch a mostrar a tela, mesmo já autorizado. */
export function buildAuthorizeUrl(clientId: string, port: number, state: string): string {
  const u = new URL("https://id.twitch.tv/oauth2/authorize");
  u.searchParams.set("client_id", clientId);
  u.searchParams.set("redirect_uri", redirectUri(port));
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", SCOPES.join(" "));
  u.searchParams.set("state", state);
  u.searchParams.set("force_verify", "true");
  return u.toString();
}

/** Confere se a conta autorizada é a esperada (sem diferenciar maiúsculas). */
export function isExpectedAccount(authorized: string | null, expected: string): boolean {
  return !!authorized && authorized.toLowerCase() === expected.toLowerCase();
}

/** Comparação de `state` em tempo constante. */
export function stateMatches(received: unknown, expected: string): boolean {
  if (typeof received !== "string" || received.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(received), Buffer.from(expected));
}

const page = (title: string, body: string): string =>
  `<!DOCTYPE html><html lang="pt-BR"><meta charset="utf-8"><title>${title}</title>` +
  `<body style="font-family:system-ui;max-width:36rem;margin:4rem auto;line-height:1.5"><h1>${title}</h1>${body}</body></html>`;

/**
 * Sobe um servidor local só para a autorização e espera ela terminar.
 * Resolve com os tokens gravados. O servidor é fechado no fim.
 */
export function runAuthorizationFlow(env: Env, botUsername: string, log: Logger): Promise<StoredTokens> {
  return new Promise((resolve, reject) => {
    const app = express();
    let state = crypto.randomBytes(24).toString("hex");
    let server: Server | null = null;

    app.get(START_PATH, (_req, res) => {
      state = crypto.randomBytes(24).toString("hex");
      res.redirect(buildAuthorizeUrl(env.twitchClientId, env.port, state));
    });

    app.get(CALLBACK_PATH, async (req, res) => {
      const { code, error } = req.query;
      if (!stateMatches(req.query.state, state)) {
        log.aviso("Autorização recusada: código de verificação (state) inválido. Abra o link de novo.");
        res.status(400).send(page("Link expirado", `<p>Abra de novo <a href="${START_PATH}">${START_PATH}</a>.</p>`));
        return;
      }
      if (error || typeof code !== "string") {
        log.aviso("A autorização foi cancelada na página da Twitch.");
        res.status(400).send(page("Autorização cancelada", `<p>Para tentar de novo, abra <a href="${START_PATH}">${START_PATH}</a>.</p>`));
        return;
      }
      try {
        const token = await exchangeCode(env.twitchClientId, env.twitchClientSecret, code, redirectUri(env.port));
        const info = await getTokenInfo(token.accessToken, env.twitchClientId);
        if (!isExpectedAccount(info.userName, botUsername)) {
          log.erro(`A conta autorizada não é a ${botUsername}. Tokens descartados. Use uma janela anônima e entre com a ${botUsername}.`);
          res
            .status(403)
            .send(
              page(
                "Conta errada",
                `<p>Você autorizou a conta <b>${info.userName ?? "?"}</b>, mas o bot precisa da <b>${botUsername}</b>.</p>` +
                  `<p>Abra uma <b>janela anônima</b>, entre com a ${botUsername} e acesse <code>http://localhost:${env.port}${START_PATH}</code>.</p>`,
              ),
            );
          return;
        }
        const stored: StoredTokens = { userId: info.userId!, userName: info.userName!, token };
        writeTokens(stored);
        log.info(`Conta ${info.userName} autorizada. Tokens gravados em data/auth/.`);
        res.send(page("Autorizado!", `<p>A conta <b>${info.userName}</b> está autorizada. Pode fechar esta janela.</p>`));
        server?.close();
        resolve(stored);
      } catch {
        log.erro("Falha ao trocar o código pelos tokens. Confira TWITCH_CLIENT_ID, TWITCH_CLIENT_SECRET e o redirect cadastrado no app.");
        res.status(500).send(page("Falhou", `<p>Veja o terminal do bot e tente de novo em <a href="${START_PATH}">${START_PATH}</a>.</p>`));
      }
    });

    server = app.listen(env.port, () => {
      log.info("Autorização da Twitch necessária.");
      log.info(`1) Abra uma JANELA ANÔNIMA no navegador e entre na Twitch com a conta ${botUsername}.`);
      log.info(`2) Nessa janela, acesse: http://localhost:${env.port}${START_PATH}`);
      log.info("3) Clique em \"Autorizar\". Depois, volte aqui.");
    });
    server.on("error", (e: NodeJS.ErrnoException) => {
      if (e.code === "EADDRINUSE") log.erro(`A porta ${env.port} já está em uso. Feche o outro programa ou mude PORT no .env (e o redirect no app da Twitch).`);
      reject(e);
    });
  });
}

/**
 * Devolve um provedor de autenticação que renova o token sozinho e grava cada renovação.
 * Se não houver tokens (ou forem de outra conta), roda a autorização antes.
 */
export async function getAuthProvider(env: Env, botUsername: string, log: Logger): Promise<{ provider: RefreshingAuthProvider; userName: string; userId: string }> {
  let stored = readTokens();
  if (stored && !isExpectedAccount(stored.userName, botUsername)) {
    log.aviso(`Os tokens salvos são da conta ${stored.userName}, não da ${botUsername}. Vou pedir a autorização de novo.`);
    stored = null;
  }
  if (!stored) stored = await runAuthorizationFlow(env, botUsername, log);

  const provider = new RefreshingAuthProvider({ clientId: env.twitchClientId, clientSecret: env.twitchClientSecret });
  const current = stored;
  provider.onRefresh((_userId, token) => {
    writeTokens({ ...current, token });
    log.debug("Token da Twitch renovado.");
  });
  provider.onRefreshFailure(() => {
    log.erro("Não consegui renovar o token da Twitch. Apague data/auth/tokens.json e rode o bot de novo para autorizar.");
  });
  const userId = await provider.addUserForToken(stored.token, ["chat"]);
  return { provider, userName: stored.userName, userId };
}
