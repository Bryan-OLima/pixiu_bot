// Página Configurações (FRONTEND_BOT.md, seção 8; marco 8). Uma página, várias seções.
// Cada seção registra como se desenha e como monta o corpo do Salvar; esta base cuida de
// carregar, salvar e avisar. As seções são ligadas uma por etapa do marco.
"use strict";

/** Seções registradas: nome da rota -> { render(body, data), collect(body) }. */
const SECTIONS = {};

function sectionEl(name) {
  return document.querySelector(`.set-sec[data-section="${name}"]`);
}

/** Lê a seção da API e desenha. */
async function loadSection(name) {
  const s = SECTIONS[name];
  const el = sectionEl(name);
  if (!s || !el) return;
  const body = el.querySelector(".body");
  try {
    let data = null;
    if (s.load) data = await s.load();
    else {
      const r = await api(`/api/config/${name}`);
      if (!r.ok) throw new Error();
      data = r.body;
    }
    s.render(body, data);
    const save = el.querySelector("[data-save]");
    if (s.noSave) save.classList.add("hidden");
    save.disabled = false;
  } catch {
    body.innerHTML = `<p class="muted">Não consegui carregar esta seção.</p>`;
  }
}

/** Salva a seção: sucesso recarrega o que foi gravado; recusa lista os erros no aviso. */
async function saveSection(name) {
  const s = SECTIONS[name];
  const el = sectionEl(name);
  const btn = el.querySelector("[data-save]");
  const title = el.querySelector(".bar span").textContent.trim();
  btn.disabled = true;
  btn.textContent = "Salvando...";
  try {
    if (s.save) {
      s.save(el.querySelector(".body"));
      notice("ok", `${title}: salvo neste aparelho.`);
      return;
    }
    const r = await api(`/api/config/${name}`, { method: "PUT", body: JSON.stringify(s.collect(el.querySelector(".body"))) });
    if (r.ok) {
      notice("ok", `${title}: salvo. Já vale para os próximos pedidos.`);
      await loadSection(name);
    } else if (r.status === 422) {
      notice("err", `${title}: nada foi salvo. Corrija:`, (r.body && r.body.errors) || []);
    } else {
      notice("err", `${title}: falha ao salvar (${(r.body && r.body.message) || r.status}).`);
    }
  } catch {
    notice("err", `${title}: falha ao salvar: sem conexão com o bot.`);
  } finally {
    btn.textContent = "Salvar";
    btn.disabled = false;
  }
}

// ---- Componentes ----
const ROLE_LABEL = { todos: "Todos", inscritos: "Inscritos", vips: "VIPs", mods: "Mods" };
const secs = (ms) => Math.round(ms / 1000);
const toggle = (attrs, on, label) =>
  `<label class="switch" title="${esc(label)}"><input type="checkbox" ${attrs} ${on ? "checked" : ""}><span></span><b class="sr">${esc(label)}</b></label>`;
const check = (attrs, on, label) =>
  `<label class="pxcheck"><input type="checkbox" ${attrs} ${on ? "checked" : ""}><span></span><b class="sr">${esc(label)}</b></label>`;
// Número com − e + na moldura pixel (as setinhas nativas do navegador ficam escondidas no CSS).
const numField = (attrs, value, suffix) =>
  `<span class="stepper"><button type="button" class="btn btn-outline step" data-step="-1" aria-label="Diminuir">−</button>` +
  `<span class="field small"><input type="number" inputmode="numeric" min="0" step="1" ${attrs} value="${esc(value)}"></span>` +
  `<button type="button" class="btn btn-outline step" data-step="1" aria-label="Aumentar">+</button></span>${suffix ? ` <small class="muted">${esc(suffix)}</small>` : ""}`;
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-step]");
  if (!b) return;
  const input = b.parentElement.querySelector("input");
  const max = input.max === "" ? Infinity : Number(input.max);
  input.value = Math.min(max, Math.max(0, Math.round(Number(input.value) || 0) + Number(b.dataset.step)));
  input.dispatchEvent(new Event("input", { bubbles: true }));
});
const intOf = (input) => Math.max(0, Math.round(Number(input.value) || 0));

