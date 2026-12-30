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
    const r = await api(`/api/config/${name}`);
    if (!r.ok) throw new Error();
    s.render(body, r.body);
    el.querySelector("[data-save]").disabled = false;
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
const numField = (attrs, value, suffix) =>
  `<span class="field small"><input type="number" min="0" step="1" ${attrs} value="${esc(value)}"></span>${suffix ? ` <small class="muted">${esc(suffix)}</small>` : ""}`;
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

document.querySelectorAll(".set-sec").forEach((el) => {
  const name = el.dataset.section;
  el.querySelector("[data-save]").addEventListener("click", () => saveSection(name));
  loadSection(name);
});

initHeader();
