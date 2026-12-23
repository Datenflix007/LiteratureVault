// Handapparat: alles, was für ein Projekt bereitliegt. Als Leiste neben
// Recherche und Text, als eigene Ansicht und als Dialog für einen Titel.
import { $, $$, area, choice, confirmDialog, copy, count, dialog, download, esc, fail, field, fileName, href, icon, menu, showDate, toast } from "./ui.js";
import { api, vaultFetch, vaultJson } from "./net.js";
import { addMaterial, changed, loadMaterial, loadProjects, projectById, removeMaterial, state, updateMaterial, vaultDocument } from "./store.js";
import { bibliography, citeDefaults, formatFull, formatShort, missingFields, parseBibtex, toBibtex } from "./cite.js";
import { crossrefWork, dnbWork, marcRecords, typeNames, worksCsv } from "./works.js";
import { clean, splitName } from "./names.js";

export const statusNames = { offen: "zu prüfen", geprueft: "geprüft", verworfen: "verworfen" };
export const kindNames = { source: "Quelle", literature: "Literatur" };

const creators = (item) => (item.authors || []).slice(0, 3).map((n) => splitName(n).lastName).join(", ") + ((item.authors || []).length > 3 ? " u. a." : "");
export const originLine = (item) => (item.archive?.reference || item.archive?.institution ? [item.archive.institution, item.archive.collection, item.archive.reference].filter(Boolean).join(", ") : [creators(item), item.container && "in: " + item.container, [item.volume, item.issue && "H. " + item.issue].filter(Boolean).join(", "), item.place, item.year].filter(Boolean).join(", "));

/** Fehlende Angaben über DOI (Crossref) oder ISBN (DNB) nachschlagen. Vorhandenes bleibt stehen. */
export async function completeItem(item) {
  let found = null;
  if (item.doi) {
    const data = await vaultJson("https://api.crossref.org/v1/works?" + new URLSearchParams({ filter: "doi:" + item.doi, rows: "1" }));
    const raw = data.message?.items?.[0];
    if (raw) found = crossrefWork(raw, { names: raw.author?.length ? [[raw.author[0].family, raw.author[0].given].filter(Boolean).join(", ") || raw.author[0].name] : [""] });
  } else if (item.isbn) {
    const xml = await vaultFetch("https://services.dnb.de/sru/dnb?" + new URLSearchParams({ version: "1.1", operation: "searchRetrieve", query: "isbn=" + item.isbn.replace(/[^\dX]/gi, ""), recordSchema: "MARC21-xml", maximumRecords: "1" }));
    const record = marcRecords(xml)[0];
    if (record) found = dnbWork(record, { names: [record.get("100", "a")[0] || record.get("700", "a")[0] || ""] });
  }
  if (!found) return {};
  const fields = {};
  for (const key of ["container", "volume", "issue", "pages", "place", "publisher", "year", "edition", "series", "doi", "isbn"]) if (!item[key] && found[key]) fields[key] = String(found[key]);
  if (!item.authors?.length && found.authors.length) fields.authors = found.authors;
  if (["article", "collection", "thesis"].includes(found.type) && item.type === "book" && !item.isbn) fields.type = found.type;
  return fields;
}

/** Übernehmen mit Rückmeldung; ergänzt lückenhafte Titel still im Hintergrund. */
export async function take(projectId, items) {
  const fresh = await addMaterial(projectId, items);
  toast(fresh.length ? count(fresh.length, "Titel liegt", "Titel liegen") + " jetzt " + (projectId ? "im Handapparat." : "auf der Merkliste.") : "Liegt schon bereit.", fresh.length ? { action: "Rückgängig", onAction: () => Promise.all(fresh.map((i) => removeMaterial(projectId, i.id))).catch(fail) } : {});
  for (const item of fresh.slice(0, 5)) {
    if (!(item.doi || item.isbn) || !missingFields(item).length) continue;
    completeItem(item).then((fields) => Object.keys(fields).length && updateMaterial(projectId, item, fields)).catch(() => {});
  }
  return fresh;
}

