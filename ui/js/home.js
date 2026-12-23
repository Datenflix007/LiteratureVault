// Startseite: Projekte, Zeitlinie, Merkliste, Archiv, Papierkorb.
import { $, $$, area, choice, dialog, esc, fail, field, icon, menu, showDate, toast } from "./ui.js";
import { api } from "./net.js";
import { addMaterial, loadMaterial, loadProjects, removeMaterial, state } from "./store.js";
import { daysUntil, dueText, nextSteps } from "./smart.js";
import { deleteForever, goTo, phases, projectMenu, types } from "./project.js";
import { openItem, originLine } from "./material.js";
import { paperInfo } from "./write.js";
import { toItem } from "./research.js";

export function newProject() {
  dialog({
    title: "Neues Projekt", actions: [["Abbrechen", ""], ["Projekt anlegen", "ok"]], intro: "Im Cloud-Ordner entstehen die Unterordner Literatur und Quellen, in Zotero die passende Sammlung.",
    body: field("Arbeitstitel", "name", "", 'required autofocus placeholder="Heimatschutz in Naumburg um 1900"') + area("Forschungsfrage", "researchQuestion", "", 2, 'placeholder="Darf vorläufig sein oder leer bleiben."') + '<div class="grid-3">' + choice("Art", "projectType", types, "term_paper") + field("Fach", "subject") + field("Abgabe", "deadline", "", 'type="date"') + "</div>",
    submit: async (d) => { const p = await api("/api/projects", { method: "POST", body: { ...d, name: d.name.trim(), status: "planning" } }); await loadProjects(); location.hash = goTo(p.id); }
  });
}

export function projectsView(root) {
  const list = [...state.projects].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  if (!list.length) { root.innerHTML = '<div class="empty"><h2>Womit beginnen Sie?</h2><p>Ein Projekt hält Frage, Literatur, Quellen, Aufgaben und Text zusammen. Eine Hausarbeit ist ein Projekt, eine Abschlussarbeit auch.</p><div class="btn-row"><button type="button" class="btn" data-new>Projekt anlegen</button><a class="btn plain" href="#/start/recherche">Erst einmal suchen</a></div></div>'; $("[data-new]", root).onclick = newProject; return {}; }
  root.innerHTML = '<div class="cards">' + list.map((p, i) => {
    const days = daysUntil(p.deadline);
    return '<article class="project-card' + (i ? "" : " first") + '" data-id="' + p.id + '"><a class="card-main" href="' + goTo(p.id) + '"><h2>' + esc(p.name) + "</h2><p>" + esc(p.researchConcept?.question || p.researchQuestion || "Noch keine Forschungsfrage") + '</p></a><div class="card-side"><span class="phase">' + esc(phases[p.status]) + "</span>" + (days !== null ? '<span class="due' + (days < 14 ? " soon" : "") + '" title="' + esc(showDate(p.deadline)) + '">Abgabe ' + dueText(days) + "</span>" : "") + '</div><div class="card-next" data-next></div><button type="button" class="icon-btn" data-menu aria-label="Aktionen für ' + esc(p.name) + '">' + icon("more") + "</button></article>";
  }).join("") + '</div><button type="button" class="btn" data-new>' + icon("plus") + 'Neues Projekt</button><section class="timeline"><h2>Verlauf</h2><div data-graph></div></section>';
  $("[data-new]", root).onclick = newProject;
  root.onclick = (e) => { const b = e.target.closest("[data-menu]"); if (b) menu(b, projectMenu(state.projects.find((p) => p.id === b.closest("[data-id]").dataset.id))); };
  list.forEach(async (p) => {
    let step;
    try { step = nextSteps({ project: p, material: await loadMaterial(p.id), paper: await paperInfo(p.id) })[0]; } catch { step = nextSteps({ project: p })[0]; }
    const box = $('[data-id="' + p.id + '"] [data-next]', root);
    if (box && step) box.innerHTML = '<a href="' + goTo(p.id, step.go) + '"><small>Als Nächstes</small>' + esc(step.text) + "</a>";
  });
  api("/api/project-graph").then((g) => graph($("[data-graph]", root), g)).catch(() => { $(".timeline", root)?.remove(); });
  return {};
}