// ---- Seção: Ações e permissões (etapa 2) ----
SECTIONS.actions = {
  render(body, d) {
    const head = d.roles.map((r) => `<th>${esc(ROLE_LABEL[r] || r)}</th>`).join("");
    const rows = d.actions
      .map(
        (a) => `<tr data-id="${esc(a.id)}">
          <td>${toggle('data-f="enabled"', a.enabled, `Ligar ou desligar ${a.id}`)}</td>
          <td class="name">${esc(a.id)}</td>
          <td>${numField('data-f="cooldown"', secs(a.cooldownMs), "s")}</td>
          ${d.roles.map((r) => `<td>${check(`data-role="${esc(r)}"`, a.roles.includes(r), `${a.id}: ${ROLE_LABEL[r] || r}`)}</td>`).join("")}
        </tr>`,
      )
      .join("");
    body.innerHTML = `
      <div class="table-wrap"><table class="set-table">
        <thead><tr><th>Ligada</th><th>Ação</th><th>Cooldown</th>${head}</tr></thead>
        <tbody>${rows}</tbody>
      </table></div>
      <p class="muted">O broadcaster sempre pode usar as ações ligadas. Ação desligada é ignorada para todos.</p>
      <div class="set-row">
        <label>Cooldown por usuário ${numField('data-f="userCd"', secs(d.cooldowns.userMs), "s")}</label>
        <label>Limite global ${numField('data-f="globalPm"', d.cooldowns.globalPerMinute, "pedidos por minuto")}</label>
      </div>`;
  },
  collect(body) {
    return {
      actions: [...body.querySelectorAll("tbody tr")].map((tr) => ({
        id: tr.dataset.id,
        enabled: tr.querySelector('[data-f="enabled"]').checked,
        cooldownMs: intOf(tr.querySelector('[data-f="cooldown"]')) * 1000,
        roles: [...tr.querySelectorAll("[data-role]")].filter((i) => i.checked).map((i) => i.dataset.role),
      })),
      cooldowns: {
        userMs: intOf(body.querySelector('[data-f="userCd"]')) * 1000,
        globalPerMinute: intOf(body.querySelector('[data-f="globalPm"]')),
      },
    };
  },
};

// ---- Seção: Personas (etapa 3) ----
const textField = (attrs, value, placeholder = "") =>
  `<span class="field"><input type="text" ${attrs} value="${esc(value)}" placeholder="${esc(placeholder)}"></span>`;
const textArea = (attrs, value) => `<span class="field area"><textarea rows="6" ${attrs}>${esc(value)}</textarea></span>`;
const listOf = (s) => String(s).split(",").map((w) => w.trim()).filter(Boolean);

function personaCard(p, isDefault, isNew) {
  return `<div class="item-card" data-persona>
    <div class="item-head">
      <label class="radio"><input type="radio" name="defaultPersona" ${isDefault ? "checked" : ""}> Padrão</label>
      <button class="btn btn-outline small" data-remove type="button">Remover</button>
    </div>
    <div class="grid2">
      <label>Id ${isNew ? "" : '<small class="muted">(não muda)</small>'}${textField(`data-f="id" ${isNew ? "" : "readonly"}`, p.id, "ex.: pirata")}</label>
      <label>Emoji${textField('data-f="emoji"', p.emoji, "🏴‍☠️")}</label>
      <label>Nome${textField('data-f="name"', p.name, "ex.: Barbarroxa, o pirata")}</label>
      <label>Nome próprio (chama a persona)${textField('data-f="properName"', p.properName, "ex.: barbarroxa")}</label>
    </div>
    <label>Palavras que chamam a persona <small class="muted">(separadas por vírgula)</small>${textField('data-f="tags"', p.tags.join(", "), "pirata, marujo")}</label>
    <label>System prompt da persona <small class="muted">(as regras base do bot são somadas à parte)</small>${textArea('data-f="systemPrompt"', p.systemPrompt)}</label>
  </div>`;
}

