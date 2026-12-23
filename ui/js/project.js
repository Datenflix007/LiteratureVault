// Überblick und Aufgaben eines Projekts.
import { $, $$, area, choice, confirmDialog, count, dialog, download, esc, fail, field, grow, href, icon, menu, showDate, toast } from "./ui.js";
import { api, BASE } from "./net.js";
import { changed, forgetDocuments, loadMaterial, loadProjects, patchProject, projectById, state, vaultDocument } from "./store.js";
import { aiAdvice, projectPrompt } from "./ki.js";
import { openItem } from "./material.js";
import { daysUntil, dueText, nextSteps } from "./smart.js";
import { paperInfo } from "./write.js";
import { clean } from "./names.js";

export const types = { term_paper: "Hausarbeit", seminar_paper: "Seminararbeit", paper: "Paper", research_project: "Forschungsprojekt", dissertation: "Dissertation", other: "Sonstiges" };
export const phases = { planning: "Konzept", research: "Recherche", writing: "Schreiben", review: "Überarbeitung", done: "Abgeschlossen" };
const concept = {
  topic: ["Gegenstand", "Was genau wird untersucht: Ort, Zeitraum, Personen?"], relevance: ["Relevanz", "Warum lohnt die Frage?"], gap: ["Forschungslücke", "Was ist bisher offen oder umstritten?"], theory: ["Ansatz", "Mit welchem Blick gehen Sie heran?"], terms: ["Zentrale Begriffe", "Mit Komma getrennt. Daraus entstehen Suchvorschläge."],
  method: ["Material und Methode", "Welche Quellen, wie ausgewertet?"], sources: ["Schlüsselquellen", "Bestände, Editionen, Zeitschriften"], contribution: ["Beitrag", "Was wissen wir danach, was wir vorher nicht wussten?"], limits: ["Abgrenzung", "Was bleibt außen vor?"]
};
export const goTo = (id, target) => "#/p/" + id + (target && target !== "ueberblick" ? "/" + target : "");
export const stepList = (id, steps) => '<ol class="steps">' + steps.map((s) => '<li><a href="' + goTo(id, s.go) + '"><strong>' + esc(s.text) + "</strong><small>" + esc(s.why) + "</small></a></li>").join("") + "</ol>";

