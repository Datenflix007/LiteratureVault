// Einstieg: Navigation, Kopfzeile, Schnellsuche, Einstellungen.
import { setupAi } from "./ki.js";
import { NARA_CREDIT } from "./archives.js";
import { $, $$, choice, confirmDialog, dialog, esc, fail, field, icon, menu, toast } from "./ui.js";
import { api } from "./net.js";
import { changed, loadMaterial, loadProjects, loadZotero, onChange, openDocuments, projectById, state } from "./store.js";
import { archiveView, newProject, projectsView, savedView, trashView } from "./home.js";
import { goTo, overview, tasks } from "./project.js";
import { modes, researchView } from "./research.js";
import { materialRail, materialView, openItem, originLine } from "./material.js";
import { paperInfo, writeView } from "./write.js";
import { fold } from "./names.js";
import { personsView } from "./persons.js";
import { statsView } from "./stats.js";

const homeTabs = { projekte: "Projekte", recherche: "Recherche", merkliste: "Merkliste", archiv: "Archiv", papierkorb: "Papierkorb" };
const projectTabs = { ueberblick: "Überblick", recherche: "Recherche", material: "Material", personen: "Personen", schreiben: "Schreiben", aufgaben: "Aufgaben", statistik: "Statistik" };
const main = $("main"), sheet = $("#sheet"), rail = $("#rail");
let view = {}, route = {}, turn = 0, railView = null;

const parse = () => { const [, area, a, b, c = "", d = ""] = location.hash.split("/").map((x) => { try { return decodeURIComponent(x); } catch { return x; } }); return area === "p" && projectById(a) ? { project: a, tab: projectTabs[b] ? b : "ueberblick", mode: modes[c] ? c : "literatur", person: b === "personen" ? c : "", name: b === "recherche" ? d : "" } : { project: null, tab: homeTabs[a] ? a : "projekte", mode: modes[b] ? b : "literatur" }; };

function header() {
  const p = route.project && projectById(route.project), tabs = p ? projectTabs : homeTabs;
  document.title = (p ? p.name + ", " + projectTabs[route.tab] : homeTabs[route.tab]) + " – LiteratureVault";
  $("#title").innerHTML = p ? "<h1>" + esc(p.name) + "</h1>" + (route.tab === "ueberblick" ? "" : "<p>" + esc(p.researchConcept?.question || p.researchQuestion || "") + "</p>") : "<h1>" + (route.tab === "projekte" ? "Projekte" : homeTabs[route.tab]) + "</h1>";
  const open = p ? (p.tasks || []).filter((t) => t.status !== "done").length : 0;
  $("#tabs").innerHTML = Object.entries(tabs).map(([k, v]) => '<a href="' + (p ? goTo(p.id, k) : "#/start" + (k === "projekte" ? "" : "/" + k)) + '"' + (k === route.tab ? ' aria-current="page"' : "") + ">" + v + (k === "aufgaben" && open ? " <small>" + open + "</small>" : "") + "</a>").join("");
  $("#switch-name").textContent = p ? p.name : "Alle Projekte";
}