const zoteroTypes = { book: "book", article: "journalArticle", newspaper: "newspaperArticle", collection: "bookSection", thesis: "thesis", web: "webpage", archive: "document", object: "document", journal: "book" };
export async function sendToZotero(projectId, item) {
  const now = new Date().toISOString().slice(0, 10);
  const result = {
    resultId: item.resultId || "", title: item.title, authors: item.authors || [], publicationYear: item.date || item.year || "", itemType: zoteroTypes[item.type] || "document", publicationTitle: item.container || "", volume: item.volume || "", issue: item.issue || "", pages: item.pages || "",
    publisher: item.publisher || "", place: item.place || "", doi: item.doi || "", isbn: item.isbn ? [item.isbn] : [], issn: [], sourceUrl: item.url || "", abstract: item.abstract || "", keywords: [], language: item.language || "",
    archive: item.archive?.institution || "", archiveLocation: [item.archive?.collection, item.archive?.reference].filter(Boolean).join(", "), libraryCatalog: item.provenance?.sourceName || "", accessDate: item.url ? (item.provenance?.retrievedAt || now).slice(0, 10) : ""
  };
  const answer = await api("/api/projects/" + projectId + "/research/import-zotero", { method: "POST", body: { kind: item.kind, result } });
  await updateMaterial(projectId, item, { zoteroKey: answer.zoteroKey });
  return answer;
}

async function sendMany(projectId, items) {
  let done = 0;
  const failed = [];
  for (const item of items) {
    toast("Lege in Zotero ab: " + (done + failed.length + 1) + " von " + items.length);
    try { await sendToZotero(projectId, item); done += 1; } catch (error) { failed.push(error.message); if (/nicht erreichbar|Zotero läuft/.test(error.message)) break; }
  }
  if (done) { await api("/api/projects/" + projectId + "/zotero-collection/request", { method: "POST", body: {} }); await loadProjects(); }
  failed.length ? toast(done + " abgelegt, " + (items.length - done) + " nicht: " + failed[0], { error: true }) : toast(count(done, "Titel liegt", "Titel liegen") + " in Zotero.");
}