SECTIONS.personas = {
  render(body, d) {
    body.innerHTML = `<div data-list>${d.personas.map((p) => personaCard(p, p.id === d.default, false)).join("")}</div>
      <button class="btn btn-outline" data-add type="button">+ Nova persona</button>`;
    const list = body.querySelector("[data-list]");
    body.querySelector("[data-add]").addEventListener("click", () => {
      list.insertAdjacentHTML("beforeend", personaCard({ id: "", name: "", properName: "", emoji: "", tags: [], systemPrompt: "" }, false, true));
    });
    list.addEventListener("click", (e) => {
      const b = e.target.closest("[data-remove]");
      if (!b) return;
      const card = b.closest("[data-persona]");
      const name = card.querySelector('[data-f="name"]').value || "esta persona";
      if (confirm(`Remover ${name}? Só vale depois de Salvar.`)) card.remove();
    });
  },
  collect(body) {
    const cards = [...body.querySelectorAll("[data-persona]")];
    const val = (c, f) => c.querySelector(`[data-f="${f}"]`).value.trim();
    const def = cards.find((c) => c.querySelector('input[type="radio"]').checked);
    return {
      default: def ? val(def, "id") : "",
      personas: cards.map((c) => ({
        id: val(c, "id"),
        name: val(c, "name"),
        properName: val(c, "properName"),
        emoji: val(c, "emoji"),
        tags: listOf(val(c, "tags")),
        systemPrompt: c.querySelector('[data-f="systemPrompt"]').value,
      })),
    };
  },
};

// ---- Seção: Frases (etapa 4) ----
const MSG_LISTS = [
  ["cooldown", "Cooldown", "Use {segundos} para o tempo que falta."],
  ["quotaExhausted", "Cota esgotada", ""],
  ["providerFailure", "Falha dos provedores", ""],
  ["blockedResponse", "Resposta barrada", ""],
  ["underReview", "Pedido em análise", ""],
];
const lines = (s) => String(s).split("\n").map((l) => l.trim()).filter(Boolean);
const phraseBox = (attrs, list) => `<span class="field area"><textarea rows="${Math.min(8, Math.max(3, list.length + 1))}" ${attrs}>${esc(list.join("\n"))}</textarea></span>`;

SECTIONS.messages = {
  render(body, d) {
    const m = d.messages;
    const personaGroups = (key, extra) =>
      [...d.personas.map((p) => [p.id, `${p.emoji} ${p.name}`]), ...extra]
        .map(([id, label]) => `<label>${esc(label)}${phraseBox(`data-group="${key}" data-id="${esc(id)}"`, m[key][id] || [])}</label>`)
        .join("");
    body.innerHTML = `
      <p class="muted">Uma frase por linha. O bot sorteia uma. Use {usuario} para o nome de quem pediu.</p>
      <div class="grid2">${MSG_LISTS.map(([k, label, hint]) => `<label>${esc(label)}${hint ? ` <small class="muted">${esc(hint)}</small>` : ""}${phraseBox(`data-list="${k}"`, m[k])}</label>`).join("")}</div>
      <h3 class="set-sub">Recusa, por persona</h3>
      <p class="muted">Persona sem frases usa a recusa genérica.</p>
      <div class="grid2">${personaGroups("refusal", [["generica", "Genérica (reserva)"]])}</div>
      <h3 class="set-sub">Chat parado, por persona</h3>
      <div class="grid2">${personaGroups("chatIdle", [])}</div>
      <label class="inline">Reserva do chat parado (persona sem frases usa esta):
        <select data-f="chatIdleFallback">${d.personas.map((p) => `<option value="${esc(p.id)}" ${p.id === m.chatIdleFallback ? "selected" : ""}>${esc(p.emoji + " " + p.name)}</option>`).join("")}</select>
      </label>
      <h3 class="set-sub">Opt-out</h3>
      <div class="grid2">
        <label>Ao entrar (!ignorar)${textField('data-f="optIgnore"', m.optout.ignore)}</label>
        <label>Ao sair (!voltar)${textField('data-f="optBack"', m.optout.back)}</label>
      </div>`;
  },
  collect(body) {
    const messages = { refusal: {}, chatIdle: {}, optout: {} };
    body.querySelectorAll("[data-list]").forEach((ta) => (messages[ta.dataset.list] = lines(ta.value)));
    body.querySelectorAll("[data-group]").forEach((ta) => (messages[ta.dataset.group][ta.dataset.id] = lines(ta.value)));
    messages.chatIdleFallback = body.querySelector('[data-f="chatIdleFallback"]').value;
    messages.optout = { ignore: body.querySelector('[data-f="optIgnore"]').value.trim(), back: body.querySelector('[data-f="optBack"]').value.trim() };
    return { messages };
  },
};

