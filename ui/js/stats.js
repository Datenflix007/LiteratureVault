// Auswertung eines Projekts. Jedes Diagramm beantwortet eine Frage, ein Klick
// zeigt die Titel dahinter.
import { $, count, dialog, download, esc, fail, fileName } from "./ui.js";
import { api } from "./net.js";
import { loadMaterial, projectById, vaultDocument } from "./store.js";
import { clean, fold } from "./names.js";
import { missingFields } from "./cite.js";
import { plainName } from "./people.js";
import { bars, columns, curve, figure, tips } from "./charts.js";
import { openItem, originLine } from "./material.js";
import { typeNames } from "./works.js";
import { daysUntil } from "./smart.js";

const STOP = new Set("aber alle allem als also am an auch auf aus band bei beim bis das dass dem den der des deren die dies diese durch ein eine einem einen einer eines er es für hat im in ihr ihre ihrer ist mit nach nebst nicht noch oder ohne sein seine seiner sich sie sind über um und unter vom von vor war wie wird zu zum zur zwischen the of and in on for from with his her its a an to by at as de la le les des du et en un une el los las y para jahr jahre jahrhundert teil heft bild paul neue neuen neuer ihren".split(" "));
const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);
const tally = (values) => { const m = new Map(); values.filter((v) => v !== "" && v !== undefined && v !== null).forEach((v) => m.set(v, (m.get(v) || 0) + 1)); return [...m].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]), "de")); };
const folded = (rows, n) => (rows.length <= n ? rows : [...rows.slice(0, n - 1), ["Weitere (" + (rows.length - n + 1) + ")", rows.slice(n - 1).reduce((s, r) => s + r[1], 0)]]);

/** Reine Zahlen aus Material, Text und Aufgaben, ohne Darstellung. */
export function evaluate({ material, paper = {}, tasks = [], people = [], now = Date.now() }) {
  const items = material.filter((i) => i.status !== "verworfen"), used = new Set([...(paper.content || "").matchAll(/data-fn="([\w:-]+)"/g)].map((m) => m[1]));
  const notes = (paper.footnotes || []).filter((f) => used.has(f.id)), cited = new Map(); notes.filter((f) => f.refId).forEach((f) => cited.set(f.refId, (cited.get(f.refId) || 0) + 1));
  const isCited = (i) => cited.has(i.id) || (i.zoteroKey && cited.has("z:" + i.zoteroKey));
  const year = (i) => Number(i.year) || 0, dated = items.filter((i) => year(i) > 1000 && year(i) <= new Date(now).getFullYear() + 1), years = dated.map(year).sort((a, b) => a - b);
  const span = years.length ? years[years.length - 1] - years[0] : 0, step = span > 400 ? 50 : span > 220 ? 20 : 10, groups = [];
  if (years.length) for (let y = Math.floor(years[0] / step) * step; y <= years[years.length - 1]; y += step) groups.push(y);
  const words = new Map();
  items.forEach((i) => new Set(clean(i.title).split(/[^\p{L}-]+/u).filter((w) => w.length > 3 && !STOP.has(w.toLowerCase()))).forEach((w) => { const k = fold(w).replace(/(es|s|en|e)$/, ""), e = words.get(k) || { n: 0, forms: new Map(), ids: [] }; e.n += 1; e.ids.push(i.id); e.forms.set(w, (e.forms.get(w) || 0) + 1); words.set(k, e); }));
  // Text in Kapitel zerlegen: Zeichen und Belege je Überschrift erster und zweiter Ordnung.
  const chapters = []; let at = null;
  for (const [, tag, inner] of (paper.content || "").matchAll(/<(h1|h2|h3|p|li|blockquote)\b[^>]*>([\s\S]*?)<\/\1>/g)) {
    const plain = inner.replace(/<sup[\s\S]*?<\/sup>/g, "").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&\w+;/g, "x").trim();
    if (tag === "h1") chapters.push(at = { title: plain || "Ohne Titel", chars: 0, notes: 0 }); else if (tag !== "h2" && tag !== "h3") { if (!at) chapters.push(at = { title: "Anfang", chars: 0, notes: 0 }); at.chars += plain.length; at.notes += (inner.match(/data-fn=/g) || []).length; }
  }
  const added = items.map((i) => Date.parse(i.addedAt)).filter(Number.isFinite).sort((a, b) => a - b), half = years.length ? years[Math.floor(years.length / 2)] : 0;
  const lit = dated.filter((i) => i.kind === "literature").map(year).sort((a, b) => a - b);
  return {
    items, total: items.length, sources: items.filter((i) => i.kind === "source").length, checked: items.filter((i) => i.status === "geprueft").length, cited: items.filter(isCited), isCited, dropped: material.length - items.length,
    groups, step, byGroup: (kind) => groups.map((g) => dated.filter((i) => i.kind === kind && year(i) >= g && year(i) < g + step).length), inGroup: (g) => dated.filter((i) => year(i) >= g && year(i) < g + step), undated: items.length - dated.length, half, litHalf: lit.length ? lit[Math.floor(lit.length / 2)] : 0,
    origins: tally(items.flatMap((i) => (i.provenance?.sourceName || (i.inZotero ? "Zotero" : "Von Hand")).split(/,\s*/))), types: tally(items.map((i) => typeNames[i.type] || { archive: "Archivalie", object: "Objekt" }[i.type] || "Sonstiges")), places: tally(items.flatMap((i) => String(i.place || "").split(/[;,/]\s*/).map((p) => clean(p.replace(/[[\]]/g, ""))).filter((p) => p && !/^(s\. ?l|u\. ?a)/i.test(p)))),
    authors: tally(items.flatMap((i) => [...new Set((i.authors || []).map(plainName))])), words: [...words.values()].filter((w) => w.n > 1).sort((a, b) => b.n - a.n).slice(0, 14).map((w) => [[...w.forms].sort((a, b) => b[1] - a[1])[0][0], w.n, w.ids]),
    missing: tally(items.flatMap((i) => missingFields(i))), complete: items.filter((i) => !missingFields(i).length).length, chapters, chars: chapters.reduce((s, c) => s + c.chars, 0), notes: notes.length, freeNotes: notes.filter((f) => !f.refId).length, citations: [...cited].sort((a, b) => b[1] - a[1]),
    growth: added.map((t, i) => [t, i + 1]), tasks: { done: tasks.filter((t) => t.status === "done").length, open: tasks.filter((t) => t.status !== "done").length, late: tasks.filter((t) => t.status !== "done" && daysUntil(t.dueDate, new Date(now)) < 0 && t.dueDate).length }, letters: people.reduce((s, p) => s + (p.letters ? p.letters.sent + p.letters.got : 0), 0), people: people.length
  };
}