/** Dialog für einen Titel: Angaben, Prüfstand, Notiz, Zotero. */
export function openItem(projectId, item, { onChange } = {}) {
  const archival = item.type === "archive" || item.type === "object";
  const a = item.archive || {};
  const missing = missingFields(item);
  const fields = [
    '<div class="row"><fieldset class="segment"><legend>Gehört zu</legend>' + Object.entries(kindNames).map(([k, v]) => '<label><input type="radio" name="kind" value="' + k + '"' + (item.kind === k ? " checked" : "") + "><span>" + v + "</span></label>").join("") + '</fieldset><fieldset class="segment"><legend>Stand</legend>' + Object.entries(statusNames).map(([k, v]) => '<label><input type="radio" name="status" value="' + k + '"' + ((item.status || "offen") === k ? " checked" : "") + "><span>" + v + "</span></label>").join("") + "</fieldset></div>",
    area("Notiz", "note", item.note, 2, 'placeholder="Warum ist das wichtig? Was ist unsicher?"')
  ];
  if (item.inZotero && !item.partial) fields.push('<p class="citation">' + esc(formatFull(item)) + '.</p><p class="soft">Die Titelangaben kommen aus Zotero und werden dort bearbeitet.</p>');
  else {
    fields.push(area("Titel", "title", item.title, 2, "required"), '<div class="grid-2">' + choice("Art", "type", typeNames, item.type) + field("Kurztitel für Fußnoten", "shortTitle", item.shortTitle) + "</div>");
    fields.push(archival ? field("Archiv oder Einrichtung", "institution", a.institution) + '<div class="grid-2">' + field("Bestand", "collection", a.collection) + field("Signatur", "reference", a.reference) + field("Datierung", "date", item.date) + field("Link", "url", item.url, 'type="url"') + "</div>"
      : field("Autor:innen", "authors", (item.authors || []).join("; "), 'placeholder="Nachname, Vorname; Nachname, Vorname"') + field(item.type === "newspaper" ? "Zeitung" : "Zeitschrift oder Sammelband", "container", item.container) + (item.type === "newspaper" ? field("Erscheinungstag", "date", item.date, 'placeholder="1929-06-07"') : "") + '<div class="grid-4">' + field("Band", "volume", item.volume) + field("Heft", "issue", item.issue) + field("Seiten", "pages", item.pages) + field("Jahr", "year", item.year) + "</div>" + '<div class="grid-2">' + field("Ort", "place", item.place) + field("Verlag", "publisher", item.publisher) + field("DOI", "doi", item.doi) + field("ISBN", "isbn", item.isbn) + "</div>" + field("Link", "url", item.url, 'type="url"'));
  }
  const facts = [...(item.details || []), item.person && "Gefunden bei der Suche nach " + item.person, item.provenance?.sourceName && "Nachgewiesen über " + item.provenance.sourceName + (item.provenance.retrievedAt ? ", abgerufen am " + showDate(item.provenance.retrievedAt) : "")].filter(Boolean);
  const links = [item.url && '<a class="btn plain" target="_blank" rel="noreferrer" href="' + href(item.url) + '">' + icon("open") + "Original öffnen</a>", item.zoteroKey && '<a class="btn plain" href="zotero://select/library/items/' + esc(item.zoteroKey) + '">In Zotero zeigen</a>', !item.inZotero && (item.doi || item.isbn) && missing.length ? '<button type="button" class="btn plain" data-complete>Fehlende Angaben nachschlagen</button>' : ""].filter(Boolean).join("");
  const actions = [["Entfernen", "loeschen", "quiet-danger"], ...(projectId && !item.zoteroKey ? [["Speichern und in Zotero ablegen", "zotero", "plain"]] : []), ["Speichern", "ok"]];
  if (item.inZotero && !vaultDocument(projectId || "allgemein", "handapparat").data?.items.some((i) => i.id === item.id)) actions.shift();
  dialog({
    title: item.title, wide: true, actions,
    body: (missing.length && !item.inZotero ? '<p class="note-line">' + icon("warn") + "Für ein vollständiges Zitat fehlt: " + esc(missing.join(", ")) + ".</p>" : "") + '<div class="btn-row">' + links + "</div>" + fields.join("") + ((item.pro?.length || item.contra?.length) ? evidence(item) : "") + (facts.length ? '<div class="facts">' + facts.map((f) => "<p>" + esc(f) + "</p>").join("") + "</div>" : ""),
    ready: (form) => { const b = $("[data-complete]", form); if (b) b.onclick = async () => { b.disabled = true; try { const found = await completeItem(item); let n = 0; for (const [k, v] of Object.entries(found)) { const input = form.elements[k]; if (input && (!input.value || k === "type")) { input.value = Array.isArray(v) ? v.join("; ") : v; n += 1; } } toast(n ? count(n, "Angabe", "Angaben") + " ergänzt. Bitte prüfen und speichern." : "Dort steht nichts Zusätzliches."); } catch (error) { fail(error); } finally { b.disabled = false; } }; },
    submit: async (data, action) => {
      if (action === "loeschen") { await removeMaterial(projectId, item.id); toast("Aus dem Handapparat entfernt." + (item.zoteroKey ? " In Zotero bleibt der Titel." : ""), { action: "Rückgängig", onAction: () => addMaterial(projectId, [item]).catch(fail) }); onChange?.(); return; }
      const next = { kind: data.kind, status: data.status, note: data.note.trim() };
      if (data.title !== undefined) {
        for (const key of ["title", "type", "shortTitle", "container", "volume", "issue", "pages", "year", "place", "publisher", "doi", "isbn", "url", "date"]) if (data[key] !== undefined) next[key] = clean(data[key]);
        if (data.authors !== undefined) next.authors = data.authors.split(/;|\n/).map(clean).filter(Boolean);
        if (data.institution !== undefined) { next.archive = { institution: clean(data.institution), collection: clean(data.collection), reference: clean(data.reference) }; next.year = (/\d{4}/.exec(next.date) || [""])[0]; }
      }
      const entry = await updateMaterial(projectId, item, next);
      if (action === "zotero") { const answer = await sendToZotero(projectId, entry); await api("/api/projects/" + projectId + "/zotero-collection/request", { method: "POST", body: {} }); toast(answer.created ? "In Zotero abgelegt." : "War schon in Zotero und ist jetzt verknüpft."); } else toast("Gespeichert.");
      onChange?.();
    }
  });
}