async function show(preset = "") {
  const mine = (turn += 1);
  view.leave?.(); view = {}; railView = null;
  $$("dialog,.menu").forEach((d) => (d.close ? d.close() : d.remove()));
  route = parse(); header(); preset = preset || route.name || "";
  document.body.dataset.tab = route.tab;
  const id = route.project, withRail = route.tab === "recherche" || route.tab === "schreiben";
  // Frischer Knoten je Ansicht, damit keine alten Ereignisse hängen bleiben.
  const fresh = (node) => { const n = node.cloneNode(false); node.replaceWith(n); return n; };
  const page = fresh($("#sheet")), side = fresh($("#rail"));
  side.hidden = !withRail; document.body.classList.toggle("with-rail", withRail);
  if (id) localStorage.setItem("vault.projekt", id);
  if (!id) view = { projekte: () => projectsView(page), recherche: () => researchView(page, null, route.mode, preset), merkliste: () => savedView(page), archiv: () => archiveView(page), papierkorb: () => trashView(page) }[route.tab]() || {};
  else if (route.tab === "ueberblick") view = overview(page, id);
  else if (route.tab === "recherche") view = researchView(page, id, route.mode, preset);
  else if (route.tab === "aufgaben") view = tasks(page, id);
  else if (route.tab === "personen") { const v = await personsView(page, id, route.person); if (mine === turn) view = v; else v.leave(); }
  else if (route.tab === "statistik") { const v = await statsView(page, id); if (mine === turn) view = v; }
  else if (route.tab === "material") { const { cited } = await paperInfo(id); if (mine === turn) view = materialView(page, id, { cited }); }
  else { const v = await writeView(page, side, id); if (mine === turn) view = v; else v.leave(); }
  if (route.tab === "recherche") railView = materialRail(side, id);
  if (mine === turn) scrollTo(0, 0);
}
addEventListener("hashchange", () => show().catch(fail));
document.addEventListener("vault:reload", () => { view.leave = null; show().catch(fail); });
onChange((what) => {
  if (what === "material") { view.reload?.(); railView?.reload(); }
  if (what === "title" || what === "projects") header();
  if (what === "projects" && !route.project && route.tab === "projekte") { const n = $("#sheet"); projectsView(n); }
  if (what === "trash") view.reload?.();
  if (what === "zotero") connection();
});

$("#switch").onclick = (e) => menu(e.currentTarget, [["Alle Projekte", () => { location.hash = "#/start"; }], ["-"], ...state.projects.map((p) => [p.name, () => { location.hash = goTo(p.id, ["recherche", "material", "personen", "schreiben", "aufgaben", "statistik"].includes(route.tab) && route.project ? route.tab : ""); }]), ["-"], ["Neues Projekt", newProject]]);

function connection() {
  const z = state.zotero, storage = state.status?.storage, bad = [];
  if (z.checked && !z.available) bad.push("Zotero läuft nicht");
  else if (z.checked && z.plugin && z.plugin.installed && !z.plugin.active) bad.push("Zotero-Plugin ist nicht aktiv");
  if (storage && !storage.available) bad.push("Speicherordner fehlt");
  const b = $("#connection");
  b.textContent = bad[0] || (z.available ? "Zotero verbunden" : "");
  b.className = bad.length ? "warn" : "";
  b.title = [z.message, z.plugin?.message, storage && "Speicher: " + storage.path].filter(Boolean).join("\n");
}
$("#connection").onclick = () => dialog({ title: "Verbindungen", body: "<dl><div><dt>Zotero</dt><dd>" + esc(state.zotero.message || "wird geprüft") + "</dd></div><div><dt>Plugin</dt><dd>" + esc(state.zotero.plugin?.message || "unbekannt") + "</dd></div><div><dt>Speicher</dt><dd>" + esc(state.status?.storage ? (state.status.storage.available ? "" : "Nicht erreichbar: ") + state.status.storage.path : "wird geprüft") + "</dd></div></dl>" + (state.zotero.available ? "" : '<p class="soft">Schreiben und Suchen gehen auch ohne Zotero. Neue Titel aus Zotero erscheinen, sobald es läuft.</p>'), actions: [["Schließen", ""], ["Erneut prüfen", "ok"]], submit: () => { loadZotero(); loadStatus(); } });
const loadStatus = async () => { try { state.status = await api("/api/status"); } catch { /* unten gemeldet */ } connection(); };