export function overview(root, projectId) {
  const project = projectById(projectId), c = project.researchConcept || {};
  const filled = Object.keys(concept).filter((k) => clean(c[k])).length;
  const saving = new Map();
  root.innerHTML = '<div class="overview"><div class="brief"><label class="question"><span>Forschungsfrage</span><textarea rows="1" data-f="question" placeholder="Welche Frage soll diese Arbeit beantworten?">' + esc(c.question || project.researchQuestion) + '</textarea></label><label class="field wide-text"><span>These oder Ziel</span><textarea rows="1" data-f="paperGoal" placeholder="Was wollen Sie zeigen?">' + esc(project.paperGoal) + '</textarea></label><label class="field wide-text"><span>Annahme, die geprüft wird</span><textarea rows="1" data-f="hypothesis">' + esc(project.hypothesis) + '</textarea></label><details class="concept"' + (filled && filled < 9 ? " open" : "") + "><summary>Konzept ausarbeiten <small>" + filled + " von 9 Punkten</small></summary>" + Object.entries(concept).map(([k, [label, hint]]) => '<label class="field wide-text"><span>' + label + '</span><textarea rows="1" data-c="' + k + '" placeholder="' + hint + '">' + esc(c[k]) + "</textarea></label>").join("") + '</details><label class="field wide-text"><span>Gliederung</span><textarea rows="3" data-f="outline" placeholder="1. Einleitung&#10;2. Forschungsstand&#10;2.1 …">' + esc(project.outline) + '</textarea></label><label class="field wide-text"><span>Notizen</span><textarea rows="3" data-f="notes" placeholder="Gedanken, Gespräche, offene Punkte">' + esc(project.notes) + '</textarea></label><section class="ai-panel" data-advice></section></div><aside class="aside"><section><h2>Als Nächstes</h2><div data-steps></div></section><section class="facts-form"><h2>Eckdaten</h2>' + choice("Phase", "status", phases, project.status) + field("Abgabe", "deadline", project.deadline, 'type="date"') + choice("Art", "projectType", types, project.projectType) + field("Fach", "subject", project.subject) + field("Schlagwörter", "tags", (project.tags || []).join(", "), 'placeholder="mit Komma getrennt"') + '</section><section data-zotero></section><button type="button" class="btn plain" data-more>Bericht, Kopie, Archiv ' + icon("down") + "</button></aside></div>";
  const save = (key, body) => { clearTimeout(saving.get(key)?.timer); saving.set(key, { body, timer: setTimeout(async () => { saving.delete(key); try { Object.assign(project, await patchProject(projectId, body())); changed("title"); steps(); } catch (error) { fail(error); } }, 700) }); };
  $$("textarea", root).forEach((t) => {
    grow(t);
    t.addEventListener("input", () => {
      grow(t);
      const f = t.dataset.f;
      if (t.dataset.c) save("c" + t.dataset.c, () => ({ researchConcept: { [t.dataset.c]: t.value } }));
      else if (f === "question") save(f, () => ({ researchQuestion: t.value, researchConcept: { question: t.value } }));
      else save(f, () => ({ [f]: t.value }));
    });
  });
  $("details", root).addEventListener("toggle", (e) => $$("textarea", e.target).forEach(grow));
  $$(".facts-form input,.facts-form select", root).forEach((i) => i.addEventListener("change", () => save(i.name, () => ({ [i.name]: i.value }))));
  const steps = async () => {
    const box = $("[data-steps]", root); if (!box) return;
    const [material, paper] = await Promise.all([loadMaterial(projectId), paperInfo(projectId)]);
    const list = nextSteps({ project: projectById(projectId), material, paper }).slice(0, 4);
    box.innerHTML = list.length ? stepList(projectId, list) : '<p class="soft">Nichts Dringendes offen.</p>';
  };
  steps().catch(fail);
  const zotero = () => {
    const z = project.zotero || {}, box = $("[data-zotero]", root); if (!box) return;
    box.innerHTML = "<h2>Zotero</h2><p>" + (z.collectionKey ? "Verbunden mit der Sammlung „" + esc(z.collectionName || project.name) + "“." : "Noch keine Sammlung. Das Zotero-Plugin legt sie beim nächsten Abgleich an.") + (state.zotero.available ? "" : " Zotero läuft gerade nicht.") + '</p><button type="button" class="link">Jetzt abgleichen</button>';
    $("button", box).onclick = () => api("/api/projects/" + projectId + "/zotero-collection/request", { method: "POST", body: {} }).then(() => toast(state.zotero.available ? "Das Plugin gleicht innerhalb einer halben Minute ab." : "Vorgemerkt. Der Abgleich läuft, sobald Zotero offen ist.")).catch(fail);
  };
  zotero();
  aiAdvice($("[data-advice]", root), {
    doc: vaultDocument(projectId, "ki"),
    gather: async () => {
      const [material, paper] = await Promise.all([loadMaterial(projectId), paperInfo(projectId)]), now = projectById(projectId);
      // Verworfenes, NARA-Kennungen ohne Inhalt und eigene Notizen bleiben draußen.
      const items = material.filter((m) => m.status !== "verworfen" && !m.linkOnly).slice(0, 80);
      return { items, prompt: projectPrompt({ project: now, items, cited: paper?.cited, tasks: (now.tasks || []).filter((t) => t.status !== "done").map((t) => t.title) }) };
    },
    addTask: async (title) => { await api("/api/projects/" + projectId + "/tasks", { method: "POST", body: { title, body: "Aus der KI-Einschätzung.", status: "open", priority: "normal", dueDate: "", referenceKeys: [] } }); await loadProjects(); },
    open: async (id) => { const item = (await loadMaterial(projectId)).find((m) => m.id === id); item ? openItem(projectId, item) : toast("Der Titel liegt nicht mehr im Handapparat."); },
    search: (q) => { location.hash = goTo(projectId, "recherche/literatur/" + encodeURIComponent(q)); }
  });
  $("[data-more]", root).onclick = (e) => menu(e.currentTarget, projectMenu(project));
  return { reload: () => steps().catch(fail), leave: () => { for (const { timer, body } of saving.values()) { clearTimeout(timer); patchProject(projectId, body()).then(() => changed("title")).catch(fail); } } };
}