export const evidence = (item) => '<ul class="evidence">' + (item.pro || []).map((t) => '<li class="pro">' + esc(t) + "</li>").join("") + (item.contra || []).map((t) => '<li class="contra">' + esc(t) + "</li>").join("") + "</ul>";

export function newItem(projectId, preset = {}) {
  const item = { id: "e:" + crypto.randomUUID(), kind: "source", type: "archive", title: "", authors: [], archive: { institution: "", collection: "", reference: "" }, status: "offen", ...preset };
  dialog({
    title: preset.archive?.institution ? "Fund aus „" + preset.archive.institution + "“ eintragen" : "Titel von Hand eintragen", actions: [["Abbrechen", ""], ["Weiter", "ok"]],
    body: choice("Art", "type", typeNames, item.type) + area("Titel oder Beschreibung", "title", "", 2, "required autofocus") + (item.url ? "<p class=\"soft\">Archiv, Suchanfrage und Datum werden mit übernommen. Signatur und Link ergänzen Sie im nächsten Schritt.</p>" : ""),
    submit: async (data) => {
      const entry = { ...item, title: clean(data.title), type: data.type, kind: ["archive", "object"].includes(data.type) ? "source" : "literature" };
      if (!["archive", "object"].includes(data.type)) entry.archive = null;
      await addMaterial(projectId, [entry]);
      setTimeout(() => openItem(projectId, entry), 0);
    }
  });
}

export function zoteroPicker(projectId) {
  let timer = 0, results = [];
  dialog({
    title: "Aus Zotero hinzufügen", actions: [], wide: true, body: field("Titel, Name oder Stichwort", "q", "", 'autofocus autocomplete="off" placeholder="Ganze Zotero-Bibliothek durchsuchen"') + '<div class="pick-list" aria-live="polite"></div>',
    ready: (form) => {
      const list = $(".pick-list", form);
      form.elements.q.oninput = () => {
        clearTimeout(timer);
        timer = setTimeout(async () => {
          const q = form.elements.q.value.trim();
          if (q.length < 2) { list.innerHTML = ""; return; }
          try { results = await api("/api/zotero/items?limit=30&q=" + encodeURIComponent(q)); } catch (error) { list.innerHTML = '<p class="soft">' + esc(error.message) + "</p>"; return; }
          list.innerHTML = results.length ? results.map((r, i) => '<div class="pick"><div><strong class="work">' + esc(r.title) + "</strong><small>" + esc([r.creators, r.year].filter(Boolean).join(", ")) + '</small></div><button type="button" class="btn plain" data-add="' + i + '" data-kind="literature">Literatur</button><button type="button" class="btn plain" data-add="' + i + '" data-kind="source">Quelle</button></div>').join("") : '<p class="soft">In Zotero steht nichts Passendes.</p>';
        }, 250);
      };
      list.onclick = async (event) => {
        const b = event.target.closest("[data-add]");
        if (!b) return;
        b.closest(".pick").querySelectorAll("button").forEach((x) => { x.disabled = true; });
        try { await api("/api/projects/" + projectId + "/references", { method: "POST", body: { zoteroKey: results[b.dataset.add].zoteroKey, kind: b.dataset.kind } }); await loadProjects(); await loadMaterial(projectId, true); b.textContent = "Hinzugefügt"; changed("material"); } catch (error) { fail(error); b.disabled = false; }
      };
    }
  });
}

