// Dashboard (FRONTEND_BOT.md, seção 3; API_BOT.md, seção 4). Consulta a API a cada 5 s com a aba visível.
"use strict";

const COLORS = { providers: ["#f5c04a", "#e0662c"], donut: ["#f7d468", "#f0a83c", "#e2782e", "#c9502a", "#9c3324"] };
let selected = null; // id da sessão escolhida; null = a atual
let currentId = null;

// ---------- formatos ----------
const nf = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
function k(n) {
  if (n >= 1_000_000) return `${nf.format(n / 1_000_000)}M`;
  if (n >= 1000) return `${nf.format(n / 1000)}k`;
  return String(n);
}
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const pct = (a, b) => (b > 0 ? Math.round((a * 100) / b) : 0);
const hhmm = (iso) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const ms = (n) => (n === null || n === undefined ? "-" : `${n} ms`);

/** Barra segmentada (pixel): `value` de `max`. */
function seg(value, max, color = "var(--amber)") {
  const w = max > 0 ? Math.min(100, (value * 100) / max) : 0;
  return `<div class="seg" title="${value}"><i style="width:${w}%;--c:${color}"></i></div>`;
}

// ---------- cartões ----------
function renderRequests(s) {
  const r = s.requests;
  $("#reqTotal").textContent = String(r.total);
  $("#reqSub").textContent = `${r.ok} OK · ${r.cooldown} Cooldown · ${r.denied} Negados · ${r.modQuota} Mod/Cota`;
}

function quotaTitle(q) {
  const id = q.id.toUpperCase();
  if (q.role === "fallback") return `ORÇAMENTO ${id} (FALLBACK)`;
  const variant = q.model.replace(/^[a-z]+-[\d.]+-/i, "").toUpperCase();
  return `COTA ${id}${variant && variant !== q.model.toUpperCase() ? ` (${variant})` : ""}`;
}

function renderQuota(quota, stats) {
  quota.providers.slice(0, 2).forEach((q, i) => {
    const p = stats?.providers?.[q.id];
    $(`#q${i}Title`).textContent = quotaTitle(q);
    $(`#q${i}Big`).textContent = `${k(q.used)} / ${k(q.limit)} ${q.unit}`;
    const bar = $(`#q${i}Bar`);
    bar.style.width = `${Math.min(100, pct(q.used, q.limit))}%`;
    bar.style.setProperty("--c", COLORS.providers[i] || "var(--amber)");
    $(`#q${i}Pct`).textContent = `${pct(q.used, q.limit)}%`;
    const reset = q.resetsAt ? ` · zera às ${hhmm(q.resetsAt)}` : " · janela de 24 h";
    $(`#q${i}Bar`).parentElement.title = `Teto usado pelo bot: ${q.cap} (${pct(q.cap, q.limit)}%)${reset}`;
    if (!p) return void ($(`#q${i}Sub`).textContent = "");
    if (q.role === "fallback") {
      const errs = [p.errors["429"] && `${p.errors["429"]}× 429`, p.errors.timeout && `${p.errors.timeout}× timeout`].filter(Boolean).join(" · ");
      $(`#q${i}Sub`).textContent = `Sessão: ${p.fallbacks} fallbacks${errs ? ` (${errs})` : ""} · ${ms(p.avgLatencyMs)}`;
    } else {
      $(`#q${i}Sub`).textContent = `Nesta sessão: ${p.calls} chamadas · ${ms(p.avgLatencyMs)}`;
    }
  });
}

function renderTokens(s) {
  $("#tokBig").textContent = `${k(s.tokens.in)} in / ${k(s.tokens.out)} out`;
  const parts = Object.entries(s.tokens.inByProvider).map(([id, n]) => `${cap(id)}: ${k(n)}`);
  $("#tokSub").textContent = [...parts, "sem texto salvo"].join(" · ");
}

function renderTimeline(s, ids) {
  $("#timeLegend").innerHTML = ids.map((id, i) => `<span><i style="background:${COLORS.providers[i]}"></i>${i === 0 ? cap(id) : `Fallback ${cap(id)}`}</span>`).join("");
  const max = Math.max(1, ...s.timeline.map((b) => ids.reduce((t, id) => t + (b[id] || 0), 0)));
  const every = Math.ceil(s.timeline.length / 10); // até ~10 rótulos no eixo
  $("#timeline").innerHTML = s.timeline
    .map((b, n) => {
      const parts = ids.map((id, i) => ({ id, v: b[id] || 0, c: COLORS.providers[i] }));
      const tip = `${hhmm(b.start)}: ${parts.map((p) => `${cap(p.id)} ${p.v}`).join(", ")}`;
      const stack = parts
        .filter((p) => p.v > 0)
        .reverse() // o principal fica embaixo
        .map((p) => `<i style="height:${(p.v * 100) / max}%;background:${p.c}"></i>`)
        .join("");
      return `<div class="col" title="${esc(tip)}"><div class="stack">${stack}</div><span>${n % every === 0 ? hhmm(b.start) : ""}</span></div>`;
    })
    .join("");
}