/* --- Schnellsuche -------------------------------------------------------- */
function palette() {
  if ($("dialog.palette")) return;
  const box = document.createElement("dialog"); box.className = "palette";
  box.innerHTML = '<input type="text" placeholder="Projekt, Titel oder Suchbegriff" aria-label="Schnellsuche" role="combobox" aria-expanded="true" aria-controls="palette-list" autocomplete="off"><ul id="palette-list" role="listbox"></ul>';
  document.body.append(box);
  const input = $("input", box), ul = $("ul", box), id = route.project;
  let entries = [], active = 0, material = [];
  if (id) loadMaterial(id).then((m) => { material = m; draw(); }).catch(() => {});
  const go = (hash, preset) => { if (location.hash === hash) show(preset).catch(fail); else { history.pushState(null, "", hash); show(preset).catch(fail); } };
  const at = (mode) => (id ? goTo(id, "recherche") : "#/start/recherche") + (mode === "literatur" ? "" : "/" + mode);
  const build = () => {
    const q = input.value.trim(), f = fold(q), hit = (t) => f.split(" ").every((w) => fold(t).includes(w));
    const list = [];
    if (id) Object.entries(projectTabs).filter(([k, v]) => k !== route.tab && hit(v)).forEach(([k, v]) => list.push([v, "Gehe zu", () => go(goTo(id, k))]));
    state.projects.filter((p) => p.id !== id && hit(p.name + " " + p.subject)).slice(0, 5).forEach((p) => list.push([p.name, "Projekt", () => go(goTo(p.id))]));
    if (q) material.filter((m) => hit([m.title, ...(m.authors || []), originLine(m)].join(" "))).slice(0, 6).forEach((m) => list.push([m.title, originLine(m), () => openItem(id, m)]));
    if (q.length > 1) list.push(["Literatur zu „" + q + "“ suchen", "Kataloge", () => go(at("literatur"), q)], ["„" + q + "“ in Archiven suchen", "Person", () => go(at("personen"), q)], ["Werke von „" + q + "“ zusammenstellen", "Person", () => go(at("werke"), q)]);
    [["Neues Projekt", newProject], ["Einstellungen", () => settings()], ["Hell oder dunkel", theme]].filter(([t]) => hit(t)).forEach(([t, fn]) => list.push([t, "", fn]));
    return list;
  };
  const draw = () => { entries = build(); active = Math.min(active, entries.length - 1); ul.innerHTML = entries.map(([t, s], i) => '<li role="option" id="pal-' + i + '" data-i="' + i + '" aria-selected="' + (i === active) + '"><span>' + esc(t) + "</span><small>" + esc(s) + "</small></li>").join(""); input.setAttribute("aria-activedescendant", "pal-" + active); $('[aria-selected="true"]', ul)?.scrollIntoView({ block: "nearest" }); };
  const run = (i) => { const e = entries[i]; if (!e) return; box.close(); Promise.resolve(e[2]()).catch(fail); };
  input.oninput = () => { active = 0; draw(); };
  input.onkeydown = (e) => { const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (step && entries.length) { e.preventDefault(); active = (active + step + entries.length) % entries.length; draw(); } if (e.key === "Enter") { e.preventDefault(); run(active); } };
  ul.onclick = (e) => { const li = e.target.closest("[data-i]"); if (li) run(+li.dataset.i); };
  box.onclick = (e) => { if (e.target === box) box.close(); };
  box.onclose = () => box.remove();
  box.showModal(); draw(); input.focus();
}
$("#search").onclick = palette;
addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); palette(); } });

/** Server mit neuem Code starten und die Oberfläche danach neu laden. */
async function restart() {
  await Promise.all(openDocuments().map((d) => d.flush()));
  await api("/api/neustart", { method: "POST", body: {} });
  toast("LiteratureVault startet neu.");
  for (let i = 0; i < 40; i += 1) { await new Promise((r) => setTimeout(r, 500)); try { if (i > 1 && (await fetch("/api/research/providers")).ok) return location.reload(); } catch { /* noch nicht wieder da */ } }
  throw new Error("Der Server ist nicht zurückgekommen. Bitte quickstart erneut ausführen.");
}

