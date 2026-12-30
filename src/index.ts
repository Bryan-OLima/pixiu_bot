// Ponto de entrada do Pixiu_bot.
import { AiRouter } from "./ai/router.js";
import { UsageTracker } from "./ai/usage.js";
import { getAuthProvider } from "./bot/auth.js";
import { ChatBuffer } from "./bot/buffer.js";
import { connectChat } from "./bot/chat.js";
import { HelixInfo } from "./bot/helix.js";
import type { Config } from "./config/types.js";
import { startConsole } from "./console.js";
import { ModerationLog } from "./moderation/log.js";
import { ReviewQueue } from "./moderation/queue.js";
import { Session } from "./session.js";
import { STATS_DIR, StatsLog } from "./stats/log.js";
import { mountStats } from "./web/stats.js";
import { ReportSender } from "./report/report.js";
import { mountReport } from "./web/report.js";
import { mountSettings } from "./web/settings.js";
import { mountOptout } from "./web/optout.js";
import { actionsSection } from "./web/sections/actions.js";
import { personasSection } from "./web/sections/personas.js";
import { messagesSection } from "./web/sections/messages.js";
import { limitsSection } from "./web/sections/limits.js";
import { commandsSection } from "./web/sections/commands.js";
import { LoginLimiter, SessionStore, isValidHashFormat } from "./web/auth.js";
import { AlertsHub } from "./web/alerts.js";
import { createApp, privateIPv4s, startServer } from "./web/server.js";
import { OptOutStore } from "./bot/optout.js";
import { Pipeline } from "./bot/pipeline.js";
import { ConfigError, ConfigStore } from "./config/store.js";
import { loadEnvFile, secretValues, validateEnv } from "./env.js";
import { logger } from "./logger.js";
import { paths } from "./paths.js";

/** Marco atual do projeto: define quais variáveis do .env são obrigatórias. */
const MILESTONE = 6;
/** Erro fatal de configuração ao iniciar: o supervisor não reinicia (scripts/supervisor.mjs). */
const EXIT_CONFIG_ERROR = 2;
/** Fecha a conexão com o chat no encerramento (troca quando o chat conecta). */
let stopChat: () => void = () => {};

function fatal(lines: string[]): never {
  for (const l of lines) logger.erro(l);
  logger.erro("O bot não pode subir com a configuração assim. Corrija e rode de novo.");
  process.exit(EXIT_CONFIG_ERROR);
}

