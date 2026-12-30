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

document.querySelectorAll(".set-sec").forEach((el) => {
  const name = el.dataset.section;
  el.querySelector("[data-save]").addEventListener("click", () => saveSection(name));
  loadSection(name);
});

initHeader();