/* --- Einstellungen ------------------------------------------------------- */
async function settings(part = "") {
  const s = await api("/api/settings");
  const secret = (label, name, set, link) => '<label class="field"><span>' + label + '</span><input type="password" name="' + name + '" autocomplete="off" placeholder="' + (set ? "gespeichert, zum Ändern neu eingeben" : "nicht hinterlegt") + '"><small>' + link + "</small></label>";
  const away = (url, text) => '<a target="_blank" rel="noreferrer" href="' + url + '">' + text + "</a>";
  dialog({
    title: "Einstellungen", wide: true, actions: [["Speichern", "ok"]],
    body: "<details" + (part ? "" : " open") + "><summary>Speicher und Zotero</summary>" + field("Synchronisierter Ordner", "storagePath", s.storagePath, "required", "Ein Ordner, den OneDrive, Nextcloud oder Dropbox auf diesem Rechner abgleicht.") + '<div class="grid-2">' + choice("Anbieter", "storageProvider", { onedrive: "OneDrive", nextcloud: "Nextcloud", dropbox: "Dropbox", local: "nur lokal" }, s.storageProvider) + field("Abgleich alle … Sekunden", "syncIntervalSeconds", s.syncIntervalSeconds, 'type="number" min="5" max="3600"') + "</div>" + field("Freigabelink", "storageShareUrl", s.storageShareUrl, 'type="url"') + '<div class="grid-3">' + field("WebDAV-Adresse", "webdavUrl", s.webdavUrl || "http://localhost:8080") + field("WebDAV-Benutzer", "webdavUsername", s.webdavUsername || "zotero") + '<label class="field"><span>WebDAV-Passwort</span><input type="password" name="webdavPassword" value="' + esc(s.webdavPassword) + '" autocomplete="off"></label></div><button type="button" class="link" data-sync>Speicher jetzt prüfen</button></details><details' + (part === "schluessel" ? " open" : "") + '><summary>Schlüssel für Archive und Kataloge</summary><p class="soft">Alle Schlüssel sind kostenlos und bleiben in der Datei .env auf diesem Rechner.</p>' + secret("NARA-Katalog", "naraApiKey", s.naraApiKeySet, "Per E-Mail an Catalog_API@nara.gov. " + away("https://www.archives.gov/research/catalog/help/api", "Anleitung") + "<br>" + NARA_CREDIT) + secret("Europeana", "europeanaApiKey", s.europeanaApiKeySet, away("https://pro.europeana.eu/page/get-api", "Schlüssel anfordern")) + secret("Deutsche Digitale Bibliothek", "ddbApiKey", s.ddbApiKeySet, "Nur für die Literatursuche, die Personensuche kommt ohne aus.") + secret("OpenAlex", "openAlexApiKey", s.openAlexApiKeySet, away("https://openalex.org/settings/api", "Schlüssel anfordern")) + field("E-Mail für Crossref", "crossrefMailto", s.crossrefMailto, 'type="email"', "Freiwillig. Crossref antwortet damit zuverlässiger.") + field("JSTOR-Gateway", "jstorSruUrl", s.jstorSruUrl, 'type="url"', "Nur mit Vertrag der Bibliothek.") + '<label class="check"><input type="checkbox" name="baseOaiEnabled"' + (s.baseOaiEnabled ? " checked" : "") + "><span>BASE durchsuchen (IP-Adresse muss dort freigeschaltet sein)</span></label></details><details" + (part === "ki" ? " open" : "") + '><summary>KI-Unterstützung</summary><p class="soft">Claude, ChatGPT, Mistral, Academic Cloud oder ein Modell auf diesem Rechner. Freiwillig, alles andere läuft auch ohne.</p><button type="button" class="btn plain" data-ai-setup-open>Einrichten</button></details><details><summary>GitHub</summary>' + '<div class="grid-2">' + field("Benutzername", "githubUsername", s.githubUsername) + field("E-Mail", "githubEmail", s.githubEmail) + "</div>" + secret("Zugangstoken", "githubToken", s.tokenSet, "Nur nötig, um Aufgaben als Issues zu veröffentlichen.") + "</details><details><summary>Programm</summary>" + (state.update?.updateAvailable ? "<p>Eine neuere Version liegt bereit (" + state.update.behind + " Änderungen).</p>" + '<button type="button" class="btn plain" data-pull>Aktualisieren</button>' : '<p class="soft">Keine neuere Version bekannt.</p>') + '<p class="btn-row"><button type="button" class="link" data-restart>Neu starten</button><button type="button" class="link danger" data-stop>LiteratureVault beenden</button></p></details>',
    ready: (form, close) => {
      $("[data-sync]", form).onclick = () => api("/api/storage/sync", { method: "POST", body: {} }).then((r) => toast(r.message + " " + (r.fileCount || 0) + " Dateien geprüft.")).catch(fail);
      const pull = $("[data-pull]", form); if (pull) pull.onclick = async () => { pull.disabled = true; try { const r = await api("/api/pull", { method: "POST", body: {} }); if (!r.pulled) throw new Error(r.reason || "Die Aktualisierung ist fehlgeschlagen."); await restart(); } catch (error) { pull.disabled = false; fail(error); } };
      $("[data-ai-setup-open]", form).onclick = () => setupAi().catch(fail);
      $("[data-restart]", form).onclick = () => restart().catch(fail);
      $("[data-stop]", form).onclick = async () => { if (!(await confirmDialog("LiteratureVault beenden?", "Der lokale Server hält an. Gespeichertes bleibt erhalten.", "Beenden"))) return; await Promise.all(openDocuments().map((d) => d.flush())).catch(() => {}); await api("/api/shutdown", { method: "POST", body: {} }).catch(() => {}); close(); document.body.innerHTML = '<div class="empty stopped"><h1>LiteratureVault ist beendet</h1><p>Zum Weiterarbeiten das Startskript erneut ausführen. Dieses Fenster können Sie schließen.</p></div>'; };
    },
    submit: async (d) => { await api("/api/settings", { method: "POST", body: { ...d, baseOaiEnabled: Boolean(d.baseOaiEnabled) } }); state.providers = await api("/api/research/providers"); await Promise.all([loadStatus(), loadProjects()]); toast("Einstellungen gespeichert."); }
  });
}
$("#settings").onclick = () => settings().catch(fail);
document.addEventListener("vault:settings", (e) => settings(e.detail).catch(fail));

