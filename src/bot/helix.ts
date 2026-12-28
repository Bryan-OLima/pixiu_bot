// Jogo atual e título da live pela API Helix (ARCHITECTURE_BOT.md, seção 7).
// Consulta ao iniciar e a cada N minutos. Se falhar, a linha simplesmente não vai para a IA; nunca trava o bot.
import type { RefreshingAuthProvider } from "@twurple/auth";
import type { Logger } from "../logger.js";

export interface StreamInfo {
  category: string;
  title: string;
}

type Getter = (url: string) => Promise<unknown>;

export class HelixInfo {
  private info: StreamInfo | null = null;
  private broadcasterId: string | null = null;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly get: Getter,
    private readonly channel: string,
    private readonly log: Logger,
  ) {}

  /** Monta o leitor HTTP com o token do bot (renovado pelo Twurple). */
  static fromProvider(provider: RefreshingAuthProvider, clientId: string, botUserId: string, channel: string, log: Logger): HelixInfo {
    const get: Getter = async (url) => {
      const token = await provider.getAccessTokenForUser(botUserId);
      if (!token) throw new Error("sem token");
      const res = await fetch(url, {
        headers: { "client-id": clientId, authorization: `Bearer ${token.accessToken}` },
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    };
    return new HelixInfo(get, channel, log);
  }

  get current(): StreamInfo | null {
    return this.info;
  }

  async refresh(): Promise<void> {
    try {
      if (!this.broadcasterId) {
        const u = (await this.get(`https://api.twitch.tv/helix/users?login=${encodeURIComponent(this.channel)}`)) as { data?: { id: string }[] };
        this.broadcasterId = u.data?.[0]?.id ?? null;
        if (!this.broadcasterId) throw new Error("canal não encontrado");
      }
      const c = (await this.get(`https://api.twitch.tv/helix/channels?broadcaster_id=${this.broadcasterId}`)) as {
        data?: { game_name?: string; title?: string }[];
      };
      const d = c.data?.[0];
      const next = d?.game_name ? { category: d.game_name, title: d.title ?? "" } : null;
      if (JSON.stringify(next) !== JSON.stringify(this.info)) {
        this.log.info(next ? `Live: categoria "${next.category}".` : "Live: sem categoria definida.");
      }
      this.info = next;
    } catch (e) {
      this.log.aviso(`Não consegui ler o jogo atual na Twitch (${e instanceof Error ? e.message : String(e)}). Sigo sem essa linha.`);
    }
  }

  start(intervalMin: () => number): void {
    void this.refresh();
    const loop = (): void => {
      this.timer = setTimeout(() => {
        void this.refresh().finally(loop);
      }, intervalMin() * 60_000);
    };
    loop();
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
  }
}