/** Zeitlinie der letzten Monate: ein Strang je Projekt, ein Punkt je Tag mit Änderungen. */
function graph(root, data) {
  const projects = (data.projects || []).filter((p) => p.events?.length);
  if (!root || !projects.length) { root?.closest("section").remove(); return; }
  const DAY = 86400000, now = Date.now(), times = projects.flatMap((p) => p.events.map((e) => Date.parse(e.occurred_at))).filter(Number.isFinite);
  const from = Math.max(Math.min(...times) - DAY, now - 180 * DAY), to = Math.max(now, ...projects.map((p) => Date.parse(p.deadline) || 0).filter((t) => t < now + 120 * DAY)) + DAY;
  const x = (t) => ((t - from) / (to - from)) * 100;
  const ticks = [];
  for (const d = new Date(from); d <= to; d.setMonth(d.getMonth() + 1, 1)) { d.setHours(0, 0, 0, 0); if (d >= from) ticks.push(new Date(d)); }
  root.innerHTML = '<div class="tl"><div class="tl-axis">' + ticks.map((t) => '<span style="left:' + x(+t) + '%">' + t.toLocaleDateString("de-DE", { month: "short" }) + "</span>").join("") + '<i class="today" style="left:' + x(now) + '%"></i></div>' + projects.map((p) => {
    const days = new Map();
    p.events.forEach((e) => { const t = Date.parse(e.occurred_at); if (t >= from) { const k = new Date(t).toDateString(); days.set(k, [...(days.get(k) || []), e]); } });
    const end = Date.parse(p.deadline);
    return '<div class="tl-row" style="--c:' + esc(p.color) + '"><a href="' + goTo(p.id) + '">' + esc(p.name) + '</a><div class="tl-line">' + [...days.values()].map((list) => { const labels = [...new Set(list.map((e) => e.label + (e.detail && e.detail !== p.name ? ": " + e.detail : "")))]; const text = showDate(list[0].occurred_at) + "\n" + labels.slice(0, 5).join("\n") + (labels.length > 5 ? "\nund " + (labels.length - 5) + " weitere" : ""); return '<button type="button" class="dot" style="left:' + x(Date.parse(list[0].occurred_at)) + "%;--s:" + Math.min(16, 7 + 2 * Math.sqrt(list.length)) + 'px" title="' + esc(text) + '" aria-label="' + esc(text.replace(/\n/g, ", ")) + '"></button>'; }).join("") + (end && end >= from && end <= to ? '<i class="flagpole" style="left:' + x(end) + '%" title="Abgabe ' + esc(showDate(p.deadline)) + '"></i>' : "") + "</div></div>";
  }).join("") + '</div><p class="tl-detail" role="status"></p>';
  $$(".dot", root).forEach((d) => { d.onclick = () => { $(".tl-detail", root).textContent = d.title; }; });
}

export function savedView(root) {
  let items = [];
  const draw = () => {
    root.innerHTML = items.length ? '<p class="soft">Treffer, die Sie ohne Projekt übernommen haben.</p>' + items.map((i) => '<article class="hit ' + i.kind + '" data-id="' + esc(i.id) + '"><div class="hit-main"><button type="button" class="work-link" data-open>' + esc(i.title) + "</button><p>" + esc(originLine(i)) + '</p></div><div class="hit-actions"><button type="button" class="btn small" data-assign>In ein Projekt legen</button></div></article>').join("") : '<div class="empty"><h2>Die Merkliste ist leer</h2><p>Wenn Sie ohne Projekt suchen, sammeln sich übernommene Titel hier.</p><a class="btn" href="#/start/recherche">Suchen</a></div>';
  };
  const load = async () => {
    const old = (await api("/api/research/saved").catch(() => [])).map((r) => ({ ...toItem(r), legacy: r.resultId }));
    const own = await loadMaterial(null);
    items = [...own, ...old.filter((o) => !own.some((i) => i.id === o.id))]; draw();
  };
  root.onclick = (e) => {
    const row = e.target.closest("[data-id]"), item = row && items.find((i) => i.id === row.dataset.id); if (!item) return;
    if (e.target.closest("[data-open]")) openItem(null, item, { onChange: () => load().catch(fail) });
    const b = e.target.closest("[data-assign]");
    if (b) menu(b, state.projects.length ? state.projects.map((p) => [p.name, async () => { const { legacy, ...rest } = item; await addMaterial(p.id, [rest]); if (legacy) await api("/api/research/saved/" + legacy, { method: "DELETE" }).catch(() => {}); await removeMaterial(null, item.id); await load(); toast("Liegt jetzt bei „" + p.name + "“."); }]) : [["Neues Projekt anlegen", newProject]]);
  };
  load().catch(fail);
  return { reload: () => load().catch(fail) };
}

export function archiveView(root) {
  root.innerHTML = state.archived.length ? state.archived.map((p) => '<article class="hit" data-id="' + p.id + '"><div class="hit-main"><a class="work-link" href="' + goTo(p.id) + '">' + esc(p.name) + "</a><p>" + esc(p.researchQuestion || types[p.projectType]) + '</p></div><div class="hit-actions"><button type="button" class="btn small plain">Wieder aktivieren</button></div></article>').join("") : '<div class="empty"><h2>Noch nichts archiviert</h2><p>Abgeschlossene Projekte bleiben hier lesbar, ohne die Übersicht zu füllen.</p></div>';
  root.onclick = (e) => { const b = e.target.closest("button"); if (b) api("/api/projects/" + b.closest("[data-id]").dataset.id + "/restore", { method: "POST", body: {} }).then(loadProjects).then(() => { toast("Projekt ist wieder aktiv."); archiveView(root); }).catch(fail); };
  return {};
}

export function trashView(root) {
  let items = [];
  const load = async () => {
    items = await api("/api/projects?scope=trash");
    root.innerHTML = items.length ? items.map((p, i) => '<article class="hit"><div class="hit-main"><strong class="work">' + esc(p.name) + "</strong><p>Gelöscht am " + esc(showDate(p.trashedAt)) + '</p></div><div class="hit-actions"><button type="button" class="btn small plain" data-back="' + i + '">Wiederherstellen</button><button type="button" class="icon-btn danger" data-kill="' + i + '" aria-label="Endgültig löschen" title="Endgültig löschen">' + icon("trash") + "</button></div></article>").join("") : '<div class="empty"><h2>Der Papierkorb ist leer</h2></div>';
  };
  root.onclick = (e) => { const b = e.target.closest("button"); if (!b) return; if (b.dataset.kill) deleteForever(items[b.dataset.kill]); else if (b.dataset.back) api("/api/projects/" + items[b.dataset.back].id + "/restore", { method: "POST", body: {} }).then(loadProjects).then(load).then(() => toast("Wiederhergestellt.")).catch(fail); };
  load().catch(fail);
  return { reload: () => load().catch(fail) };
}