/** Leiste neben Recherche und Text. Im Text fügt ein Klick das Zitat ein. */
export function materialRail(root, projectId, { onCite, cited = () => new Set() } = {}) {
  let items = [], needle = "", kind = "";
  root.innerHTML = '<header class="rail-head"><h2>' + (projectId ? "Handapparat" : "Merkliste") + '</h2><button type="button" class="icon-btn" data-add aria-label="Titel hinzufügen" title="Titel hinzufügen">' + icon("plus") + '</button></header><div class="rail-tools"><input type="search" placeholder="Filtern" aria-label="Handapparat filtern"><div class="mini-tabs" role="group" aria-label="Auswahl"><button type="button" data-kind="" aria-pressed="true">Alle</button><button type="button" data-kind="source" aria-pressed="false">Quellen</button><button type="button" data-kind="literature" aria-pressed="false">Literatur</button></div></div><div class="rail-list"></div>';
  const list = $(".rail-list", root);
  const draw = () => {
    const used = cited(), q = needle.toLowerCase();
    const shown = items.filter((i) => i.status !== "verworfen" && (!kind || i.kind === kind) && (!q || (i.title + " " + (i.authors || []).join(" ") + " " + originLine(i)).toLowerCase().includes(q))).sort((a, b) => (b.addedAt || "").localeCompare(a.addedAt || "") || a.title.localeCompare(b.title, "de"));
    list.innerHTML = shown.length ? shown.map((i) => '<button type="button" class="card-line ' + i.kind + '" data-id="' + esc(i.id) + '"' + (onCite ? ' title="Zitieren"' : "") + '><span class="work">' + esc(i.title) + "</span><small>" + esc(originLine(i)) + "</small>" + (i.status === "offen" && i.kind === "source" ? '<em class="flag">zu prüfen</em>' : "") + (used.has(i.id) ? '<em class="flag used">zitiert</em>' : "") + "</button>").join("")
      : '<p class="empty-rail">' + (items.length ? "Nichts passt zum Filter." : projectId ? "Noch leer. Übernommene Treffer und die Titel aus der Zotero-Sammlung des Projekts erscheinen hier." : "Noch leer. Treffer ohne Projekt landen hier.") + "</p>";
  };
  const load = async () => { items = await loadMaterial(projectId); draw(); };
  $("input", root).oninput = (e) => { needle = e.target.value; draw(); };
  $$("[data-kind]", $(".mini-tabs", root)).forEach((b) => { b.onclick = () => { kind = b.dataset.kind; $$("[data-kind]", $(".mini-tabs", root)).forEach((x) => x.setAttribute("aria-pressed", x === b)); draw(); }; });
  $("[data-add]", root).onclick = (e) => menu(e.currentTarget, [...(projectId ? [["Aus Zotero hinzufügen", () => zoteroPicker(projectId)]] : []), ["Von Hand eintragen", () => newItem(projectId)]]);
  list.onclick = (e) => { const b = e.target.closest("[data-id]"); const item = b && items.find((i) => i.id === b.dataset.id); if (item) onCite ? onCite(item) : openItem(projectId, item); };
  if (onCite) list.oncontextmenu = (e) => { const b = e.target.closest("[data-id]"); if (b) { e.preventDefault(); openItem(projectId, items.find((i) => i.id === b.dataset.id)); } };
  load().catch(fail);
  return { reload: () => load().catch(fail), redraw: draw, items: () => items };
}

function gedcom(items) {
  const line = (level, tag, value) => { const v = clean(value).replace(/@/g, "@@"); const out = [level + " " + tag + (v ? " " + v.slice(0, 200) : "")]; for (let i = 200; i < v.length; i += 200) out.push(level + 1 + " CONC " + v.slice(i, i + 200)); return out; };
  const people = new Map();
  items.filter((i) => i.person && ["archive", "object"].includes(i.type)).forEach((i) => people.set(i.person, [...(people.get(i.person) || []), i]));
  const ids = new Map([...people.values()].flat().map((i, n) => [i.id, "@S" + (n + 1) + "@"]));
  const out = ["0 HEAD", "1 SOUR LiteratureVault", "1 GEDC", "2 VERS 5.5.1", "2 FORM LINEAGE-LINKED", "1 CHAR UTF-8"];
  [...people].forEach(([name, list], n) => { const p = splitName(name); out.push("0 @I" + (n + 1) + "@ INDI", ...line(1, "NAME", p.firstName + " /" + p.lastName + "/"), ...line(1, "NOTE", "Gesuchte Person. Die Quellen sind Fundstellen; ob sie diese Person betreffen, muss geprüft werden.")); list.forEach((i) => { out.push("1 SOUR " + ids.get(i.id)); if (i.note) out.push(...line(2, "NOTE", i.note)); }); });
  [...people.values()].flat().forEach((i) => out.push("0 " + ids.get(i.id) + " SOUR", ...line(1, "TITL", i.title), ...line(1, "PUBL", formatFull(i))));
  return [...out, "0 TRLR"].join("\r\n") + "\r\n";
}