export function projectMenu(project) {
  const archived = Boolean(project.archivedAt);
  const report = async (format) => { const r = await fetch(BASE + "/api/projects/" + project.id + "/report?format=" + format); if (!r.ok) throw new Error("Der Bericht ließ sich nicht erstellen."); download("Projektbericht." + format, await r.blob(), r.headers.get("Content-Type")); };
  return [
    ["Umbenennen", () => dialog({ title: "Projekt umbenennen", body: field("Name", "name", project.name, "required autofocus"), actions: [["Umbenennen", "ok"]], submit: async (d) => { Object.assign(project, await patchProject(project.id, { name: d.name })); changed("title"); } })],
    ["Projektbericht (HTML)", () => report("html")], ["Projektbericht (PDF)", () => report("pdf")], ["-"],
    ["Kopie anlegen", async () => { const copy = await api("/api/projects/" + project.id + "/duplicate", { method: "POST", body: {} }); await loadProjects(); location.hash = goTo(copy.id); toast("Kopie angelegt. Text und lokale Funde bleiben beim Original."); }],
    archived ? ["Wieder aktivieren", async () => { await api("/api/projects/" + project.id + "/restore", { method: "POST", body: {} }); await loadProjects(); toast("Projekt ist wieder aktiv."); }] : ["Archivieren", async () => { await api("/api/projects/" + project.id + "/archive", { method: "POST", body: {} }); await loadProjects(); location.hash = "#/start"; toast("Archiviert. Unter „Archiv“ bleibt alles lesbar."); }],
    ["In den Papierkorb", async () => { if (!(await confirmDialog("„" + project.name + "“ in den Papierkorb?", "Das Projekt lässt sich dort wiederherstellen. Zotero bleibt unverändert.", "In den Papierkorb"))) return; await api("/api/projects/" + project.id, { method: "DELETE" }); await loadProjects(); location.hash = "#/start"; toast("Liegt im Papierkorb."); }, "danger"]
  ];
}

export async function deleteForever(project) {
  dialog({
    title: "„" + project.name + "“ endgültig löschen?", body: '<p>Projektdaten, Text, frühere Fassungen und Handapparat werden gelöscht und lassen sich nicht wiederherstellen. Zotero bleibt unverändert.</p><label class="check"><input type="checkbox" name="files"><span>Auch den Projektordner mit allen Dateien löschen</span></label>', actions: [["Abbrechen", ""], ["Endgültig löschen", "ok", "danger"]],
    submit: async (d) => { await api("/api/projects/" + project.id + "?permanent=true&deleteProjectFiles=" + Boolean(d.files), { method: "DELETE" }); forgetDocuments(project.id); toast("Gelöscht."); changed("trash"); }
  });
}

/* --- Aufgaben ------------------------------------------------------------ */
const columns = { open: "Offen", in_progress: "In Arbeit", blocked: "Wartet", done: "Erledigt" };
const priorities = { high: "hoch", normal: "normal", low: "niedrig" };