function theme(set) {
  const next = typeof set === "string" ? set : document.documentElement.dataset.theme === "light" ? "dark" : "light";
  document.documentElement.dataset.theme = next;
  localStorage.setItem("myliteraturevault.theme", next);
  $("#wordmark").src = "assets/branding/wordmark-" + next + ".svg";
  $("#favicon").href = "assets/branding/icon-" + next + ".svg";
}
theme(document.documentElement.dataset.theme);
addEventListener("beforeunload", (e) => { if (openDocuments().length) { openDocuments().forEach((d) => d.flush().catch(() => {})); e.preventDefault(); } });

const update = async () => { try { state.update = await api("/api/code-update"); $("#settings").classList.toggle("has-news", Boolean(state.update.updateAvailable)); } catch { /* offline: unerheblich */ } };
(async () => {
  try { await loadProjects(); } catch (error) { $("#sheet").innerHTML = '<div class="empty"><h2>Keine Verbindung zum lokalen Server</h2><p>' + esc(error.message) + '</p><button type="button" class="btn">Erneut versuchen</button></div>'; $("#sheet button").onclick = () => location.reload(); return; }
  await show();
  loadZotero(); loadStatus();
  state.providers = await api("/api/research/providers").catch(() => []);
  if (route.tab === "recherche") show().catch(fail);
  setTimeout(update, 4000);
  setInterval(() => { if (!document.hidden) { loadZotero(); } }, 60000);
  setInterval(() => { if (!document.hidden && route.project && state.zotero.available && ["schreiben", "recherche", "material"].includes(route.tab)) loadMaterial(route.project, true).then(() => railView?.reload()).catch(() => {}); }, 45000);
})();
export { changed, main, sheet, rail, icon };