/** Rosca pixelada: desenha pixel a pixel num canvas pequeno, ampliado sem suavizar. */
function drawDonut(items) {
  const cv = $("#donut");
  const ctx = cv.getContext("2d");
  const N = cv.width;
  ctx.clearRect(0, 0, N, N);
  const total = items.reduce((t, a) => t + a.count, 0);
  const c = (N - 1) / 2;
  const outer = N / 2;
  const inner = N / 4.2;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const dx = x - c;
      const dy = y - c;
      const r = Math.hypot(dx, dy);
      if (r > outer || r < inner) continue;
      if (total === 0) {
        ctx.fillStyle = "#4a3424";
      } else {
        // ângulo a partir do topo, no sentido horário
        const a = (Math.atan2(dx, -dy) + 2 * Math.PI) % (2 * Math.PI);
        let acc = 0;
        let idx = items.length - 1;
        for (let i = 0; i < items.length; i++) {
          acc += (items[i].count / total) * 2 * Math.PI;
          if (a < acc) {
            idx = i;
            break;
          }
        }
        ctx.fillStyle = COLORS.donut[Math.min(idx, COLORS.donut.length - 1)];
      }
      ctx.fillRect(x, y, 1, 1);
    }
  }
}

function renderActions(s) {
  // Até 5 fatias; o resto vira "Outros".
  const items = s.actions.slice(0, 4);
  const rest = s.actions.slice(4).reduce((t, a) => t + a.count, 0);
  if (s.actions.length === 5) items.push(s.actions[4]);
  else if (rest > 0) items.push({ id: "outros", count: rest });
  $("#actTotal").textContent = String(s.requests.ok);
  drawDonut(items);
  $("#actLegend").innerHTML = items.length
    ? items.map((a, i) => `<li><i style="background:${COLORS.donut[i]}"></i>${esc(cap(a.id))} — ${a.count}</li>`).join("")
    : '<li class="empty">Nenhuma resposta ainda.</li>';
}

function renderPersonas(s) {
  const total = s.personas.reduce((t, p) => t + p.count, 0);
  $("#perTotal").textContent = String(total);
  $("#personas").innerHTML = s.personas
    .map(
      (p) => `<div class="prow"><div>${esc(p.name)}${p.default ? " <span class=\"muted\">(Padrão)</span>" : ""}</div>
        <div class="meter">${seg(p.count, total)}<span>${p.count} (${pct(p.count, total)}%)</span></div></div>`,
    )
    .join("");
}

function renderTop(s) {
  $("#topUsers").innerHTML = s.topUsers.length
    ? s.topUsers.map((u, i) => `<li><span class="pos">${i === 0 ? "★" : `${i + 1}.`}</span> ${esc(u.user)}<b>${u.count}</b></li>`).join("")
    : '<li class="empty">Ninguém pediu nada ainda.</li>';
  $("#optout").textContent = `Opt-out (!ignorar): ${s.optoutCount} usuário${s.optoutCount === 1 ? "" : "s"} ativo${s.optoutCount === 1 ? "" : "s"} (fora do ranking)`;
}

function renderBlocks(s) {
  const b = s.blocks;
  const q = b.queue;
  const rows = [
    ["Cooldowns", `${b.cooldown.user} usuário · ${b.cooldown.action} ação · ${b.cooldown.global} global`, b.cooldown.total, "var(--amber)"],
    ["Sem permissão e chat parado", `${b.denied.permission} papel negado · ${b.denied.idle} chat parado`, b.denied.total, "#b8864a"],
    ["Entrada barrada (nível 1)", "", b.blockedInput.total, "var(--red)"],
    ["Fila nível 2: rejeitadas, expiradas e cheia", `${q.rejected} rej · ${q.expired} exp · ${q.full} cheia · ${q.approved} aprov`, q.rejected + q.expired + q.full, "var(--red)"],
    ["Saída barrada", `${b.blockedOutput.filter} filtro · ${b.blockedOutput.aiRefused} IA`, b.blockedOutput.total, "var(--red)"],
    ["Cota esgotada ou falha dupla", "", b.quotaError.total, "var(--red)"],
  ];
  const max = Math.max(1, ...rows.map((r) => r[2]));
  $("#blocks").innerHTML = rows
    .map(([label, detail, n, color]) => `<div class="brow"><span>${label}${detail ? ` <span class="muted">(${detail})</span>` : ""}</span>${seg(n, max, color)}<b>${n}</b></div>`)
    .join("");
}

// ---------- sessões ----------
function sessionLabel(s) {
  return `${fmtSession(s.id)}${s.current ? " (Atual)" : ""}`;
}

async function loadSessions() {
  const r = await api("/api/sessions");
  if (!r.ok) return;
  const sel = $("#sessionSelect");
  const keep = selected;
  sel.innerHTML = r.body.sessions.map((s) => `<option value="${esc(s.id)}">${esc(sessionLabel(s))}</option>`).join("");
  currentId = r.body.sessions.find((s) => s.current)?.id ?? null;
  sel.value = keep ?? currentId ?? "";
}

$("#sessionSelect").addEventListener("change", (e) => {
  selected = e.target.value === currentId ? null : e.target.value;
  $("#sessionDot").style.visibility = selected ? "hidden" : "visible";
  refresh().catch(() => {});
});

// ---------- atualização ----------
async function refresh() {
  const q = selected ? `?session=${encodeURIComponent(selected)}` : "";
  const [st, qu] = await Promise.all([api(`/api/stats${q}`), api("/api/quota")]);
  if (!st.ok || !qu.ok) return;
  const s = st.body;
  const ids = qu.body.providers.map((p) => p.id);
  renderRequests(s);
  renderQuota(qu.body, s);
  renderTokens(s);
  renderTimeline(s, ids);
  renderActions(s);
  renderPersonas(s);
  renderTop(s);
  renderBlocks(s);
}

initHeader();
loadSessions().catch(() => {});
refresh().catch(() => {});
setInterval(() => {
  if (!document.hidden) refresh().catch(() => {});
}, 5000);
setInterval(() => {
  if (!document.hidden) loadSessions().catch(() => {});
}, 60_000);