// ---- Seção: Limites (etapa 5) ----
const UNIT = { requests: "pedidos", tokens: "tokens" };
SECTIONS.limits = {
  render(body, d) {
    const rows = d.providers
      .map(
        (p) => `<tr data-id="${esc(p.id)}">
          <td class="name">${esc(p.id)}<br><small class="muted">${esc(p.model || "")}</small></td>
          <td>${numField('data-f="limit"', p.limit, UNIT[p.unit] || p.unit)}</td>
          <td class="muted">${p.providerMax == null ? "não informado" : `teto do plano: ${p.providerMax}`}<br><small>${p.reset === "daily" ? "zera à meia-noite do Pacífico" : "janela de 24 h"}</small></td>
          <td>${numField('data-f="pct" max="100"', p.thresholdPct, "%")}</td>
        </tr>`,
      )
      .join("");
    body.innerHTML = `
      <p class="muted">Orçamento diário de cada provedor. O bot para de usar o provedor ao chegar na porcentagem indicada do orçamento.</p>
      <div class="table-wrap"><table class="set-table">
        <thead><tr><th>Provedor</th><th>Orçamento por dia</th><th>Teto</th><th>Parar em</th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>
      <h3 class="set-sub">Fila de aprovação</h3>
      <div class="set-row">
        <label>Máximo de itens ${numField('data-f="qMax"', d.queue.maxItems, "")}</label>
        <label>Tempo para decidir ${numField('data-f="qTimeout"', secs(d.queue.decisionTimeoutMs), "s")}</label>
      </div>`;
  },
  collect(body) {
    return {
      providers: [...body.querySelectorAll("tbody tr")].map((tr) => ({
        id: tr.dataset.id,
        limit: intOf(tr.querySelector('[data-f="limit"]')),
        thresholdPct: intOf(tr.querySelector('[data-f="pct"]')),
      })),
      queue: {
        maxItems: intOf(body.querySelector('[data-f="qMax"]')),
        decisionTimeoutMs: intOf(body.querySelector('[data-f="qTimeout"]')) * 1000,
      },
    };
  },
};

// ---- Seção: Alertas (etapa 6) ----
// Guardado só neste aparelho (localStorage); não há arquivo em config/.
SECTIONS.alerts = {
  load: async () => ({ sound: localStorage.getItem("pixiu.sound") !== "off" }),
  render(body, d) {
    body.innerHTML = `<div class="set-row"><label>${toggle('data-f="sound"', d.sound, "Som dos alertas")} Som dos alertas neste aparelho</label></div>
      <p class="muted">Vale só para este navegador. A vibração do celular continua ligada.</p>`;
  },
  save(body) {
    localStorage.setItem("pixiu.sound", body.querySelector('[data-f="sound"]').checked ? "on" : "off");
  },
};

// ---- Seção: Opt-out (etapa 6) ----
SECTIONS.optout = {
  noSave: true,
  load: async () => {
    const r = await api("/api/optout");
    if (!r.ok) throw new Error();
    return r.body;
  },
  render(body, d) {
    body.innerHTML = d.users.length
      ? `<p class="muted">Quem digitou !ignorar. Remover faz o bot voltar a responder a pessoa (como se ela tivesse digitado !voltar).</p>
        <ul class="optout-list">${d.users.map((u) => `<li data-id="${esc(u.id)}"><span>${esc(u.name)}</span><button class="btn btn-outline small" type="button">Remover</button></li>`).join("")}</ul>`
      : `<p class="muted">Ninguém na lista.</p>`;
    body.querySelectorAll(".optout-list button").forEach((b) =>
      b.addEventListener("click", async () => {
        const li = b.closest("li");
        const name = li.querySelector("span").textContent;
        if (!confirm(`Tirar ${name} do opt-out?`)) return;
        const r = await api(`/api/optout/${encodeURIComponent(li.dataset.id)}`, { method: "DELETE" }).catch(() => null);
        if (r && r.ok) {
          notice("ok", `Opt-out: ${name} removido.`);
          loadSection("optout");
        } else notice("err", `Opt-out: não consegui remover ${name}.`);
      }),
    );
  },
};