async function importFile(projectId) {
  const input = document.createElement("input");
  input.type = "file"; input.accept = ".bib,.json";
  input.onchange = async () => {
    try {
      const text = await input.files[0].text();
      let items = [];
      if (/^\s*[{[]/.test(text)) {
        const data = JSON.parse(text);
        if (data.format !== "archive-tracer-folder") throw new Error("Diese JSON-Datei ist keine Recherchemappe aus archive-tracer.");
        items = data.entries.map((e) => ({ id: "at:" + e.id, kind: "source", type: "archive", title: e.title, authors: [], date: e.dateRange || "", year: (/\d{4}/.exec(e.dateRange || "") || [""])[0], url: e.provenance.url, details: e.details || [], archive: { institution: e.provenance.institution, collection: e.provenance.collection, reference: e.provenance.reference }, provenance: { sourceName: e.provenance.sourceName, retrievedAt: e.provenance.retrievedAt, query: e.provenance.query }, person: e.personLabel, note: e.note || "" }));
      } else items = parseBibtex(text);
      if (!items.length) throw new Error("In der Datei stehen keine Titel.");
      await take(projectId, items);
    } catch (error) { fail(error); }
  };
  input.click();
}

/** Vollansicht: ordnen, prüfen, ablegen, exportieren. */
export function materialView(root, projectId, { cited }) {
  let items = [], needle = "", filter = "alle";
  const project = projectById(projectId);
  root.innerHTML = '<div class="toolbar"><input type="search" placeholder="Titel, Name, Signatur oder Notiz" aria-label="Material filtern"><label class="inline">Zeigen <select>' + Object.entries({ alle: "alles", offen: "zu prüfen", luecken: "mit fehlenden Angaben", unzitiert: "noch nicht zitiert", lokal: "nicht in Zotero", verworfen: "verworfen" }).map(([k, v]) => '<option value="' + k + '">' + v + "</option>").join("") + '</select></label><span class="spacer"></span><button type="button" class="btn plain" data-export>Exportieren</button><button type="button" class="btn" data-add>' + icon("plus") + 'Hinzufügen</button></div><div class="material"></div>';
  const list = $(".material", root);
  const draw = () => {
    const q = needle.toLowerCase();
    const test = { alle: (i) => i.status !== "verworfen", offen: (i) => i.status === "offen", luecken: (i) => i.status !== "verworfen" && missingFields(i).length, unzitiert: (i) => i.status !== "verworfen" && !cited.has(i.id), lokal: (i) => !i.zoteroKey && i.status !== "verworfen", verworfen: (i) => i.status === "verworfen" }[filter];
    const shown = items.filter((i) => test(i) && (!q || (i.title + " " + (i.authors || []).join(" ") + " " + originLine(i) + " " + (i.note || "") + " " + (i.person || "")).toLowerCase().includes(q)));
    const local = shown.filter((i) => !i.zoteroKey && i.status !== "verworfen");
    const group = (kind, title) => {
      const rows = shown.filter((i) => i.kind === kind).sort((a, b) => originLine(a).localeCompare(originLine(b), "de", { numeric: true }));
      return '<section class="shelf ' + kind + '"><h2>' + title + " <span>" + rows.length + "</span></h2>" + (rows.length ? rows.map((i) => {
        const missing = missingFields(i);
        return '<article class="entry" data-id="' + esc(i.id) + '"><button type="button" class="entry-main" data-open><span class="work">' + esc(i.title) + "</span><small>" + esc(originLine(i)) + "</small>" + (i.note ? '<span class="entry-note">' + esc(i.note) + "</span>" : "") + "</button>" + '<div class="entry-state">' + (missing.length ? '<span class="flag warn" title="Für ein vollständiges Zitat">' + esc(missing.join(", ")) + " fehlt</span>" : "") + (cited.has(i.id) ? '<span class="flag used">zitiert</span>' : "") + (i.status === "offen" ? '<button type="button" class="btn small plain" data-confirm title="Am Original geprüft">Geprüft</button>' : i.status === "verworfen" ? '<span class="flag">verworfen</span>' : "") + (i.url ? '<a class="icon-btn" target="_blank" rel="noreferrer" href="' + href(i.url) + '" aria-label="Original öffnen" title="Original öffnen">' + icon("open") + "</a>" : "") + "</div></article>";
      }).join("") : '<p class="soft">' + (kind === "source" ? "Keine Quellen." : "Keine Literatur.") + "</p>") + "</section>";
    };
    list.innerHTML = !items.length ? '<div class="empty"><h2>Der Handapparat ist leer</h2><p>Hier sammelt sich alles, was Sie für dieses Projekt brauchen: Archivfunde, Aufsätze, Bücher.</p><div class="btn-row"><a class="btn" href="#/p/' + projectId + '/recherche">Recherche beginnen</a><button type="button" class="btn plain" data-zotero>Aus Zotero hinzufügen</button></div></div>'
      : (local.length && filter !== "verworfen" ? '<p class="note-line">' + count(local.length, "Titel liegt", "Titel liegen") + ' nur hier und noch nicht in Zotero. <button type="button" class="link" data-all>' + (local.length === 1 ? "In Zotero ablegen" : "Alle " + local.length + " in Zotero ablegen") + "</button></p>" : "") + '<div class="shelves">' + group("source", "Quellen") + group("literature", "Literatur") + "</div>";
    const all = $("[data-all]", list);
    if (all) all.onclick = async () => { all.disabled = true; await sendMany(projectId, local).catch(fail); load(); };
    const z = $("[data-zotero]", list);
    if (z) z.onclick = () => zoteroPicker(projectId);
  };
  const load = async () => { items = await loadMaterial(projectId); draw(); };
  $("input", root).oninput = (e) => { needle = e.target.value; draw(); };
  $("select", root).onchange = (e) => { filter = e.target.value; draw(); };
  $("[data-add]", root).onclick = (e) => menu(e.currentTarget, [["Aus Zotero hinzufügen", () => zoteroPicker(projectId)], ["Von Hand eintragen", () => newItem(projectId)], ["Datei einlesen (BibTeX, archive-tracer)", () => importFile(projectId)]]);
  $("[data-export]", root).onclick = (e) => {
    const name = fileName(project?.name || "Material"), active = items.filter((i) => i.status !== "verworfen");
    menu(e.currentTarget, [
      ["Literaturverzeichnis kopieren", () => { const b = bibliography(active, citeDefaults); return copy([["Ungedruckte Quellen", b.unprinted], ["Gedruckte Quellen", b.printed], ["Literatur", b.literature]].filter(([, l]) => l.length).map(([t, l]) => t + "\n" + l.join("\n")).join("\n\n"), "Verzeichnis kopiert."); }],
      ["BibTeX", () => download(name + ".bib", toBibtex(active), "application/x-bibtex")], ["Tabelle (CSV)", () => download(name + "-Material.csv", worksCsv(active.map((i) => ({ ...i, container: i.container || originLine(i), authors: i.authors || [], sources: [kindNames[i.kind], statusNames[i.status]] }))), "text/csv")],
      ...(items.some((i) => i.person && ["archive", "object"].includes(i.type)) ? [["Personenfunde für Ahnenprogramme (GEDCOM)", () => download(name + ".ged", gedcom(active), "text/plain")]] : [])
    ]);
  };
  list.onclick = (e) => {
    const row = e.target.closest("[data-id]"), item = row && items.find((i) => i.id === row.dataset.id);
    if (!item) return;
    if (e.target.closest("[data-confirm]")) updateMaterial(projectId, item, { status: "geprueft" }).then(load).catch(fail);
    else if (e.target.closest("[data-open]")) openItem(projectId, item);
  };
  load().catch(fail);
  return { reload: () => load().catch(fail) };
}
export { formatShort };
