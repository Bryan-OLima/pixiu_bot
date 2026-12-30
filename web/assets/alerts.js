// Página /alerts (FRONTEND_BOT.md, seção 4; API_BOT.md, seção 5).
"use strict";

const CATEGORY = {
  ameacas: "ameaça", automutilacao: "automutilação", dadosPessoais: "dado pessoal", sexual: "sexual", canal: "canal",
  racismo: "discriminação", sexismo: "discriminação", gordofobia: "discriminação", homofobia: "discriminação",
  intolerancia_religiosa: "discriminação", ofensas: "ofensa", xingamentos: "xingamento", provedor: "provedor",
};
const TYPE = {
  auto_input_n1: "entrada barrada", auto_output_n1: "saída barrada", input_n2: "xingamento na entrada",
  review_pending: "na fila", review_approved: "aprovado", review_rejected: "rejeitado", review_expired: "expirado",
  queue_full: "fila cheia", manual: "marcação manual",
};

const state = { pending: new Map(), blocks: [], inputs: [], offset: 0, queueMax: 5, lastPing: Date.now(), online: null }; // null: ainda não conectou nenhuma vez
const serverNow = () => Date.now() + state.offset;

// ---------- som e vibração ----------
let audio = null;
/** Som desligado na página Configurações (guardado neste aparelho). A vibração continua. */
const soundOff = () => localStorage.getItem("pixiu.sound") === "off";
function beep() {
  if (navigator.vibrate) navigator.vibrate(200);
  if (!audio || soundOff()) return;
  // "Moeda" retrô: duas notas de onda quadrada subindo, a segunda some aos poucos.
  const t = audio.currentTime;
  const o = audio.createOscillator();
  const g = audio.createGain();
  o.type = "square";
  o.frequency.setValueAtTime(1047, t); // dó
  o.frequency.setValueAtTime(1568, t + 0.08); // sol
  g.gain.setValueAtTime(0.07, t);
  g.gain.setValueAtTime(0.07, t + 0.08);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
  o.connect(g).connect(audio.destination);
  o.start(t);
  o.stop(t + 0.5);
}
if (soundOff()) $("#soundBar").classList.add("hidden");
$("#soundBtn").addEventListener("click", () => {
  audio = new (window.AudioContext || window.webkitAudioContext)();
  $("#soundBar").classList.add("hidden");
  beep();
});

// ---------- destaque dos termos ----------
const strip = (s) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
/** Escapa o texto e marca os termos (comparação sem acento e sem maiúsculas). */
function highlight(text, terms) {
  const t = String(text ?? "");
  const plain = strip(t);
  const marks = [];
  for (const term of terms || []) {
    const n = strip(term);
    if (!n) continue;
    let i = plain.indexOf(n);
    while (i >= 0) {
      marks.push([i, i + n.length]);
      i = plain.indexOf(n, i + n.length);
    }
  }
  marks.sort((a, b) => a[0] - b[0]);
  let out = "";
  let pos = 0;
  for (const [a, b] of marks) {
    if (a < pos) continue;
    out += esc(t.slice(pos, a)) + "<mark>" + esc(t.slice(a, b)) + "</mark>";
    pos = b;
  }
  return out + esc(t.slice(pos));
}

const hhmm = (iso) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const who = (u) => `<span class="who" data-user="${esc(u)}">@${esc(u)}</span>`;