export function tasks(root, projectId) {
  const path = "/api/projects/" + projectId + "/tasks";
  const project = () => projectById(projectId);
  const list = () => project().tasks || [];
  const draw = () => {
    const now = list();
    root.innerHTML = '<form class="quick-task"><input name="title" placeholder="Neue Aufgabe" aria-label="Neue Aufgabe" required><button class="btn" type="submit">Hinzufügen</button></form><div class="board">' + Object.entries(columns).map(([k, label]) => { const items = now.filter((t) => t.status === k).sort((a, b) => (a.dueDate || "9999").localeCompare(b.dueDate || "9999")); return '<section class="column" data-column="' + k + '"><h2>' + label + " <span>" + items.length + "</span></h2>" + items.map((t) => { const days = daysUntil(t.dueDate), done = (t.checklist || []).filter((c) => c.done).length; return '<article class="task" draggable="true" data-id="' + t.id + '"><button type="button" class="task-main">' + esc(t.title) + "</button><p>" + [t.priority === "high" ? '<span class="flag warn">wichtig</span>' : "", days !== null && k !== "done" ? '<span class="' + (days < 0 ? "late" : "") + '">' + dueText(days) + "</span>" : "", t.checklist?.length ? done + "/" + t.checklist.length : "", t.githubIssueUrl ? '<a target="_blank" rel="noreferrer" href="' + href(t.githubIssueUrl) + '">Issue ' + esc(t.githubIssueNumber) + "</a>" : ""].filter(Boolean).join(" ") + "</p></article>"; }).join("") + "</section>"; }).join("") + "</div>";
    $("form", root).onsubmit = async (e) => { e.preventDefault(); const title = e.target.elements.title.value.trim(); if (!title) return; try { await api(path, { method: "POST", body: { title, body: "", status: "open", priority: "normal", dueDate: "", referenceKeys: [] } }); await again(); $("form input", root).focus(); } catch (error) { fail(error); } };
  };
  const again = async () => { await loadProjects(); draw(); };
  root.onclick = (e) => { const card = e.target.closest(".task"); if (card && !e.target.closest("a")) openTask(list().find((t) => t.id === card.dataset.id)); };
  root.ondragstart = (e) => { const c = e.target.closest(".task"); if (c) e.dataTransfer.setData("text/plain", c.dataset.id); };
  root.ondragover = (e) => { if (e.target.closest(".column")) e.preventDefault(); };
  root.ondrop = (e) => { const c = e.target.closest(".column"), id = e.dataTransfer.getData("text/plain"); if (!c || !list().some((t) => t.id === id)) return; e.preventDefault(); api(path + "/" + id, { method: "PATCH", body: { status: c.dataset.column } }).then(again).catch(fail); };

  function openTask(task) {
    const material = (project().references || []);
    dialog({
      title: task.title, wide: true, actions: [["Speichern", "ok"]],
      body: field("Aufgabe", "title", task.title, "required") + '<div class="grid-3">' + choice("Stand", "status", columns, task.status) + choice("Wichtigkeit", "priority", priorities, task.priority) + field("Fällig am", "dueDate", task.dueDate, 'type="date"') + "</div>" + area("Beschreibung", "body", task.body, 3) + '<section><h3>Teilschritte</h3><div data-checks></div><div class="add-line"><input data-new-check placeholder="Teilschritt hinzufügen" aria-label="Teilschritt hinzufügen"><button type="button" class="btn plain" data-add-check>Hinzufügen</button></div></section>' + (material.length ? '<details><summary>Dazugehörige Titel</summary><div class="check-list">' + material.map((r) => '<label><input type="checkbox" name="ref" value="' + esc(r.zoteroKey) + '"' + ((task.referenceKeys || []).includes(r.zoteroKey) ? " checked" : "") + "><span>" + esc(r.title) + "</span></label>").join("") + "</div></details>" : "") + '<section><h3>Verlauf</h3><div class="add-line"><input data-new-note placeholder="Notiz hinzufügen" aria-label="Notiz hinzufügen"><button type="button" class="btn plain" data-add-note>Hinzufügen</button></div><ul class="log" data-log></ul></section>' + (task.githubIssueUrl ? "" : '<button type="button" class="link" data-issue>Als GitHub-Issue veröffentlichen</button>'),
      ready: (form) => {
        const current = () => list().find((t) => t.id === task.id) || task;
        const show = () => {
          const t = current();
          $("[data-checks]", form).innerHTML = (t.checklist || []).map((c) => '<label class="check"><input type="checkbox" data-c="' + c.id + '"' + (c.done ? " checked" : "") + "><span>" + esc(c.title) + "</span></label>").join("");
          $("[data-log]", form).innerHTML = [...(t.comments || []), ...(t.events || [])].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 30).map((x) => "<li><small>" + esc(showDate(x.createdAt)) + "</small>" + esc(x.message) + "</li>").join("");
        };
        show();
        const post = (suffix, input, key) => async () => { const v = input.value.trim(); if (!v) return; try { await api(path + "/" + task.id + suffix, { method: "POST", body: { [key]: v } }); input.value = ""; await again(); show(); } catch (error) { fail(error); } };
        const link = (input, button, run) => { button.onclick = run; input.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); run(); } }; };
        const check = $("[data-new-check]", form), note = $("[data-new-note]", form);
        link(check, $("[data-add-check]", form), post("/checklist", check, "title")); link(note, $("[data-add-note]", form), post("/comments", note, "message"));
        $("[data-checks]", form).onchange = async (e) => { try { await api(path + "/" + task.id + "/checklist/" + e.target.dataset.c, { method: "PATCH", body: { done: e.target.checked } }); await again(); } catch (error) { fail(error); } };
        const issue = $("[data-issue]", form);
        if (issue) issue.onclick = async () => { if (!(await confirmDialog("Als GitHub-Issue veröffentlichen?", "Titel und Beschreibung werden an GitHub übertragen und sind dort für alle sichtbar, die das Repository sehen können.", "Veröffentlichen", ""))) return; try { await api(path + "/" + task.id + "/github-issue", { method: "POST", body: {} }); await again(); issue.remove(); toast("Issue angelegt."); } catch (error) { fail(error); } };
      },
      submit: async (d, _, form) => { await api(path + "/" + task.id, { method: "PATCH", body: { title: d.title, body: d.body, status: d.status, priority: d.priority, dueDate: d.dueDate, referenceKeys: $$('[name="ref"]:checked', form).map((i) => i.value) } }); await again(); }
    });
  }
  draw();
  return { reload: () => {} };
}
export { count };
