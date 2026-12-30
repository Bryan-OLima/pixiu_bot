// Partes comuns das páginas: chamadas à API, cabeçalho, avatar e modal "Encerrar bot".
"use strict";

const $ = (sel, root = document) => root.querySelector(sel);

/** Escapa texto para HTML (o texto do chat nunca vira HTML). */
function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

async function api(path, opts = {}) {
  const res = await fetch(path, {
    ...opts,
    headers: { "content-type": "application/json", ...(opts.headers || {}) },
    credentials: "same-origin",
  });
  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (res.status === 401 && body && (body.error === "no_session" || body.error === "session_expired")) {
    location.href = "/login" + (body.error === "session_expired" ? "?expirou=1" : "");
    throw new Error("sem sessão");
  }
  return { ok: res.ok, status: res.status, body };
}

/** Avatar do streamer (web/assets/avatar.png) dentro da moldura; sem o arquivo, fica o "P". */
function avatar(el) {
  const img = new Image();
  img.alt = "";
  img.onload = () => el.replaceChildren(img);
  img.src = "/assets/avatar.png";
}

function fmtUptime(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return `${String(h).padStart(2, "0")}h ${String(m).padStart(2, "0")}m`;
}

/** Id da sessão (AAAA-MM-DD_HHMMSS) para "DD/MM/AAAA HH:MM". */
function fmtSession(id) {
  const m = /^(\d{4})-(\d{2})-(\d{2})_(\d{2})(\d{2})/.exec(id);
  return m ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}` : id;
}

/** Preenche o cabeçalho com o status (de /api/status ou do tempo real). */
function renderHeader(s) {
  const chips = [`<span class="chip">Canal: ${esc(s.channel)}</span>`];
  // Conexões: verde (ok), amarelo (falhou) e vermelho (pausa, cota ou queda), com o motivo no lugar do "OK".
  for (const [k, v] of Object.entries(s.chips)) {
    const title = v.detail ? ` title="${esc(v.detail)}"` : "";
    chips.push(`<span class="chip conn ${esc(v.state)}"${title}>${esc(k[0].toUpperCase() + k.slice(1))}: ${esc(v.label)}</span>`);
  }
  chips.push(`<span class="chip">Uptime: ${fmtUptime(s.uptimeSec)}</span>`);
  if (s.url) chips.push(`<span class="chip">${esc(s.url)}</span>`);
  const c = $("#chips");
  if (c) c.innerHTML = chips.join("");
  for (const el of document.querySelectorAll("[data-alerts-count]")) el.textContent = String(s.alertsPending);
  renderReport(s.report);
  const sl = $("#sessionLabel");
  if (sl && s.currentSession) sl.textContent = fmtSession(s.currentSession);
  return s;
}

/** Consulta /api/status (reserva do tempo real). Devolve o status (ou null). */
async function refreshHeader() {
  const r = await api("/api/status");
  return r.ok ? renderHeader(r.body) : null;
}

/** Modal genérico: fecha com clique fora, Esc e botão da barra. */
function openModal(html, onReady) {
  const ov = document.createElement("div");
  ov.className = "overlay";
  ov.innerHTML = `<div class="win modal" role="dialog" aria-modal="true">${html}</div>`;
  const close = () => {
    ov.remove();
    document.removeEventListener("keydown", onKey);
  };
  const onKey = (e) => {
    if (e.key === "Escape") close();
  };
  ov.addEventListener("click", (e) => {
    if (e.target === ov) close();
  });
  document.addEventListener("keydown", onKey);
  document.body.appendChild(ov);
  for (const b of ov.querySelectorAll("[data-close]")) b.addEventListener("click", close);
  if (onReady) onReady(ov, close);
  return close;
}

function confirmShutdown() {
  openModal(
    `<div class="bar">ENCERRAR BOT <button data-close aria-label="Fechar">×</button></div>
     <div class="body">
       <p>O bot vai gravar tudo e fechar.<br>Ele NÃO reinicia sozinho. Para voltar, será preciso iniciá-lo no PC.</p>
       <div class="foot">
         <button class="btn btn-ghost" data-close id="cancel">Cancelar</button>
         <button class="btn btn-danger" id="doShutdown">Encerrar bot</button>
       </div>
     </div>`,
    (ov) => {
      $("#cancel", ov).focus(); // Enter acidental não encerra
      $("#doShutdown", ov).addEventListener("click", async () => {
        await api("/api/shutdown", { method: "POST", body: "{}" }).catch(() => {});
        document.body.innerHTML = `<div class="win login"><div class="bar">pixiu_bot</div><div class="body"><h2>Bot fora do ar</h2><p>O bot foi encerrado. Para voltar, inicie-o no PC.</p></div></div>`;
      });
    },
  );
}

// ---------- Enviar relatório (FRONTEND_BOT.md, seção 3.4.1) ----------
let reportSending = false;

/** Botão ativo só com o repositório configurado; sem ele, desativado com o aviso no hover. */
function renderReport(r) {
  const b = $("#reportBtn");
  if (!b || reportSending || !r) return;
  b.disabled = !r.configured || r.busy;
  b.title = r.configured ? "Envia data/stats/ para o repositório privado de relatórios" : r.reason || "repositório de relatórios não configurado";
}

/**
 * Aviso na área de avisos da página (a mesma da faixa de conexão). Sucesso some sozinho; erro fica até fechar.
 * `items` (opcional) vira uma lista abaixo do texto (ex.: campos recusados ao salvar uma configuração).
 */
function notice(kind, text, items = []) {
  const box = $("#notices");
  if (!box) return;
  const el = document.createElement("div");
  el.className = `banner dot ${kind} notice`;
  const list = items.length ? `<ul class="notice-list">${items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>` : "";
  el.innerHTML = `<span>${esc(text)}${list}</span><button class="notice-x" aria-label="Fechar">×</button>`;
  el.querySelector("button").addEventListener("click", () => el.remove());
  box.prepend(el);
  if (kind === "ok") setTimeout(() => el.remove(), 8000);
}

async function sendReport() {
  const b = $("#reportBtn");
  reportSending = true;
  b.disabled = true;
  b.innerHTML = 'Enviando...<span class="pbar"><i></i></span>';
  try {
    const r = await api("/api/report", { method: "POST", body: "{}" });
    if (r.ok) {
      const at = new Date(r.body.sentAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
      notice("ok", `Relatório enviado às ${at}.`);
    } else if (r.status === 409) {
      notice("warn", "Já há um envio de relatório em andamento.");
    } else {
      notice("err", `Falha ao enviar o relatório: ${(r.body && r.body.detail) || "erro desconhecido"}. Veja o terminal do bot.`);
    }
  } catch {
    notice("err", "Falha ao enviar o relatório: sem conexão com o bot.");
  } finally {
    reportSending = false;
    b.textContent = "Enviar relatório";
    b.disabled = false;
    refreshHeader().catch(() => {});
  }
}

function initHeader() {
  const rb = $("#reportBtn");
  if (rb) rb.addEventListener("click", sendReport);
  for (const el of document.querySelectorAll(".avatar")) avatar(el);
  const b = $("#shutdownBtn");
  if (b) b.addEventListener("click", confirmShutdown);
  refreshHeader().catch(() => {});
  // Tempo real: o servidor avisa na hora quando um chip ou o número de alertas muda.
  const es = new EventSource("/api/status/stream");
  es.addEventListener("status", (e) => renderHeader(JSON.parse(e.data)));
  setInterval(() => {
    if (!document.hidden) refreshHeader().catch(() => {});
  }, 5000);
}