// ---------- desenho ----------
function renderQueue() {
  const items = [...state.pending.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  $("#qCount").textContent = items.length;
  $("#cQueue").textContent = items.length;
  $("#qMax").textContent = state.queueMax;
  for (const el of document.querySelectorAll("[data-alerts-count]")) el.textContent = String(items.length);
  $("#queue").innerHTML = items.length
    ? items
        .map((i) => {
          const isReq = i.direction === "input";
          const text = isReq ? i.request : i.response;
          return `<div class="card" data-id="${esc(i.id)}">
            <div class="meta">
              <div>${who(i.user)} · ${esc(i.action)} · persona ${esc(i.persona)}${isReq ? '<span class="tag">PEDIDO</span>' : ""} <span class="tag">${esc(CATEGORY[i.category] || i.category)}</span></div>
              <div class="timer" data-exp="${esc(i.expiresAt)}" data-created="${esc(i.createdAt)}"><span class="left">0:00</span><div class="track"><div class="fill"></div></div></div>
            </div>
            ${isReq ? "" : `<div class="muted" style="color:var(--muted);font-size:13px;margin-top:6px">pedido: ${esc(i.request)}</div>`}
            <div class="quote">${highlight(text, i.flagged)}</div>
            <div class="row-actions">
              <button class="btn btn-ok" data-act="approve">[ Aprovar ]</button>
              <button class="btn btn-danger" data-act="reject">[ Rejeitar ]</button>
              <button class="btn btn-ghost" data-act="mark">[ Marcar usuário ]</button>
            </div>
          </div>`;
        })
        .join("")
    : '<div class="empty">Nenhum item aguardando decisão.</div>';
  tick();
}

/** Etiqueta do bloqueio: ENTRADA/SAÍDA (nível 1), IA (recusa do provedor) ou o destino do item da fila. */
const QUEUE_TAG = { review_rejected: "REJEITADO", review_expired: "EXPIROU", queue_full: "FILA CHEIA" };
function blockTag(b) {
  if (b.type === "ai_refused") return '<span class="tag ai">IA</span>';
  if (QUEUE_TAG[b.type]) return `<span class="tag queue">${QUEUE_TAG[b.type]}</span>`;
  return `<span class="tag ${b.direction === "output" ? "out" : ""}">${b.direction === "output" ? "SAÍDA" : "ENTRADA"}</span>`;
}

function renderBlocks() {
  $("#cBlocks").textContent = state.blocks.length;
  $("#blocks").innerHTML = state.blocks.length
    ? state.blocks
        .map(
          (b) => `<div class="row" data-id="${esc(b.id)}">
            <span class="when">${hhmm(b.ts)}</span> · ${who(b.user)} · [${esc(CATEGORY[b.category] || b.category)}]
            ${blockTag(b)}
            <button class="btn btn-ghost" style="float:right;padding:2px 8px;font-size:12px" data-act="mark">Marcar</button>
            <div>${highlight(b.direction === "output" && b.response ? b.response : b.request, b.flagged)}</div>
          </div>`,
        )
        .join("")
    : '<div class="empty">Nenhum bloqueio nesta sessão.</div>';
}

function renderInputs() {
  $("#cInputs").textContent = state.inputs.length;
  $("#inputs").innerHTML = state.inputs.length
    ? state.inputs
        .map(
          (b) => `<div class="row" data-id="${esc(b.id)}">
            <span class="when">${hhmm(b.ts)}</span> · ${who(b.user)}
            <button class="btn btn-ghost" style="float:right;padding:2px 8px;font-size:12px" data-act="mark">Marcar</button>
            <div>${highlight(b.request, b.flagged)}</div>
          </div>`,
        )
        .join("")
    : '<div class="empty">Nada por aqui.</div>';
}

/** Contagem regressiva pelo relógio do servidor. */
function tick() {
  for (const el of document.querySelectorAll(".timer")) {
    const exp = Date.parse(el.dataset.exp);
    const total = exp - Date.parse(el.dataset.created);
    const left = Math.max(0, exp - serverNow());
    const s = Math.ceil(left / 1000);
    el.querySelector(".left").textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    el.querySelector(".fill").style.width = `${total > 0 ? (left / total) * 100 : 0}%`;
    el.classList.toggle("low", left <= 8000);
  }
}
setInterval(tick, 250);

// ---------- dados ----------
async function load() {
  const r = await api("/api/alerts");
  if (!r.ok) return;
  const j = r.body;
  state.offset = Date.parse(j.serverNow) - Date.now();
  state.queueMax = j.limits.queueMax;
  state.pending = new Map(j.pending.map((i) => [i.id, i]));
  state.blocks = j.blocksN1;
  state.inputs = j.inputN2;
  renderQueue();
  renderBlocks();
  renderInputs();
}

/** Faixa de conexão só quando há problema; ao voltar, "Reconectado" por 3 s. Ao vivo: bolinha verde na fila. */
let connTimer = null;
function setOnline(on) {
  const wasOffline = state.online === false;
  state.online = on;
  const c = $("#conn");
  clearTimeout(connTimer);
  $("#liveDot").classList.toggle("off", !on);
  $("#liveDot").title = on ? "Conectado · atualizando ao vivo" : "Sem conexão";
  $("#mtabs").classList.toggle("off", !on);
  if (!on) {
    c.className = "banner dot err";
    c.textContent = "Sem conexão com o bot. Tentando reconectar...";
    return;
  }
  if (!wasOffline) return void c.classList.add("hidden");
  c.className = "banner dot ok";
  c.textContent = "Reconectado";
  connTimer = setTimeout(() => c.classList.add("hidden"), 3000);
}

function connect() {
  const es = new EventSource("/api/alerts/stream");
  const on = (name, fn) => es.addEventListener(name, (e) => fn(JSON.parse(e.data)));
  on("hello", (d) => {
    state.offset = Date.parse(d.serverNow) - Date.now();
    state.lastPing = Date.now();
    setOnline(true);
    load();
  });
  on("ping", () => {
    state.lastPing = Date.now();
    if (!state.online) setOnline(true);
  });
  on("queue.new", (i) => {
    state.pending.set(i.id, i);
    renderQueue();
    beep();
  });
  on("queue.done", (d) => {
    state.pending.delete(d.id);
    renderQueue();
  });
  on("block.new", (b) => {
    state.blocks = [b, ...state.blocks].slice(0, 50);
    renderBlocks();
    if (b.sound) beep();
  });
  on("input.new", (b) => {
    state.inputs = [b, ...state.inputs].slice(0, 50);
    renderInputs();
    beep();
  });
  es.onerror = () => {
    setOnline(false);
    // Sessão perdida: o api() leva para o login. Senão, o navegador reconecta sozinho.
    api("/api/session").catch(() => {});
  };
}
setInterval(() => {
  if (state.online && Date.now() - state.lastPing > 45000) setOnline(false);
}, 5000);

// ---------- ações ----------
async function decide(id, act) {
  const r = await api(`/api/alerts/${encodeURIComponent(id)}/${act}`, { method: "POST", body: "{}" });
  if (r.status === 409) alert("Este item já foi decidido ou expirou.");
  state.pending.delete(id);
  renderQueue();
}

function markUser(id) {
  openModal(
    `<div class="bar">MARCAR USUÁRIO <button data-close aria-label="Fechar">×</button></div>
     <div class="body">
       <p>Só grava um registro para a moderação decidir depois, na Twitch. Ninguém é punido.</p>
       <textarea id="note" rows="3" maxlength="500" placeholder="Observação (opcional)" style="width:100%;background:var(--dark);color:var(--ink);border:2px solid var(--border);font-family:var(--font)"></textarea>
       <div class="foot">
         <button class="btn btn-ghost" data-close>Cancelar</button>
         <button class="btn btn-primary" id="doMark">Marcar</button>
       </div>
     </div>`,
    (ov, close) => {
      $("#note", ov).focus();
      $("#doMark", ov).addEventListener("click", async () => {
        const note = $("#note", ov).value.trim();
        await api(`/api/alerts/${encodeURIComponent(id)}/mark-user`, { method: "POST", body: JSON.stringify(note ? { note } : {}) });
        close();
      });
    },
  );
}

async function showHistory(user) {
  const r = await api(`/api/moderation/user/${encodeURIComponent(user)}`);
  const items = r.ok ? r.body.items : [];
  openModal(
    `<div class="bar">HISTÓRICO DE @${esc(user)} (30 dias) <button data-close aria-label="Fechar">×</button></div>
     <div class="body history" style="max-height:70vh;overflow:auto">
       ${
         items.length
           ? items
               .map(
                 (i) => `<div class="row"><span class="when">${new Date(i.ts).toLocaleString("pt-BR")}</span> · ${esc(TYPE[i.type] || i.type)}${i.category ? ` · ${esc(CATEGORY[i.category] || i.category)}` : ""}
                   ${i.request ? `<div class="quote">${esc(i.request)}</div>` : ""}
                   ${i.response ? `<div class="quote">${esc(i.response)}</div>` : ""}
                   ${i.note ? `<div>obs.: ${esc(i.note)}</div>` : ""}</div>`,
               )
               .join("")
           : '<div class="empty">Nenhuma ocorrência nos últimos 30 dias.</div>'
       }
     </div>`,
  );
}

document.addEventListener("click", (e) => {
  const t = e.target;
  if (!(t instanceof HTMLElement)) return;
  if (t.dataset.user) return showHistory(t.dataset.user);
  const act = t.dataset.act;
  if (!act) return;
  const id = t.closest("[data-id]")?.dataset.id;
  if (!id) return;
  if (act === "mark") return markUser(id);
  t.disabled = true;
  decide(id, act);
});

// Abas do celular
for (const b of document.querySelectorAll("#mtabs button")) {
  b.addEventListener("click", () => {
    for (const x of document.querySelectorAll("#mtabs button")) x.classList.toggle("active", x === b);
    const map = { queue: "#secQueue", blocks: "#secBlocks", inputs: "#secInputs" };
    for (const [k, sel] of Object.entries(map)) $(sel).classList.toggle("show", k === b.dataset.tab);
  });
}

initHeader();
load();
connect();
