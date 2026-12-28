// Ponto de entrada do Pixiu_bot.
import { getAuthProvider } from "./bot/auth.js";
import { connectChat } from "./bot/chat.js";
import { OptOutStore } from "./bot/optout.js";
import { Pipeline } from "./bot/pipeline.js";
import { ConfigError, ConfigStore } from "./config/store.js";
import { loadEnvFile, secretValues, validateEnv } from "./env.js";
import { logger } from "./logger.js";
import { paths } from "./paths.js";

/** Marco atual do projeto: define quais variáveis do .env são obrigatórias. */
const MILESTONE = 1;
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

  const stop = (): void => {
    stopChat();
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
  // O pipeline lê store.config a cada mensagem: alterações em config/ valem na hora.
  const pipeline = new Pipeline(() => store.config, optout);
  const chat = connectChat(provider, env.twitchChannel, cfg.settings.twitch.botUsername, pipeline, logger);
  stopChat = () => chat.quit();
}

main().catch((e: unknown) => {
  logger.erro(`Erro inesperado: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});