// ---- Seções: Comandos (etapas 7 e 8) ----
function commandCard(c, d, type) {
  const roles = d.roles.map((r) => `<label class="radio">${check(`data-role="${esc(r)}"`, c.roles.includes(r), ROLE_LABEL[r] || r)} ${esc(ROLE_LABEL[r] || r)}</label>`).join("");
  const specific =
    type === "texto"
      ? `<label>Resposta <small class="muted">(use {usuario} para o nome de quem pediu)</small>${textArea('data-f="text"', c.text || "")}</label>`
      : `<div class="grid2">
          <label>Ação de IA<select data-f="action">${d.actions.map((a) => `<option ${a === c.action ? "selected" : ""}>${esc(a)}</option>`).join("")}</select></label>
          <label>Persona<select data-f="persona"><option value="">(a padrão ou a pedida na mensagem)</option>${d.personas.map((p) => `<option value="${esc(p.id)}" ${p.id === c.persona ? "selected" : ""}>${esc(p.emoji + " " + p.name)}</option>`).join("")}</select></label>
        </div>`;
  return `<div class="item-card" data-command>
    <div class="item-head">
      <label>${toggle('data-f="enabled"', c.enabled !== false, "Ligado")} <span class="muted">Ligado</span></label>
      <button class="btn btn-outline small" data-remove type="button">Remover</button>
    </div>
    <div class="grid2">
      <label>Comando <small class="muted">(sem o !)</small>${textField('data-f="name"', c.name, "ex.: discord")}</label>
      <label>Cooldown ${numField('data-f="cooldown"', secs(c.cooldownMs || 0), "s")}</label>
    </div>
    ${specific}
    <div class="set-row">${roles}</div>
  </div>`;
}
function commandsSectionUi(type) {
  const empty = { name: "", enabled: true, cooldownMs: 30000, roles: ["todos"], text: "", action: "", persona: null };
  return {
    render(body, d) {
      body.innerHTML = `<p class="muted">${type === "texto" ? "Respondem um texto fixo." : "Disparam uma ação de IA, como uma marcação do bot."} Valem como primeira palavra da mensagem, sem marcar o bot. ${d.reserved.map((n) => "!" + n).join(" e ")} são fixos (opt-out).</p>
        <div data-list>${d.commands.map((c) => commandCard(c, d, type)).join("")}</div>
        <button class="btn btn-outline" data-add type="button">+ Novo comando</button>`;
      const list = body.querySelector("[data-list]");
      body.querySelector("[data-add]").addEventListener("click", () => list.insertAdjacentHTML("beforeend", commandCard({ ...empty, action: d.actions[0] }, d, type)));
      list.addEventListener("click", (e) => {
        const b = e.target.closest("[data-remove]");
        if (!b) return;
        const card = b.closest("[data-command]");
        const name = card.querySelector('[data-f="name"]').value || "este comando";
        if (confirm(`Remover !${name.replace(/^!/, "")}? Só vale depois de Salvar.`)) card.remove();
      });
    },
    collect(body) {
      return {
        commands: [...body.querySelectorAll("[data-command]")].map((c) => {
          const v = (f) => c.querySelector(`[data-f="${f}"]`);
          const base = {
            name: v("name").value.trim(),
            enabled: v("enabled").checked,
            cooldownMs: intOf(v("cooldown")) * 1000,
            roles: [...c.querySelectorAll("[data-role]")].filter((i) => i.checked).map((i) => i.dataset.role),
          };
          return type === "texto" ? { ...base, text: v("text").value.trim() } : { ...base, action: v("action").value, persona: v("persona").value || null };
        }),
      };
    },
  };
}
SECTIONS["commands-text"] = commandsSectionUi("texto");
SECTIONS["commands-ai"] = commandsSectionUi("acao");

document.querySelectorAll(".set-sec").forEach((el) => {
  const name = el.dataset.section;
  el.querySelector("[data-save]").addEventListener("click", () => saveSection(name));
  loadSection(name);
});

initHeader();