export async function statsView(root, projectId) {
  const project = projectById(projectId), [material, text, persons] = await Promise.all([loadMaterial(projectId), vaultDocument(projectId, "text").load(), vaultDocument(projectId, "personen").load()]);
  const e = evaluate({ material, paper: text.data, tasks: project.tasks || [], people: persons.data.people });
  if (!e.total && !e.chars) { root.innerHTML = '<div class="empty"><h2>Noch nichts auszuwerten</h2><p>Sobald Titel im Material liegen oder Text entsteht, zeigt diese Seite, woraus sich die Arbeit zusammensetzt.</p><a class="btn" href="#/p/' + projectId + '/recherche">Suchen</a></div>'; return {}; }
  const f = [], nf = (n) => n.toLocaleString("de-DE"), limit = text.data.settings?.charLimit || 0, days = daysUntil(project.deadline);
  const tile = (value, label, note = "") => '<div class="tile"><strong>' + value + "</strong><span>" + label + "</span>" + (note ? "<small>" + note + "</small>" : "") + "</div>";
  const tiles = '<div class="tiles">' + tile(nf(e.total), e.total === 1 ? "Titel" : "Titel im Material", nf(e.sources) + " Quellen, " + nf(e.total - e.sources) + " Literatur") + tile(pct(e.cited.length, e.total) + " %", "davon zitiert", nf(e.cited.length) + " von " + nf(e.total)) + tile(nf(e.chars), "Zeichen Text", limit ? pct(e.chars, limit) + " % von " + nf(limit) : nf(e.notes) + " Fußnoten") + (e.chars > 200 ? tile((e.notes / (e.chars / 1000)).toLocaleString("de-DE", { maximumFractionDigits: 1 }), "Belege je 1.000 Zeichen", nf(e.notes) + " Fußnoten") : "") + (days !== null ? tile(days < 0 ? "vorbei" : nf(days), days < 0 ? "Abgabetermin" : days === 1 ? "Tag bis zur Abgabe" : "Tage bis zur Abgabe", limit && days > 0 && e.chars < limit ? "nötig: " + nf(Math.ceil((limit - e.chars) / days)) + " Zeichen am Tag" : "") : "") + (e.people ? tile(nf(e.people), e.people === 1 ? "Person im Netz" : "Personen im Netz", e.letters ? nf(e.letters) + " Briefe in Kalliope" : "") : "") + "</div>";

  if (e.groups.length > 1) { const src = e.byGroup("source"), lit = e.byGroup("literature"), names = e.groups.map(String), peak = e.groups[src.map((v, i) => v + lit[i]).reduce((b, v, i, a) => (v > a[b] ? i : b), 0)]; f.push(figure("Am dichtesten belegt sind die " + peak + (e.step === 10 ? "er" : " bis " + (peak + e.step - 1)), columns(names, [{ name: "Quellen", cls: "c-source", values: src }, { name: "Literatur", cls: "c-lit", values: lit }], { key: "jahr", width: Math.max(480, Math.min(1300, root.clientWidth || 900)), height: 210 }), { wide: true, note: (e.litHalf ? "Die Hälfte der Literatur ist " + e.litHalf + " oder später erschienen." : "") + (e.undated ? " Ohne Jahr: " + e.undated + "." : ""), legend: [["Quellen", "c-source"], ["Literatur", "c-lit"]], table: { head: ["Zeitraum ab", "Quellen", "Literatur"], rows: names.map((n, i) => [n, src[i], lit[i]]) } })); }
  if (e.total) f.push(figure(e.checked < e.total / 2 ? nf(e.total - e.checked) + " Titel sind noch nicht geprüft" : "Der größte Teil ist geprüft", bars([["Gesammelt", e.total, "", "", "alle"], ["Geprüft", e.checked, "", "", "geprueft"], ["Zitiert", e.cited.length, "", "", "zitiert"]], { max: e.total }), { note: e.dropped ? nf(e.dropped) + " Titel wurden verworfen." : "" }));
  if (e.missing.length) f.push(figure(pct(e.complete, e.total) + " % der Titel haben alle Angaben", bars(folded(e.missing, 6).map(([n, v]) => [n, v, "", "", "fehlt:" + n])), { note: "Das fehlt am häufigsten." }));
  if (e.words.length > 2) f.push(figure("„" + e.words[0][0] + "“ steht in jedem " + Math.max(1, Math.round(e.total / e.words[0][1])) + ". Titel", bars(e.words.slice(0, 10).map(([w, n]) => [w, n, "", "", "wort:" + w])), { note: "Häufigste Wörter in den Titeln." }));
  if (e.origins.length > 1) f.push(figure("Die meisten Titel kommen aus " + (names[e.origins[0][0]] || e.origins[0][0]), bars(folded(e.origins, 8).map(([n, v]) => [names[n] || n, v, "", "", "herkunft:" + n])), { note: "Ein Titel kann in mehreren Katalogen stehen." }));
  if (e.authors.length > 2 && e.authors[0][1] > 1) f.push(figure(e.authors[0][0] + " ist am häufigsten vertreten", bars(e.authors.filter(([, n]) => n > 1).slice(0, 8).map(([n, v]) => [n, v, "", "", "autor:" + n])), { note: "Titel je Verfasser oder Herausgeber." }));
  if (e.types.length > 1) f.push(figure("Zusammensetzung", bars(folded(e.types, 7).map(([n, v]) => [n, v, "", "", "art:" + n]))));
  if (e.places.length > 3 && e.places[0][1] > 1) f.push(figure(e.places[0][0] + " ist der häufigste Verlagsort", bars(e.places.slice(0, 8).map(([n, v]) => [n, v, "", "", "ort:" + n]))));
  if (e.chapters.length > 1) { const long = e.chapters.reduce((a, b) => (b.chars > a.chars ? b : a)); f.push(figure("„" + long.title + "“ ist das längste Kapitel", bars(e.chapters.map((c) => [c.title, c.chars, count(c.notes, "Fußnote", "Fußnoten")])), { note: "Zeichen je Kapitel, ohne Fußnoten.", table: { head: ["Kapitel", "Zeichen", "Fußnoten"], rows: e.chapters.map((c) => [c.title, c.chars, c.notes]) } })); }
  if (e.citations.length > 1) { const name = (id) => (text.data.refs || []).find((r) => r.id === id) || material.find((m) => m.id === id); f.push(figure(e.citations[0][1] > 1 ? "Am häufigsten zitiert" : "Jeder Titel ist einmal zitiert", bars(e.citations.slice(0, 8).map(([id, n]) => { const r = name(id); return [r?.shortTitle || r?.title || "Entfernter Titel", n, r ? originLine(r) : "", r?.kind === "source" ? "c-source" : "c-lit", "id:" + id]; })), { note: "Nennungen in den Fußnoten.", legend: [["Quellen", "c-source"], ["Literatur", "c-lit"]] })); }
  if (e.growth.length > 3 && e.growth[e.growth.length - 1][0] - e.growth[0][0] > 36e5) f.push(figure("So ist die Sammlung gewachsen", curve(e.growth, { width: Math.max(480, Math.min(1300, root.clientWidth || 900)), unit: " Titel", format: (t) => new Date(t).toLocaleString("de-DE", e.growth[e.growth.length - 1][0] - e.growth[0][0] < 2 * 864e5 ? { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short" }) }), { wide: true }));
  root.innerHTML = '<div class="stats">' + tiles + '<div class="charts">' + f.join("") + '</div><div class="btn-row"><button type="button" class="btn plain" data-csv>Zahlen als Tabelle (CSV)</button></div></div>';
  tips(root);
  const choose = {
    alle: () => e.items, geprueft: () => e.items.filter((i) => i.status === "geprueft"), zitiert: () => e.cited, jahr: (v) => e.inGroup(Number(v)), fehlt: (v) => e.items.filter((i) => missingFields(i).includes(v)), wort: (v) => { const w = e.words.find((x) => x[0] === v); return e.items.filter((i) => w[2].includes(i.id)); },
    herkunft: (v) => e.items.filter((i) => (i.provenance?.sourceName || (i.inZotero ? "Zotero" : "Von Hand")).split(/,\s*/).includes(v)), autor: (v) => e.items.filter((i) => (i.authors || []).some((a) => plainName(a) === v)), art: (v) => e.items.filter((i) => (typeNames[i.type] || { archive: "Archivalie", object: "Objekt" }[i.type] || "Sonstiges") === v), ort: (v) => e.items.filter((i) => String(i.place || "").includes(v)), id: (v) => e.items.filter((i) => i.id === v)
  };
  const pick = (raw) => {
    const [kind, ...rest] = raw.split(":"), value = rest.join(":"), list = (choose[kind]?.(value) || []).sort((a, b) => (a.year || 9999) - (b.year || 9999)); if (!list.length) return;
    dialog({ title: { alle: "Alle Titel", geprueft: "Geprüfte Titel", zitiert: "Zitierte Titel", jahr: "Erschienen ab " + value, fehlt: "Ohne " + value, wort: "Titel mit „" + value + "“", herkunft: "Aus " + (names[value] || value) }[kind] || value, wide: true, body: '<p class="soft">' + count(list.length, "Titel", "Titel") + '</p><div class="pick-list">' + list.map((i) => '<button type="button" class="card-line ' + i.kind + '" data-item="' + esc(i.id) + '"><span class="work">' + esc(i.title) + "</span><small>" + esc(originLine(i)) + "</small></button>").join("") + "</div>", ready: (form, close) => { form.addEventListener("click", (x) => { const b = x.target.closest("[data-item]"); if (b) { close(); openItem(projectId, material.find((m) => m.id === b.dataset.item)); } }); } });
  };
  root.addEventListener("click", (x) => { const b = x.target.closest("[data-pick]"); if (b) pick(b.dataset.pick); });
  root.addEventListener("keydown", (x) => { const b = x.target.closest("g[data-pick]"); if (b && (x.key === "Enter" || x.key === " ")) { x.preventDefault(); pick(b.dataset.pick); } });
  $("[data-csv]", root).onclick = () => { const q = (v) => '"' + String(v).replace(/"/g, '""') + '"', rows = [["Bereich", "Angabe", "Wert"], ["Material", "Titel", e.total], ["Material", "Quellen", e.sources], ["Material", "geprüft", e.checked], ["Material", "zitiert", e.cited.length], ["Text", "Zeichen", e.chars], ["Text", "Fußnoten", e.notes], ...e.groups.flatMap((g, i) => [["Quellen ab", g, e.byGroup("source")[i]], ["Literatur ab", g, e.byGroup("literature")[i]]]), ...e.types.map((r) => ["Art", ...r]), ...e.origins.map((r) => ["Herkunft", names[r[0]] || r[0], r[1]]), ...e.authors.map((r) => ["Verfasser", ...r]), ...e.places.map((r) => ["Verlagsort", ...r]), ...e.chapters.map((c) => ["Kapitel", c.title, c.chars])]; download("Statistik-" + fileName(project.name) + ".csv", "\ufeff" + rows.map((r) => r.map(q).join(";")).join("\r\n"), "text/csv"); };
  return {};
}
// Kennungen der Kataloge lesbar machen.
const names = { crossref: "Crossref", openalex: "OpenAlex", dnb: "Deutsche Nationalbibliothek", DNB: "Deutsche Nationalbibliothek", thulb: "ThULB Jena", k10plus: "K10plus / GVK", zdb: "Zeitschriftendatenbank", ezb: "EZB", dta: "Deutsches Textarchiv", ddb: "Deutsche Digitale Bibliothek" };
import("./catalogs.js").then((m) => m.catalogs.forEach((c) => { names[c.id] = c.name; })).catch(() => {});
