// Opt-out pela página Configurações (marco 8, etapa 6; API_BOT.md, seção 6.1).
// data/optout.json nunca sai do PC: estas rotas só existem no servidor da rede local.
import type { Router } from "express";
import type { OptOutStore } from "../bot/optout.js";
import { apiError } from "./server.js";

export function mountOptout(api: Router, optout: OptOutStore): void {
  api.get("/optout", (_req, res) => {
    res.json({ users: optout.list() });
  });
  api.delete("/optout/:id", (req, res) => {
    if (!optout.remove(req.params.id)) return apiError(res, 404, "not_found", "Pessoa não está na lista.");
    res.json({ ok: true });
  });
}
