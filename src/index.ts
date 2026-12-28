// Ponto de entrada do Pixiu_bot.
import { loadEnvFile, secretValues, validateEnv } from "./env.js";
import { logger } from "./logger.js";

/** Marco atual do projeto: define quais variáveis do .env são obrigatórias. */
const MILESTONE = 1;
/** Erro fatal de configuração ao iniciar: o supervisor não reinicia (scripts/supervisor.mjs). */
export const EXIT_CONFIG_ERROR = 2;

function main(): void {
  const found = loadEnvFile();
  logger.setSecrets(secretValues(process.env));
  if (!found) logger.aviso("Arquivo .env não encontrado na raiz do projeto. Copie o .env.example para .env e preencha.");

  const { env, errors, warnings } = validateEnv(process.env, MILESTONE);
  for (const w of warnings) logger.aviso(w);
  if (!env) {
    for (const e of errors) logger.erro(e);
    logger.erro("O bot não pode subir com o .env assim. Corrija e rode de novo.");
    process.exit(EXIT_CONFIG_ERROR);
  }
  logger.setLevel(env.logLevel);
  logger.info(`.env ok. Canal: ${env.twitchChannel}. Porta: ${env.port}.`);
}

main();