async function main(): Promise<void> {
  const found = loadEnvFile();
  logger.setSecrets(secretValues(process.env));
  if (!found) logger.aviso("Arquivo .env não encontrado na raiz do projeto. Copie o .env.example para .env e preencha.");

  const { env, errors, warnings } = validateEnv(process.env, MILESTONE);
  for (const w of warnings) logger.aviso(w);
  if (!env) fatal(errors);
  logger.setLevel(env.logLevel);
  if (!isValidHashFormat(env.dashboardPasswordHash ?? "")) {
    fatal(["DASHBOARD_PASSWORD_HASH não está no formato esperado. Rode npm run set-password para definir a senha."]);
  }
  logger.info(`.env ok. Canal: ${env.twitchChannel}. Porta: ${env.port}.`);

  let store: ConfigStore;
  try {
    store = new ConfigStore(paths.config, logger);
  } catch (e) {
    if (e instanceof ConfigError) fatal(e.problems);
    throw e;
  }
  const cfg = store.config;
  const removed = logger.cleanup(cfg.settings.retention.logsDays);
  if (removed > 0) logger.info(`${removed} arquivo(s) de log antigo(s) apagado(s).`);
  logger.info(
    `config/ ok: ${Object.keys(cfg.actions).length} ações, ${cfg.personas.personas.length} personas (padrão: ${cfg.personas.default}).`,
  );

  // Sessão e registro de moderação (fica só no PC; guarda texto de propósito, como prova).
  const session = Session.open(Date.now(), cfg.settings.session.resumeWindowMin);
  session.startHeartbeat();
  logger.info(`Sessão ${session.id}${session.resumed ? " (continuando depois de uma queda)" : ""}.`);
  const stats = new StatsLog(session.id);
  if (session.resumed) stats.append({ ts: new Date().toISOString(), type: "restart" });
  const moderation = new ModerationLog(session.id);
  const orphans = moderation.expireOrphans();
  if (orphans > 0) logger.info(`${orphans} item(ns) da fila da sessão anterior marcado(s) como expirado(s).`);
  const oldMod = moderation.cleanup(cfg.settings.retention.moderationDays);
  if (oldMod > 0) logger.info(`${oldMod} registro(s) de moderação antigo(s) apagado(s).`);

  // Fila de aprovação: até a página /alerts (marco 5), decide-se pelos comandos do terminal.
  const queue = new ReviewQueue(
    moderation,
    () => store.config.settings.queue,
    (event, item, decision) => {
      if (event === "added") logger.aviso(`Fila: item ${item.n} aguardando (${item.kind === "request" ? "pedido" : "resposta"}, ${item.category}). Decida em /alerts ou no terminal ("fila", "aprovar ${item.n}", "rejeitar ${item.n}").`);
      else if (decision === "expired") logger.info(`Fila: item ${item.n} expirou.`);
    },
  );
  startConsole(queue);

  const stop = (): void => {
    const left = queue.shutdown();
    if (left > 0) logger.info(`${left} item(ns) da fila marcado(s) como expirado(s), sem mensagem no chat.`);
    stopChat();
    session.close();
    store.close();
    logger.info("Bot encerrado.");
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);

  store.watch();
  logger.info("Observando config/: alterações valem sem reiniciar. Ctrl+C para sair.");

  const auth = await getAuthProvider(env, cfg.settings.twitch.botUsername, logger);
  logger.info(`Twitch: autenticado como ${auth.userName}.`);

  const { provider } = auth;
  const optout = new OptOutStore();
  if (optout.size > 0) logger.info(`Opt-out: ${optout.size} usuário(s) na lista.`);

  // Buffer: guarda o maior historySize entre as ações; acompanha a recarga do config/.
  const bufferArgs = (c: Config): [number, number, number] => [
    Math.max(1, ...Object.values(c.actions).map((a) => a.historySize)),
    c.settings.text.bufferMessageMaxChars,
    c.settings.text.replyContextChars,
  ];
  const buffer = new ChatBuffer(...bufferArgs(cfg));
  store.onReload((c) => buffer.configure(...bufferArgs(c)));

  const usage = new UsageTracker();
  const router = new AiRouter({
    getLimits: () => store.config.limits,
    usage,
    keys: { gemini: env.geminiApiKey, groq: env.groqApiKey },
  });
  for (const s of router.status(Date.now())) logger.info(`IA: ${s.id} usou ${s.used} de ${s.cap} hoje.`);

  const helix = HelixInfo.fromProvider(provider, env.twitchClientId, auth.userId, env.twitchChannel, logger);
  helix.start(() => store.config.settings.helix.pollIntervalMin);

  // O pipeline lê store.config a cada mensagem: alterações em config/ valem na hora.
  const pipeline = new Pipeline({ getConfig: () => store.config, optout, buffer, router, getStream: () => helix.current, moderation, queue });
  const chat = connectChat({ provider, channel: env.twitchChannel, botUsername: cfg.settings.twitch.botUsername, pipeline, buffer, optout, log: logger, record: (l) => stats.append(l) });
  // Chip da Twitch: verde conectado, vermelho quando a conexão cai ou a autenticação falha.
  let twitch: { up: boolean; detail: string | null } = { up: false, detail: "Conectando ao chat..." };
  const hhmm = (): string => new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  chat.onConnect(() => (twitch = { up: true, detail: null }));
  chat.onDisconnect((manually) => {
    if (!manually) twitch = { up: false, detail: "Conexão caiu às " + hhmm() + ". Reconectando..." };
  });
  chat.onAuthenticationFailure(() => (twitch = { up: false, detail: "Falha de autenticação às " + hhmm() + "." }));
  stopChat = () => {
    helix.stop();
    chat.quit();
  };

  // Servidor web: dashboard, /alerts e API, na rede local. Sobe depois da autorização da Twitch (que usa a mesma porta).
  const startedAt = Date.now();
  const ips = privateIPv4s();
  const alerts = new AlertsHub({
    queue,
    moderation,
    getSettings: () => ({
      queueMax: store.config.settings.queue.maxItems,
      reviewTimeoutMs: store.config.settings.queue.decisionTimeoutMs,
      level1SoundMuteMin: store.config.settings.alerts.level1SoundMuteMin,
    }),
    log: logger,
  });
  const report = new ReportSender({ statsDir: STATS_DIR, repoPath: env.reportsRepoPath, codeRoot: paths.root, optoutNames: () => optout.names(), log: logger });
  const reportProblem = report.problem();
  logger.info(reportProblem ? `Relatório: botão desativado (${reportProblem}).` : "Relatório: repositório de relatórios encontrado.");
  const app = createApp({
    extend: (api) => {
      alerts.mount(api);
      mountReport(api, report);
      mountStats(api, { dir: STATS_DIR, currentSession: session.id, getConfig: () => store.config, usage, optoutNames: () => optout.names() });
      mountOptout(api, optout);
      // Seções da página Configurações: cada etapa do marco 8 liga a sua.
      mountSettings(api, { dir: paths.config, store, sections: { actions: actionsSection, personas: personasSection, messages: messagesSection, limits: limitsSection, "commands-text": commandsSection("texto"), "commands-ai": commandsSection("acao") } });
    },
    webDir: paths.web,
    sessions: new SessionStore(),
    limiter: new LoginLimiter(),
    getPasswordHash: () => process.env.DASHBOARD_PASSWORD_HASH ?? "",
    getStatus: () => ({
      bot: cfg.settings.twitch.botUsername,
      channel: env.twitchChannel,
      uptimeSec: Math.floor((Date.now() - startedAt) / 1000),
      url: ips[0] ? `http://${ips[0]}:${env.port}` : null,
      chips: {
        twitch: twitch.up ? { state: "ok", label: "OK", detail: null } : { state: "down", label: "caiu", detail: twitch.detail },
        ...Object.fromEntries(router.health(Date.now()).map((h) => [h.id, { state: h.state, label: h.label, detail: h.detail }])),
      },
      alertsPending: queue.size,
      currentSession: session.id,
      report: report.status(),
    }),
    onShutdown: () => {
      logger.info("Encerrar bot: pedido pela dashboard.");
      stop();
    },
    log: logger,
  });
  try {
    const server = await startServer(app, env.port);
    const closeChat = stopChat;
    stopChat = () => {
      alerts.close();
      server.close();
      closeChat();
    };
    logger.info(`Dashboard: ${[`http://localhost:${env.port}`, ...ips.map((ip) => `http://${ip}:${env.port}`)].join("  |  ")}`);
  } catch (e) {
    logger.erro(`Não consegui abrir a porta ${env.port} (${e instanceof Error ? e.message : String(e)}). O bot segue sem a dashboard.`);
  }
}

main().catch((e: unknown) => {
  logger.erro(`Erro inesperado: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});
