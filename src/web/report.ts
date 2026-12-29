// Rota do botão "Enviar relatório" (API_BOT.md, "POST /api/report"). Síncrona: espera o fim do envio.
import type { Router } from "express";
import type { ReportSender } from "../report/report.js";
import { apiError } from "./server.js";

export function mountReport(api: Router, sender: ReportSender): void {
  api.post("/report", async (_req, res) => {
    const r = await sender.send();
    if (r.ok) return res.json({ ok: true, sentAt: r.sentAt, committed: r.committed });
    if (r.error === "report_busy") return apiError(res, 409, "report_busy", "Já há um envio em andamento.");
    if (r.error === "report_not_configured") return apiError(res, 503, "report_not_configured", "Repositório de relatórios não configurado.", { detail: r.detail ?? null });
    return apiError(res, 500, "report_failed", "Falha ao enviar. Veja o terminal do bot.", { detail: r.detail ?? null });
  });
}
