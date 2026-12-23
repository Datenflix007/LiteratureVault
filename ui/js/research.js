// Recherche: eine Suchseite mit vier Wegen.
import { $, $$, area, copy, count, dialog, download, esc, fail, field, fileName, href, icon, menu, toast } from "./ui.js";
import { api } from "./net.js";
import { loadMaterial, patchProject, projectById, state, vaultDocument } from "./store.js";
import { archiveGroupOf, archiveGroups, archiveSources, archiveSpaces, linkedArchives, requestLetters } from "./archives.js";
import { clean, emptyPerson, fold, fullName, nameVariants, splitName, surnames } from "./names.js";
import { filterHits, excerpt, highlight, queryTerms, rankHits } from "./ranking.js";
import { activeHtml, facetsHtml, toggleFacet, totalsHtml } from "./overview.js";
import { aiPanel } from "./ki.js";
import { dedupe, findAuthors, typeNames, workSources, worksCsv } from "./works.js";
import { collectJournal, journalFromFiles, knownJournals, natural, readJournalInput, register, searchThulbJournals } from "./journals.js";
import { indexMaterial, searchSuggestions } from "./smart.js";
import { evidence, newItem, openItem, originLine, take } from "./material.js";
import { topicView } from "./topics.js";
import { pressView } from "./press.js";
import { chooser } from "./chooser.js";
import { catalogs as moreCatalogs, elsewhere, groupOf, groups, plainQuery, searchCatalogs, spaces } from "./catalogs.js";

export const modes = { literatur: "Literatur", archivalien: "Archivalien und Bilder", personen: "Person in Archiven", zeitungen: "Zeitungen und Volltexte", werke: "Werke einer Person", zeitschriften: "Zeitschriften" };
// Suchstände überleben den Wechsel zwischen den Reitern.
const memory = new Map();
const remember = (projectId, mode, start) => { const key = (projectId || "-") + mode; if (!memory.has(key)) memory.set(key, start()); return memory.get(key); };

export function researchView(root, projectId, mode = "literatur", preset = "") {
  const base = projectId ? "#/p/" + projectId + "/recherche" : "#/start/recherche";
  root.innerHTML = '<nav class="mode-tabs" aria-label="Art der Suche">' + Object.entries(modes).map(([k, v]) => '<a href="' + base + (k === "literatur" ? "" : "/" + k) + '"' + (k === mode ? ' aria-current="page"' : "") + ">" + v + "</a>").join("") + '</nav><div class="mode"></div>';
  const context = { projectId, project: projectById(projectId), known: () => null, redraw: () => {} };
  const refresh = async () => { context.known = indexMaterial(await loadMaterial(projectId)); context.redraw(); };
  ({ literatur: literature, archivalien: topicView, personen: persons, zeitungen: pressView, werke: works, zeitschriften: journals })[mode]($(".mode", root), context, preset);
  refresh().catch(fail);
  return { reload: () => refresh().catch(fail) };
}

const takeButton = (known, attributes) => (known ? '<span class="flag used">liegt bereit</span>' : '<button type="button" class="btn small" ' + attributes + ">Übernehmen</button>");
const spinner = (text) => '<p class="working" role="status"><span></span>' + esc(text) + "</p>";

/* --- Literatur ---------------------------------------------------------- */
const typeOf = (t) => { const s = String(t || "").toLowerCase(); return /journal|article|aufsatz/.test(s) && !/proceedings|chapter/.test(s) ? "article" : /chapter|section|proceedings/.test(s) ? "collection" : /thesis|dissertation|hochschul/.test(s) ? "thesis" : /web/.test(s) ? "web" : "book"; };
export const toItem = (r) => ({
  id: "r:" + r.resultId, resultId: r.resultId, kind: r.classification?.category === "source" ? "source" : "literature", type: typeOf(r.publicationType), title: r.title, authors: (r.authors || []).map((n) => clean(n).replace(/[,;]+$/, "")).filter(Boolean), year: r.publicationYear || "", date: r.sourceDate || r.sourceYear || "", doi: r.doi || "", isbn: r.isbn?.[0] || "", url: r.sourceUrl || r.fulltextUrl || "",
  container: r.publicationTitle || "", volume: r.volume || "", issue: r.issue || "", pages: r.pages || "", place: r.place || "", publisher: r.publisher || "", language: r.language || "", abstract: r.abstract || "", status: "offen", provenance: { sourceName: (r.providers || [r.provider]).join(", "), retrievedAt: r.retrievedAt || new Date().toISOString(), query: "" }
});

/** Kataloge des lokalen Servers und die gleichzeitig abgefragten in einer Liste. */
const allCatalogs = () => [...state.providers.map((p) => ({ ...p, server: true, about: p.about || serverNotes[p.id] || "", group: ["crossref", "openalex", "jstor", "base"].includes(p.id) ? groups[4] : ["dta", "ddb", "europeana"].includes(p.id) ? groups[5] : p.id === "thulb" ? groups[0] : groups[1] })), ...moreCatalogs.map((c) => ({ ...c, enabled: true, group: groupOf(c) }))];
const serverNotes = { openalex: "Weltweite Aufsatzsuche", crossref: "Titeldaten der Verlage", dnb: "Alles in Deutschland Erschienene seit 1913", thulb: "Universitäts- und Landesbibliothek Jena", k10plus: "Verbund mit über 80 Millionen Titeln", zdb: "Zeitschriften und Zeitungen, keine Aufsätze", ezb: "Frei zugängliche Fachzeitschriften", dta: "Historische Drucke im Volltext" };

/** Gleiche Titel aus mehreren Katalogen zusammenlegen. */
export function mergeHits(old, fresh) {
  const keys = new Map(), keysOf = (x) => ["i" + x.resultId, x.doi && "d" + x.doi.toLowerCase(), "t" + fold(x.title).slice(0, 90) + "|" + x.publicationYear + "|" + fold(splitName(x.authors?.[0] || "").lastName)].filter(Boolean);
  const list = [...old]; list.forEach((x) => keysOf(x).forEach((k) => keys.set(k, x)));
  for (const x of fresh) {
    const same = keysOf(x).map((k) => keys.get(k)).find(Boolean);
    if (!same) { list.push(x); keysOf(x).forEach((k) => keys.set(k, x)); continue; }
    same.providers = [...new Set([...(same.providers || [same.provider]), ...(x.providers || [x.provider])])];
    for (const f of ["abstract", "doi", "sourceUrl", "fulltextUrl", "publisher", "place", "publicationTitle", "volume", "issue", "pages", "language"]) if (!same[f] && x[f]) same[f] = x[f];
    for (const f of ["isbn", "issn", "keywords"]) same[f] = [...new Set([...(same[f] || []), ...(x[f] || [])])];
    if (x.openAccessStatus === "open") same.openAccessStatus = "open";
    if ((x.relevance?.score || 0) > (same.relevance?.score || 0)) same.relevance = x.relevance;
  }
  return list;
}

function literature(root, context, preset) {
  const { projectId, project } = context;
  const s = remember(projectId, "literatur", () => ({ request: null, response: null, filter: "", facets: {}, more: new Set(), counts: new Map(), sort: "relevance", busy: false, shown: 40, run: 0, waiting: new Set(), stop: null }));
  const r = s.request || {};
  root.innerHTML = '<form class="search-form"><div class="search-line">' + icon("search") + '<input name="query" type="search" value="' + esc(preset || r.query || "") + '" placeholder="Thema, Titel, Name oder DOI" aria-label="Suchbegriffe" autocomplete="off"><button class="btn" type="submit">Suchen</button></div><div data-catalogs></div><div class="search-under"><details class="inline-details"><summary>Genauer suchen</summary><div class="grid-4">' + field("Titel", "title", r.title) + field("Autor:in", "author", r.author) + field("Jahr von", "fromYear", r.fromYear, 'inputmode="numeric"') + field("bis", "toYear", r.toYear, 'inputmode="numeric"') + field("Schlagwort", "keywords", r.keywords) + field("ISBN", "isbn", r.isbn) + field("Sprache", "language", r.language, 'placeholder="de, en"') + "</div></details></div></form>" + '<div class="chips" data-chips></div><div class="results" aria-live="polite"></div>';
  const form = $("form", root), out = $(".results", root), chips = $("[data-chips]", root);
  const catalogs = chooser($("[data-catalogs]", root), { key: "literatur", items: allCatalogs, presets: spaces, groups, locked: () => allCatalogs().filter((p) => !p.enabled), onChange: (list, again) => { if (again && s.response) form.requestSubmit(); } });
  const active = () => catalogs.active();
  const drawChips = () => {
    const saved = project?.savedResearchSearches || [];
    chips.innerHTML = (s.response || !project ? "" : searchSuggestions(project).map((t) => '<button type="button" class="chip" data-q="' + esc(t) + '">' + esc(t) + "</button>").join("")) + saved.map((e) => '<button type="button" class="chip saved" data-saved="' + esc(e.id) + '" title="Gespeicherte Suche">' + esc(e.label) + "</button>").join("");
  };
  drawChips();
  /** Alle Kataloge zugleich. Treffer erscheinen, sobald ein Katalog antwortet. */
  const search = async (more = false) => {
    const data = Object.fromEntries(new FormData(form)), list = active();
    const request = more ? { ...s.request, offset: (s.request.offset || 0) + 25 } : { ...data, limit: 25, offset: 0 };
    if (!more && /^\s*(https?:\/\/(dx\.)?doi\.org\/)?10\.\d{4,}\/\S+\s*$/.test(request.query)) request.doi = request.query.trim();
    if (!Object.entries(request).some(([k, v]) => ["query", "title", "author", "keywords", "isbn"].includes(k) && v)) { form.elements.query.focus(); return; }
    s.stop?.abort(); s.stop = new AbortController();
    const signal = s.stop.signal, mine = (s.run += 1);
    s.request = request; s.busy = true; s.waiting = new Set(list.map((c) => c.id)); s.total = list.length;
    s.response = more ? { ...s.response, errors: [], hasMore: false } : { results: [], errors: [], hasMore: false };
    if (!more) { Object.assign(s, { filter: "", facets: {}, shown: 40, counts: new Map(), allCatalogs: false }); ai.reset(); }
    draw();
    const done = (id, { total = 0, n = 0, error } = {}) => { if (mine !== s.run) return; s.waiting.delete(id); const before = s.counts.get(id); s.counts.set(id, error ? { ...before, error: before ? undefined : error } : { total, n: (before?.n || 0) + (n || 0) }); if (error) s.response.errors.push({ provider: id, message: error }); else if (total > request.offset + n) s.response.hasMore = true; };
    const add = (hits) => { if (mine !== s.run) return; s.response.results = rankHits(mergeHits(s.response.results, hits), s.request); current().redraw(); };
    let buffer = [], scoring = Promise.resolve();
    // Relevanz und Einordnung rechnet der Server, gebündelt statt je Katalog.
    const score = () => { scoring = scoring.then(async () => { const part = buffer; buffer = []; if (!part.length || mine !== s.run) return; const r = await api("/api/recherche/bewerten", { method: "POST", body: { projekt: projectId || "", request: { ...request, limit: 100 }, results: part }, signal }); add(r.results); }).catch((error) => { if (error.name !== "AbortError") fail(error); }); return scoring; };
    let timer = 0;
    const outside = searchCatalogs(list.filter((c) => !c.server), request, { limit: 25, offset: request.offset, signal, onDone: (c, r) => { done(c.id, { total: r.total, n: r.items?.length, error: r.error }); if (r.items) buffer.push(...r.items); clearTimeout(timer); timer = setTimeout(score, 250); current().redraw(); } });
    const inside = (async () => {
      const waiting = list.filter((x) => x.server);
      await Promise.all([0, 1].map(async () => { while (waiting.length) { const c = waiting.shift();
        if (signal.aborted) return;
        try { const r = await api(projectId ? "/api/projects/" + projectId + "/research/search" : "/api/research/search", { method: "POST", signal, body: { ...request, providers: [c.id] } }); done(c.id, { total: r.totalAvailable, n: r.results.length, error: r.errors?.[0]?.message }); add(r.results); } catch (error) { if (error.name === "AbortError") return; done(c.id, { error: error.message }); }
      } }));
    })();
    await Promise.all([outside, inside]); clearTimeout(timer); await score();
    if (mine === s.run) { s.busy = false; s.waiting.clear(); current().redraw(); drawChips(); }
  };
  // Nach einem Reiterwechsel zeichnet die neue Ansicht, nicht die alte.
  s.view = context; const current = () => s.view;

  const tools = { typeOf, typeNames };
  const orders = { relevance: "Passung zur Suche", ...(projectId ? { project: "Passung zum Projekt" } : {}), "year-desc": "Jahr, neueste zuerst", "year-asc": "Jahr, älteste zuerst", title: "Titel" };
  const sorters = { relevance: (a, b) => (b.match?.score || 0) - (a.match?.score || 0), project: (a, b) => (b.relevance?.score || 0) - (a.relevance?.score || 0) || (b.match?.score || 0) - (a.match?.score || 0), "year-desc": (a, b) => (b.publicationYear || 0) - (a.publicationYear || 0), "year-asc": (a, b) => (a.publicationYear || 9999) - (b.publicationYear || 9999), title: (a, b) => a.title.localeCompare(b.title, "de") };
  const visible = () => { const q = fold(s.filter); return filterHits(s.response.results, s.facets, tools).filter((x) => !q || fold(x.title + " " + (x.authors || []).join(" ")).includes(q)).sort(sorters[s.sort] || sorters.relevance); };
  const marked = (text, terms) => highlight(text, terms).map(([part, hit]) => (hit ? "<mark>" + esc(part) + "</mark>" : esc(part))).join("");
  const ai = aiPanel({ projectId, project, request: () => s.request, hits: () => visible(), search: (q) => { form.elements.query.value = q; form.requestSubmit(); }, show: (id) => {
    const all = visible(), at = all.findIndex((x) => x.resultId === id); if (at < 0) { s.filter = ""; s.facets = {}; } if (at >= s.shown) s.shown = at + 10; draw();
    const row = $('[data-id="' + id + '"]', out); row?.scrollIntoView({ block: "center" }); row?.classList.add("pointed"); setTimeout(() => row?.classList.remove("pointed"), 2500);
  } });

  const draw = context.redraw = () => {
    if (!s.response) { out.innerHTML = projectId ? "" : '<p class="soft">Ohne Projekt landen übernommene Titel auf der Merkliste. Von dort lassen sie sich später zuordnen.</p>'; return; }
    const all = s.response.results, category = (x) => x.classification?.category || "unclear";
    const names = Object.fromEntries(allCatalogs().map((p) => [p.id, p.name])), terms = queryTerms(s.request), errors = s.response.errors || [];
    const running = s.busy ? '<div class="progress" role="status"><span>' + (s.total - s.waiting.size) + " von " + s.total + " Katalogen haben geantwortet" + (s.waiting.size && s.waiting.size < 5 ? ", es fehlen " + esc([...s.waiting].map((id) => names[id] || id).join(", ")) : "") + '</span><i><b style="width:' + (100 * (s.total - s.waiting.size)) / s.total + '%"></b></i><button type="button" class="link" data-stop>Anhalten</button></div>' : "";
    if (s.busy && !all.length) { out.innerHTML = running; return; }
    const focus = document.activeElement, inside = out.contains(focus), cursor = inside && focus.name === "filter" ? focus.selectionStart : null, again = inside && focus.dataset.facet && !("drop" in focus.dataset) ? '[data-facet="' + focus.dataset.facet + '"][data-value="' + CSS.escape(focus.dataset.value) + '"]' : inside && focus.dataset.years ? '[data-years="' + focus.dataset.years + '"]' : inside && focus.dataset.moreValues ? '[data-more-values="' + focus.dataset.moreValues + '"]' : "";
    const shown = visible(), page = shown.slice(0, s.shown);
    const missed = errors.length ? '<p class="note-line">' + icon("warn") + (errors.length === 1 ? "Ein Katalog hat" : errors.length + " Kataloge haben") + " nicht geantwortet: " + esc(errors.slice(0, 4).map((e) => names[e.provider] || e.provider).join(", ")) + (errors.length > 4 ? " und " + (errors.length - 4) + " weitere" : "") + '. <button type="button" class="link" data-errors>Einzelheiten</button></p>' : "";
    const elsewhereHtml = '<details class="inline-details elsewhere"><summary>Auch hier suchen</summary><div class="chips">' + elsewhere.map(([name, link]) => '<a class="chip" target="_blank" rel="noreferrer" href="' + href(link(plainQuery(s.request))) + '">' + esc(name) + "</a>").join("") + "</div></details>";
    if (!all.length) { out.innerHTML = running + missed + '<p class="soft">Keine Treffer. Weniger oder allgemeinere Begriffe helfen oft weiter.</p>' + elsewhereHtml; return; }
    out.innerHTML = running + totalsHtml(s, names, s.facets) + missed + '<div data-ai></div><div class="found"><aside class="facets' + (s.facetsOpen ? " open" : "") + '" aria-label="Treffer eingrenzen">' + facetsHtml(s, tools, projectId) + '</aside><div class="found-list"><div class="toolbar"><button type="button" class="btn plain facets-toggle" data-facets-toggle aria-expanded="' + Boolean(s.facetsOpen) + '">Eingrenzen</button><input name="filter" type="search" value="' + esc(s.filter) + '" placeholder="In den Treffern filtern" aria-label="Treffer filtern"><label class="inline">Sortiert nach <select data-sort>' + Object.entries(orders).map(([k, v]) => '<option value="' + k + '"' + (s.sort === k ? " selected" : "") + ">" + v + "</option>").join("") + '</select></label><button type="button" class="icon-btn" data-more-actions aria-label="Weitere Aktionen">' + icon("more") + "</button></div>" + activeHtml(s, tools, names) +
      (shown.length ? '<p class="range">' + (page.length < shown.length ? "1 bis " + page.length + " von " : "") + count(shown.length, "Titel", page.length < shown.length ? "Titeln" : "Titel") + "</p>" : "") +
      (shown.length ? page.map((x) => {
        const known = context.known(toItem(x)), m = x.match, text = excerpt(x.abstract, terms), from = x.providers || [x.provider];
        return '<article class="hit ' + category(x) + '" data-id="' + x.resultId + '"><div class="hit-main"><button type="button" class="work-link" data-detail>' + marked(x.title, terms) + "</button><p>" + marked([(x.authors || []).slice(0, 4).map((n) => clean(n).replace(/[,;]+$/, "")).join("; ") + ((x.authors || []).length > 4 ? " u. a." : ""), x.publicationTitle, x.publicationYear].filter(Boolean).join(", "), terms) + "</p>" + (text ? '<p class="hit-text">' + marked(text, terms) + "</p>" : "") + '<p class="hit-meta">' + (m ? '<span class="meter" title="' + esc("Passung zur Suche: " + m.score + " von 100, gemessen am besten Treffer." + (m.missing.length ? " Nicht gefunden: " + m.missing.join(", ") : "")) + '"><i style="width:' + m.score + '%"></i></span>' : "") + '<span title="' + esc(from.map((p) => names[p] || p).join(", ")) + '">' + esc(from.slice(0, 3).map((p) => names[p] || p).join(", ")) + (from.length > 3 ? " und " + (from.length - 3) + " weitere" : "") + "</span>" + (x.openAccessStatus === "open" ? '<span class="open-access">frei zugänglich</span>' : "") + "</p></div>" +
          (projectId ? '<div class="sort-as" role="group" aria-label="Einordnen als"><button type="button" data-as="source" aria-pressed="' + (category(x) === "source") + '">Quelle</button><button type="button" data-as="literature" aria-pressed="' + (category(x) === "literature") + '">Literatur</button></div>' : "") +
          '<div class="hit-actions">' + takeButton(known, "data-take") + (x.sourceUrl || x.fulltextUrl ? '<a class="icon-btn" target="_blank" rel="noreferrer" href="' + href(x.fulltextUrl || x.sourceUrl) + '" aria-label="Original öffnen" title="Original öffnen">' + icon("open") + "</a>" : "") + "</div></article>";
      }).join("") : '<p class="soft">Kein Treffer passt zu den Filtern. <button type="button" class="link" data-clear>Alle Filter lösen</button></p>') +
      (shown.length > s.shown ? '<div class="btn-row center"><button type="button" class="btn plain" data-show>' + (shown.length - s.shown) + " weitere anzeigen</button></div>" : "") +
      (s.response.hasMore && !s.busy && shown.length <= s.shown ? '<div class="btn-row center"><button type="button" class="btn plain" data-next>Mehr aus den Katalogen laden</button></div>' : "") + elsewhereHtml + "</div></div>";
    ai.mount($("[data-ai]", out), s.busy);
    if (cursor !== null) { const input = $("[name=filter]", out); input.focus(); input.setSelectionRange(cursor, cursor); } else if (again) $(again, out)?.focus();
  };
  draw();

  form.onsubmit = (e) => { e.preventDefault(); search().catch(fail); };
  chips.onclick = (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.q) form.elements.query.value = b.dataset.q;
    else { const saved = project.savedResearchSearches.find((x) => x.id === b.dataset.saved); for (const [k, v] of Object.entries(saved.request || {})) if (form.elements[k] && typeof v !== "object") form.elements[k].value = v || ""; }
    form.requestSubmit();
  };
  out.oninput = (e) => { if (e.target.name === "filter") { s.filter = e.target.value; draw(); } };
  out.onchange = (e) => { if (e.target.matches("[data-sort]")) { s.sort = e.target.value; draw(); } };
  out.onclick = (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.closest("[data-ai]")) return;
    if (b.dataset.facet) { toggleFacet(s.facets, b.dataset.facet, b.dataset.value); s.shown = 40; return draw(); }
    if (b.dataset.years) { const [from, to] = b.dataset.years.split("-").map(Number), now = s.facets.jahr; s.facets.jahr = now && now[0] === from && now[1] === to ? null : e.shiftKey && now ? [Math.min(now[0], from), Math.max(now[1], to)] : [from, to]; s.shown = 40; return draw(); }
    if (b.matches("[data-clear]")) { s.facets = {}; s.filter = ""; return draw(); }
    if (b.dataset.moreValues) { s.more.has(b.dataset.moreValues) ? s.more.delete(b.dataset.moreValues) : s.more.add(b.dataset.moreValues); return draw(); }
    if (b.matches("[data-all-catalogs]")) { s.allCatalogs = !s.allCatalogs; return draw(); }
    if (b.matches("[data-facets-toggle]")) { s.facetsOpen = !s.facetsOpen; return draw(); }
    if (b.matches("[data-next]")) return search(true).catch(fail);
    if (b.matches("[data-show]")) { s.shown += 100; return draw(); }
    if (b.matches("[data-stop]")) { s.run += 1; s.stop?.abort(); s.busy = false; return draw(); }
    if (b.matches("[data-errors]")) return dialog({ title: "Nicht erreichte Kataloge", body: s.response.errors.map((x) => "<p><strong>" + esc(allCatalogs().find((c) => c.id === x.provider)?.name || x.provider) + "</strong><br>" + esc(x.message) + "</p>").join("") });
    if (b.matches("[data-more-actions]")) return menu(b, [...(projectId ? [["Diese Suche speichern", () => dialog({ title: "Suche speichern", body: field("Name", "label", s.request.query || s.request.title, "required autofocus"), actions: [["Speichern", "ok"]], submit: async (d) => { await api("/api/projects/" + projectId + "/research/saved-searches", { method: "POST", body: { label: d.label, request: s.request } }); project.savedResearchSearches = await api("/api/projects/" + projectId + "/research/saved-searches"); drawChips(); toast("Suche gespeichert."); } })], ["Relevanz einstellen", () => relevance(project)]] : []), ["Treffer als Tabelle (CSV)", () => download("Treffer-" + fileName(s.request.query) + ".csv", worksCsv(s.response.results.map((x) => ({ ...toItem(x), sources: x.providers || [] }))), "text/csv")]]);
    const row = b.closest("[data-id]"), x = row && s.response.results.find((y) => y.resultId === row.dataset.id);
    if (!x) return;
    const item = { ...toItem(x), provenance: { ...toItem(x).provenance, query: s.request.query || "" } };
    if (b.matches("[data-take]")) take(projectId, [item]).then(async () => { context.known = indexMaterial(await loadMaterial(projectId)); draw(); }).catch(fail);
    else if (b.dataset.as) api("/api/projects/" + projectId + "/research/classifications/" + x.resultId, { method: "PATCH", body: { category: b.dataset.as } }).then(() => { x.classification = { ...x.classification, category: b.dataset.as, origin: "manual" }; draw(); }).catch(fail);
    else if (b.matches("[data-detail]")) {
      const facts = [["Autor:innen", (x.authors || []).join("; ")], ["In", [x.publicationTitle, x.volume, x.issue && "H. " + x.issue, x.pages && "S. " + x.pages].filter(Boolean).join(", ")], ["Erschienen", [x.place, x.publisher, x.publicationYear].filter(Boolean).join(", ")], ["Entstanden", x.sourceDate || x.sourceYear], ["DOI", x.doi], ["ISBN", (x.isbn || []).join(", ")], ["ISSN", (x.issn || []).join(", ")], ["Schlagwörter", (x.keywords || []).join(", ")], ["Bestand", x.availability === "nicht ermittelt" ? "" : x.availability], ["Einordnung", x.classification?.reason], ["Passung zur Suche", x.match ? x.match.score + " von 100" + (x.match.missing.length ? ". Nicht gefunden: " + x.match.missing.join(", ") : "") : ""], ["Passung zum Projekt", x.relevance ? x.relevance.score + " von 100. " + (x.relevance.fields || []).filter((f) => f.matches?.length).map((f) => f.label + ": " + f.matches.join(", ")).join("; ") : ""]].filter(([, v]) => v);
      const known = context.known(item);
      dialog({ title: x.title, wide: true, body: (x.abstract ? "<p>" + esc(x.abstract) + "</p>" : "") + "<dl>" + facts.map(([k, v]) => "<div><dt>" + k + "</dt><dd>" + esc(v) + "</dd></div>").join("") + "</dl>", actions: [["Schließen", ""], known ? ["Im Handapparat öffnen", "auf"] : ["Übernehmen", "ok"]], submit: async (_, action) => { if (action === "auf") setTimeout(() => openItem(projectId, known), 0); else { await take(projectId, [item]); context.known = indexMaterial(await loadMaterial(projectId)); draw(); } } });
    }
  };
  if (preset) form.requestSubmit();
}

function relevance(project) {
  const w = project.researchSettings?.weights || {};
  const labels = { title: "Titel", abstract: "Zusammenfassung", keywords: "Schlagwörter", subject: "Typ und Verlag" };
  dialog({
    title: "Relevanz einstellen", intro: "Der Wert zählt, wie viele Begriffe aus Frage, These und Schlagwörtern in einem Treffer vorkommen. Er ist keine Wahrscheinlichkeit.", actions: [["Speichern", "ok"]],
    body: '<div class="grid-4">' + Object.entries(labels).map(([k, v]) => field(v, k, w[k] ?? 0, 'type="number" min="0" max="100"')).join("") + "</div>" + field("Quellen gelten bis zum Jahr", "cutoff", project.researchSettings?.classification?.cutoffYear || 1945, 'type="number" min="1000" max="2999"', "Danach Erschienenes wird eher als Literatur eingeordnet."),
    submit: async (d) => { await api("/api/projects/" + project.id + "/research/settings", { method: "PATCH", body: { weights: { title: d.title, abstract: d.abstract, keywords: d.keywords, subject: d.subject } } }); await patchProject(project.id, { classificationCutoffYear: d.cutoff }); toast("Gilt ab der nächsten Suche."); }
  });
}

/* --- Person in Archiven -------------------------------------------------- */
function persons(root, context, preset) {
  const { projectId, project } = context;
  const s = remember(projectId, "personen", () => ({ person: emptyPerson(), runs: null, abort: null }));
  if (preset) { Object.assign(s.person, emptyPerson(), splitName(preset)); s.runs = null; }
  const p = s.person;
  root.innerHTML = '<form class="search-form person-form"><div class="person-line">' + field("Vorname", "firstName", p.firstName) + field("Nachname", "lastName", p.lastName, "required") + field("Geburtsdatum oder Jahr", "birth", p.birthDate ? p.birthDate.split("-").reverse().join(".") : p.birthYear, 'placeholder="10.06.1869 oder 1869"') + '<button class="btn" type="submit">In Archiven suchen</button></div><div data-archives></div><details class="inline-details"' + (p.birthName || p.birthPlace || p.membershipNumber || p.variants.length ? " open" : "") + '><summary>Mehr über die Person</summary><div class="grid-4">' + field("Geburtsname", "birthName", p.birthName) + field("Geburtsort", "birthPlace", p.birthPlace) + field("Wohnort", "residence", p.residence) + field("NSDAP-Mitgliedsnummer", "membershipNumber", p.membershipNumber, 'inputmode="numeric"') + '</div><label class="field"><span>Weitere Schreibweisen, mit Komma getrennt</span><input name="variants" value="' + esc(p.variants.join(", ")) + '"></label><div class="chips" data-variants></div></details></form><div class="chips" data-recent></div><div class="results" aria-live="polite"></div>';
  const sources = chooser($("[data-archives]", root), { key: "personen", items: () => archiveSources.map((a) => ({ ...a, group: archiveGroupOf(a) })), presets: archiveSpaces, groups: archiveGroups, unit: ["Bestand", "Bestände"], onChange: (list, again) => { if (again && s.runs) form.requestSubmit(); } });
  const form = $("form", root), out = $(".results", root), variants = $("[data-variants]", root), recent = $("[data-recent]", root);
  const read = () => {
    const d = Object.fromEntries(new FormData(form));
    const birth = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(d.birth.trim());
    Object.assign(p, { firstName: clean(d.firstName), lastName: clean(d.lastName), birthName: clean(d.birthName), birthPlace: clean(d.birthPlace), residence: clean(d.residence), membershipNumber: clean(d.membershipNumber), variants: d.variants.split(",").map(clean).filter(Boolean), birthDate: birth ? birth[3] + "-" + birth[2].padStart(2, "0") + "-" + birth[1].padStart(2, "0") : "", birthYear: birth ? birth[3] : (/\d{4}/.exec(d.birth) || [""])[0] });
  };
  const drawVariants = () => { const used = new Set([form.elements.lastName.value, ...form.elements.variants.value.split(",")].map((v) => clean(v).toLowerCase())); variants.innerHTML = nameVariants(form.elements.lastName.value).filter((v) => !used.has(v.value.toLowerCase())).map((v) => '<button type="button" class="chip" data-v="' + esc(v.value) + '" title="' + esc(v.reason) + '">+ ' + esc(v.value) + "</button>").join(""); };
  drawVariants();
  form.elements.lastName.addEventListener("input", drawVariants);
  form.elements.variants.addEventListener("input", drawVariants);
  variants.onclick = (e) => { const b = e.target.closest("[data-v]"); if (b) { const i = form.elements.variants; i.value = [...i.value.split(",").map(clean).filter(Boolean), b.dataset.v].join(", "); drawVariants(); } };
  const doc = vaultDocument(projectId || "allgemein", "handapparat");
  doc.load().then(() => { recent.innerHTML = s.runs ? "" : (doc.data.persons || []).slice(-8).reverse().map((x, i) => '<button type="button" class="chip" data-p="' + i + '">' + esc(fullName(x)) + "</button>").join(""); recent.onclick = (e) => { const b = e.target.closest("[data-p]"); if (b) { Object.assign(p, emptyPerson(), (doc.data.persons || []).slice(-8).reverse()[b.dataset.p]); s.runs = null; persons(root, context); $("form", root).requestSubmit(); } }; }).catch(fail);

  const run = async () => {
    s.abort?.abort();
    const abort = s.abort = new AbortController(), person = structuredClone(p);
    s.runs = sources.active().map((source) => ({ source, state: "läuft", hits: [], total: 0, message: "", open: false }));
    draw();
    doc.data.persons = [...(doc.data.persons || []).filter((x) => fullName(x) !== fullName(person)), person].slice(-12); doc.touch();
    await Promise.all(s.runs.map(async (r) => {
      try { const x = await r.source.search(person, { signal: abort.signal, progress: (m) => { r.message = m; draw(); } }); Object.assign(r, { state: "fertig", hits: x.hits, total: x.total, message: x.notice || "" }); }
      catch (error) { if (abort.signal.aborted) return; Object.assign(r, { state: error.code === "missing-key" ? "schlüssel" : "fehler", message: error.message }); }
      if (!abort.signal.aborted) draw();
    }));
  };
  const draw = context.redraw = () => {
    if (!s.runs) { out.innerHTML = '<p class="soft">Durchsucht ' + sources.active().length + " Bestände auf einmal, darunter Archivportal-D, Kalliope, Germania Sacra und die NSDAP-Mitgliederkartei. Ein Treffer heißt noch nicht, dass es dieselbe Person ist.</p>"; return; }
    const top = document.activeElement?.closest?.("[data-source]")?.dataset.source;
    const answered = s.runs.filter((r) => r.hits.length || r.state === "läuft" || r.state === "fehler"), empty = s.runs.filter((r) => r.state === "fertig" && !r.hits.length), locked = s.runs.filter((r) => r.state === "schlüssel");
    // Sind alle Antworten da, stehen Quellen mit den besten Belegen oben.
    const strength = (r) => Math.max(0, ...r.hits.map((h) => h.pro.length - 2 * h.contra.length));
    if (!s.runs.some((r) => r.state === "läuft")) answered.sort((a, b) => strength(b) - strength(a));
    out.innerHTML = answered.map((r) => {
      const list = r.open ? r.hits : r.hits.slice(0, 5);
      return '<section class="source" data-source="' + r.source.id + '"><header><h2>' + esc(r.source.name) + "</h2><span>" + (r.state === "läuft" ? "" : r.state === "fehler" ? "nicht erreicht" : r.total > r.hits.length ? r.hits.length + " von " + r.total.toLocaleString("de-DE") : count(r.hits.length, "Treffer", "Treffer")) + '</span><a class="link" target="_blank" rel="noreferrer" href="' + href(r.source.link(p)) + '">Dort öffnen</a></header>' + (r.state === "läuft" ? spinner(r.message || "Wird durchsucht") : r.message ? '<p class="' + (r.state === "fehler" ? "note-line" : "soft") + '">' + (r.state === "fehler" ? icon("warn") : "") + esc(r.message) + "</p>" : "") +
        list.map((h) => '<article class="hit source' + (h.contra.length ? " doubtful" : "") + '" data-id="' + esc(h.id) + '"><div class="hit-main"><a class="work-link" target="_blank" rel="noreferrer" href="' + href(h.url) + '">' + esc(h.title) + "</a><p>" + esc([originLine(h), h.date].filter(Boolean).join(", ")) + "</p>" + h.details.map((d) => '<p class="hit-detail">' + esc(d) + "</p>").join("") + (h.pro.length || h.contra.length ? evidence(h) : "") + (h.following?.length ? '<p class="hit-detail">Rückseite oder Fortsetzung: ' + h.following.map((x) => '<a target="_blank" rel="noreferrer" href="' + href(x.url) + '">Bild ' + x.number + "</a>").join(", ") + "</p>" : "") + '</div><div class="hit-actions">' + takeButton(context.known(h), "data-take") + "</div></article>").join("") +
        (r.hits.length > list.length ? '<button type="button" class="link" data-all>Alle ' + r.hits.length + " zeigen</button>" : "") + "</section>";
    }).join("") + (empty.length ? '<p class="soft">Ohne Treffer: ' + esc(empty.map((r) => r.source.name).join(", ")) + ".</p>" : "") +
      (locked.length ? '<p class="note-line">' + esc(locked.map((r) => r.source.name).join(" und ")) + (locked.length === 1 ? " braucht" : " brauchen") + ' einen kostenlosen API-Schlüssel. <button type="button" class="link" data-settings>Schlüssel eintragen</button></p>' : "") +
      '<section class="elsewhere"><header><h2>Selbst nachsehen</h2></header><p class="soft">Diese Datenbanken haben keine offene Schnittstelle. Was Sie dort finden, tragen Sie mit einem Klick ein.</p><ul>' + linkedArchives.map((a) => (a.group ? '</ul><h3>' + esc(a.group) + "</h3><ul>" : "") + '<li><a target="_blank" rel="noreferrer" href="' + href(a.link(p)) + '">' + esc(a.name) + "</a><small>" + esc(a.about) + (a.filled ? "" : ". Name dort eingeben") + '</small><button type="button" class="link" data-manual="' + a.id + '">Fund eintragen</button></li>').join("") + '</ul><div class="btn-row"><button type="button" class="btn plain" data-letters>Anfrage an ein Archiv schreiben</button></div></section>';
    if (top) $('[data-source="' + top + '"] button', out)?.focus({ preventScroll: true });
  };
  draw();
  form.onsubmit = (e) => { e.preventDefault(); if (!form.reportValidity()) return; read(); recent.innerHTML = ""; run().catch(fail); };
  out.onclick = (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.matches("[data-settings]")) return document.dispatchEvent(new CustomEvent("vault:settings", { detail: "schluessel" }));
    if (b.matches("[data-letters]")) return letters(p, project);
    if (b.dataset.manual) { const a = linkedArchives.find((x) => x.id === b.dataset.manual); return newItem(projectId, { archive: { institution: a.name, collection: "", reference: "" }, url: a.link(p), person: fullName(p), provenance: { sourceId: a.id, sourceName: a.name, retrievedAt: new Date().toISOString(), query: fullName(p) } }); }
    const r = s.runs.find((x) => x.source.id === b.closest("[data-source]")?.dataset.source);
    if (b.matches("[data-all]")) { r.open = true; return draw(); }
    if (b.matches("[data-take]")) take(projectId, [r.hits.find((h) => h.id === b.closest("[data-id]").dataset.id)]).then(async () => { context.known = indexMaterial(await loadMaterial(projectId)); draw(); }).catch(fail);
  };
  if (preset && p.lastName) form.requestSubmit();
}

function letters(person, project) {
  let current = requestLetters[0];
  const question = project?.researchConcept?.question || project?.researchQuestion || "";
  dialog({
    title: "Anfrage an ein Archiv", wide: true, intro: "Eckige Klammern ergänzen Sie selbst. Welches Formular gerade gilt, steht auf der Seite des Archivs.", actions: [],
    body: '<div class="mini-tabs" role="group" aria-label="Archiv">' + requestLetters.map((l) => '<button type="button" data-l="' + l.id + '">' + esc(l.title) + "</button>").join("") + '</div><textarea class="letter" rows="16" aria-label="Anschreiben"></textarea><div class="btn-row"><button type="button" class="btn" data-copy>Text kopieren</button><a class="btn plain" target="_blank" rel="noreferrer" data-link>Seite des Archivs</a></div>',
    ready: (form) => {
      const text = $("textarea", form), link = $("[data-link]", form);
      const show = (l) => { current = l; text.value = l.body(person, question); link.hidden = !l.url; link.href = l.url; $$("[data-l]", form).forEach((b) => b.setAttribute("aria-pressed", b.dataset.l === l.id)); };
      $$("[data-l]", form).forEach((b) => { b.onclick = () => show(requestLetters.find((l) => l.id === b.dataset.l)); });
      $("[data-copy]", form).onclick = () => copy(text.value, "Anfrage kopiert.");
      show(current);
    }
  });
}

/* --- Werke einer Person -------------------------------------------------- */
function works(root, context, preset) {
  const { projectId } = context;
  const s = remember(projectId, "werke", () => ({ name: "", aliases: "", year: "", candidates: null, author: null, list: null, filter: "", decade: "", picked: new Set(), message: "", issues: [] }));
  if (preset) Object.assign(s, { name: preset, candidates: null, author: null, list: null });
  root.innerHTML = '<form class="search-form"><div class="person-line">' + field("Name", "name", s.name, 'required placeholder="Paul Schultze-Naumburg"') + field("Geburtsjahr", "year", s.year, 'inputmode="numeric"') + field("Andere Namen", "aliases", s.aliases, 'placeholder="mit Semikolon getrennt"') + '<button class="btn" type="submit">Person bestimmen</button></div></form><div class="chips" data-lists></div><div class="results" aria-live="polite"></div>';
  const form = $("form", root), out = $(".results", root), lists = $("[data-lists]", root);
  const doc = vaultDocument(projectId || "allgemein", "werke");
  const drawLists = () => { lists.innerHTML = s.candidates || s.list ? "" : doc.data.lists.map((l, i) => '<button type="button" class="chip" data-l="' + i + '">' + esc(l.author.name) + ", " + l.works.length + " Werke</button>").join(""); };
  doc.load().then(drawLists).catch(fail);
  lists.onclick = (e) => { const b = e.target.closest("[data-l]"); if (!b) return; const l = doc.data.lists[b.dataset.l]; Object.assign(s, { name: l.author.name, author: l.author, list: l.works, issues: l.issues || [], candidates: null, picked: new Set(), filter: "", decade: "" }); form.elements.name.value = s.name; drawLists(); draw(); };
  const asItem = (w) => ({ id: "w:" + (w.ids.dnb || w.doi || w.ids.openalex || w.title + w.year), kind: "source", ...w, year: String(w.year || ""), date: "", issue: w.issue || "", volume: w.volume || "", status: "offen", person: s.author.name, provenance: { sourceName: w.sources.join(", "), retrievedAt: new Date().toISOString(), query: "Werke von " + s.author.name } });
  const draw = context.redraw = () => {
    if (s.message) { out.innerHTML = spinner(s.message); return; }
    if (s.candidates && !s.list) {
      out.innerHTML = '<h2>Wer ist gemeint?</h2><p class="soft">Die Auswahl trennt Personen gleichen Namens. Grundlage ist die Gemeinsame Normdatei (GND).</p>' + s.candidates.map((c, i) => '<button type="button" class="candidate" data-c="' + i + '"><strong class="work">' + esc(c.name) + "</strong><span>" + esc([c.life, c.about].filter(Boolean).join(", ") || "ohne nähere Angaben") + "</span><small>GND " + esc(c.gnd) + "</small></button>").join("") + '<button type="button" class="link" data-c="-1">' + (s.candidates.length ? "Keine davon, nur nach dem Namen suchen" : "Nicht in der GND. Nur nach dem Namen suchen") + "</button>";
      return;
    }
    if (!s.list) { out.innerHTML = '<p class="soft">Stellt ein Werkverzeichnis aus DNB, Crossref und OpenAlex zusammen und führt doppelte Nachweise zusammen.</p>'; return; }
    const decade = (w) => (w.year ? Math.floor(w.year / 10) * 10 : "o. J.");
    const counts = new Map(); s.list.forEach((w) => counts.set(decade(w), (counts.get(decade(w)) || 0) + 1));
    const q = s.filter.toLowerCase();
    const shown = s.list.filter((w) => (!s.decade || String(decade(w)) === s.decade) && (!q || (w.title + " " + w.container + " " + w.publisher).toLowerCase().includes(q)));
    const focused = document.activeElement?.name === "filter";
    out.innerHTML = '<div class="toolbar"><h2>' + esc(s.author.name) + ", " + count(s.list.length, "Werk", "Werke") + '</h2><span class="spacer"></span><button type="button" class="btn plain" data-csv>Als Tabelle (CSV)</button><button type="button" class="btn" data-take-all' + (s.picked.size ? "" : " disabled") + ">" + (s.picked.size ? count(s.picked.size, "Werk", "Werke") + " übernehmen" : "Übernehmen") + '</button></div><div class="toolbar"><input name="filter" type="search" value="' + esc(s.filter) + '" placeholder="Titel, Reihe oder Verlag" aria-label="Werke filtern"><div class="mini-tabs" role="group" aria-label="Jahrzehnt"><button type="button" data-d="" aria-pressed="' + !s.decade + '">Alle</button>' + [...counts].map(([d, n]) => '<button type="button" data-d="' + d + '" aria-pressed="' + (s.decade === String(d)) + '">' + (d === "o. J." ? d : d + "er") + " <small>" + n + "</small></button>").join("") + "</div></div>" + (s.issues.length ? '<p class="note-line">' + icon("warn") + esc(s.issues.join(" ")) + "</p>" : "") +
      shown.map((w) => { const i = s.list.indexOf(w), known = context.known(asItem(w)); return '<label class="hit work-row"><input type="checkbox" data-i="' + i + '"' + (s.picked.has(i) ? " checked" : "") + (known ? " disabled" : "") + '><span class="year">' + (w.year || "o. J.") + '</span><span class="hit-main"><span class="work">' + esc(w.title) + "</span><small>" + esc([typeNames[w.type], w.container && "in: " + w.container, w.series, w.edition, w.place, w.publisher, w.byRelated && "Beteiligung unklar"].filter(Boolean).join(", ")) + "</small></span>" + (known ? '<span class="flag used">liegt bereit</span>' : "") + '<a class="icon-btn" target="_blank" rel="noreferrer" href="' + href(w.url) + '" aria-label="Nachweis öffnen" title="' + esc(w.sources.join(", ")) + '">' + icon("open") + "</a></label>"; }).join("") + '<p class="soft">Kein vollständiges Werkverzeichnis: Namensgleiche, Pseudonyme und unselbstständige Schriften bitte prüfen. Aufsätze in alten Zeitschriften findet die Suche unter „Zeitschriften“.</p>';
    if (focused) { const i = $("[name=filter]", out); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
  };
  draw();
  const collect = async (candidate) => {
    const names = [...new Set([s.name, ...s.aliases.split(";").map(clean), ...(candidate ? [candidate.name] : [])].filter(Boolean))];
    s.author = { name: s.name, names, gnd: candidate?.gnd || "" }; s.issues = [];
    const found = [];
    for (const source of workSources) {
      s.message = source.name + " wird durchsucht"; draw();
      try { found.push(...(await source.collect(s.author, { max: 600, progress: (m) => { s.message = m; draw(); } }))); } catch (error) { s.issues.push(source.name + ": " + error.message); }
    }
    s.message = ""; s.list = dedupe(found); s.picked.clear(); draw();
    if (s.list.length) { doc.data.lists = [{ author: s.author, works: s.list, issues: s.issues, at: new Date().toISOString() }, ...doc.data.lists.filter((l) => l.author.name !== s.author.name)].slice(0, 6); doc.touch(); }
  };
  form.onsubmit = async (e) => {
    e.preventDefault(); if (!form.reportValidity()) return;
    const d = Object.fromEntries(new FormData(form));
    Object.assign(s, { name: clean(d.name), year: clean(d.year), aliases: d.aliases, candidates: null, list: null, message: "GND wird durchsucht" }); lists.innerHTML = ""; draw();
    try { s.candidates = await findAuthors({ name: s.name, birthYear: s.year }); } catch (error) { fail(error); s.candidates = []; }
    s.message = ""; draw();
  };
  out.oninput = (e) => { if (e.target.name === "filter") { s.filter = e.target.value; draw(); } };
  out.onchange = (e) => { const i = e.target.dataset.i; if (i !== undefined) { e.target.checked ? s.picked.add(+i) : s.picked.delete(+i); draw(); $('[data-i="' + i + '"]', out)?.focus(); } };
  out.onclick = (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.c !== undefined) collect(s.candidates[b.dataset.c]).catch((error) => { s.message = ""; draw(); fail(error); });
    else if (b.dataset.d !== undefined) { s.decade = b.dataset.d; draw(); }
    else if (b.matches("[data-csv]")) download("Werke-" + fileName(s.author.name) + ".csv", worksCsv(s.list), "text/csv");
    else if (b.matches("[data-take-all]")) take(projectId, [...s.picked].map((i) => asItem(s.list[i]))).then(async () => { s.picked.clear(); context.known = indexMaterial(await loadMaterial(projectId)); draw(); }).catch(fail);
  };
  if (preset) form.requestSubmit();
}

/* --- Zeitschriften ------------------------------------------------------- */
function journals(root, context) {
  const { projectId } = context;
  const s = remember(projectId, "zeitschriften", () => ({ query: "", found: null, journal: null, people: [], person: null, filter: "", message: "", part: 0, abort: null, blocked: null }));
  root.innerHTML = '<form class="search-form"><div class="search-line">' + icon("search") + '<input name="q" type="search" value="' + esc(s.query) + '" placeholder="Zeitschriftentitel oder Adresse bei der UB Heidelberg" aria-label="Zeitschrift"><button class="btn" type="submit">Zeitschrift suchen</button></div></form><div class="results" aria-live="polite"></div>';
  const form = $("form", root), out = $(".results", root);
  const libraries = { heidelberg: "UB Heidelberg", thulb: "ThULB Jena" };
  const asItem = (a) => ({ id: "j:" + a.url, kind: "source", type: "article", title: a.title, authors: a.authors, container: s.journal.title.split(/[:;]/)[0].trim(), volume: (/^\d+/.exec(a.volume) || [a.volume])[0], issue: (/(?:Heft|Ausgabe)\s+(\S+)/.exec(a.issue) || ["", ""])[1], pages: a.pages, year: (/\d{4}/.exec(/\(.*\d{4}\)/.exec(a.issue)?.[0] || a.volume) || [""])[0], url: a.url, status: "offen", person: s.person?.name || "", provenance: { sourceName: libraries[s.journal.library], retrievedAt: new Date().toISOString(), query: s.journal.title } });
  const open = (journal) => { s.journal = journal; s.people = register(journal.articles); s.person = null; s.filter = ""; s.message = ""; s.blocked = null; draw(); };
  const collect = async (journal) => {
    const abort = s.abort = new AbortController();
    s.message = "„" + journal.title + "“ wird geöffnet"; s.part = 0; draw();
    try { open(await collectJournal(journal, { signal: abort.signal, progress: (m, part) => { s.message = m; s.part = part; draw(); } })); }
    catch (error) { s.message = ""; if (error.code === "bot-check") s.blocked = journal; draw(); fail(error); }
  };
  const draw = context.redraw = () => {
    if (s.message) { out.innerHTML = spinner(s.message) + '<progress max="1" value="' + s.part + '"></progress><p class="soft">Beim ersten Mal dauert das je nach Zeitschrift einige Minuten, danach liegt das Register lokal bereit.</p><button type="button" class="btn plain" data-stop>Abbrechen</button>'; return; }
    if (s.blocked) {
      const heidelberg = s.blocked.library === "heidelberg";
      out.innerHTML = '<div class="empty"><h2>' + esc(libraries[s.blocked.library]) + " lässt den automatischen Abruf gerade nicht zu</h2><p>Die Bibliothek prüft, ob ein Mensch die Seite öffnet. LiteratureVault umgeht das nicht." + (heidelberg ? " Sie können die Bandseiten selbst öffnen, mit Strg+S speichern und hier einlesen. Daraus entsteht dasselbe Register." : " Versuchen Sie es später erneut oder suchen Sie direkt dort.") + '</p><div class="btn-row"><a class="btn" target="_blank" rel="noreferrer" href="' + (heidelberg ? "https://digi.ub.uni-heidelberg.de/diglit/" + esc(s.blocked.id) : "https://zs.thulb.uni-jena.de/receive/" + esc(s.blocked.id)) + '">Zeitschrift öffnen</a>' + (heidelberg ? '<button type="button" class="btn plain" data-files>Gespeicherte Seiten einlesen</button>' : "") + '<button type="button" class="link" data-back>Zurück</button></div></div>';
      return;
    }
    if (!s.journal) {
      const list = s.found || knownJournals;
      out.innerHTML = '<p class="soft">Erschließt, wer in einer historischen Zeitschrift was geschrieben hat: aus den Inhaltsverzeichnissen der UB Heidelberg und der ThULB Jena.</p>' + list.map((j, i) => '<button type="button" class="candidate" data-j="' + i + '"><strong class="work">' + esc(j.title) + "</strong><span>" + esc([libraries[j.library], j.about].filter(Boolean).join(", ")) + "</span></button>").join("") + (s.found && !s.found.length ? '<p class="soft">Nichts gefunden. Bei Heidelberg hilft der Kurzname aus der Adresse, zum Beispiel „kunstwart“.</p>' : "") + '<button type="button" class="link" data-files>Gespeicherte Bandseiten einlesen</button>';
      return;
    }
    const q = s.filter.toLowerCase(), people = s.people.filter((x) => !q || x.name.toLowerCase().includes(q)).slice(0, 200);
    const focused = document.activeElement?.name === "filter";
    const scroll = $(".people", out)?.scrollTop || 0;
    out.innerHTML = '<div class="toolbar"><h2>' + esc(s.journal.title) + '</h2><span class="spacer"></span><button type="button" class="btn plain" data-back>Andere Zeitschrift</button></div><p class="soft">' + count(s.journal.articles.length, "Beitrag", "Beiträge") + " von " + count(s.people.length, "Person", "Personen") + (s.journal.volumes ? " in " + count(s.journal.volumes, "Band", "Bänden") : "") + '.</p><div class="split"><div><input name="filter" type="search" value="' + esc(s.filter) + '" placeholder="Person suchen" aria-label="Person suchen"><div class="people">' + people.map((x) => '<button type="button" data-p="' + s.people.indexOf(x) + '" aria-pressed="' + (s.person === x) + '"><span>' + esc(x.name) + "</span><small>" + x.articles.length + "</small></button>").join("") + "</div></div><div>" +
      (s.person ? '<div class="toolbar"><h3>' + esc(s.person.name) + '</h3><span class="spacer"></span><button type="button" class="btn plain" data-take-all>Alle übernehmen</button></div>' + [...s.person.articles].sort((a, b) => natural(a.volume + a.issue, b.volume + b.issue)).map((a) => '<article class="hit"><div class="hit-main"><a class="work-link" target="_blank" rel="noreferrer" href="' + href(a.url) + '">' + esc(a.title) + "</a><p>" + esc([a.volume, a.issue, a.pages && "S. " + a.pages].filter(Boolean).join(", ")) + '</p></div><div class="hit-actions">' + takeButton(context.known(asItem(a)), 'data-take="' + s.person.articles.indexOf(a) + '"') + "</div></article>").join("") : '<p class="soft">Links eine Person wählen.</p>') + "</div></div>";
    $(".people", out).scrollTop = scroll;
    if (focused) { const i = $("[name=filter]", out); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
  };
  draw();
  form.onsubmit = async (e) => {
    e.preventDefault(); s.query = form.elements.q.value.trim(); s.journal = null; s.blocked = null; if (!s.query) { s.found = null; return draw(); }
    const direct = readJournalInput(s.query), q = s.query.toLowerCase();
    s.found = [...knownJournals.filter((j) => j.title.toLowerCase().includes(q))]; if (direct && !s.found.some((j) => j.id === direct.id)) s.found.push(direct);
    draw();
    try { const more = await searchThulbJournals(s.query); s.found.push(...more.filter((m) => !s.found.some((j) => j.id === m.id))); draw(); } catch (error) { if (!s.found.length) fail(error); }
  };
  out.oninput = (e) => { if (e.target.name === "filter") { s.filter = e.target.value; draw(); } };
  const after = async () => { context.known = indexMaterial(await loadMaterial(projectId)); draw(); };
  out.onclick = (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.matches("[data-stop]")) { s.abort?.abort(); s.message = ""; draw(); }
    else if (b.matches("[data-back]")) { s.journal = null; s.blocked = null; draw(); }
    else if (b.dataset.j !== undefined) collect((s.found || knownJournals)[b.dataset.j]);
    else if (b.dataset.p !== undefined) { s.person = s.people[b.dataset.p]; draw(); }
    else if (b.matches("[data-take-all]")) take(projectId, s.person.articles.map(asItem)).then(after).catch(fail);
    else if (b.dataset.take !== undefined) take(projectId, [asItem(s.person.articles[b.dataset.take])]).then(after).catch(fail);
    else if (b.matches("[data-files]")) { const input = document.createElement("input"); input.type = "file"; input.multiple = true; input.accept = ".html,.htm"; input.onchange = async () => { try { open(journalFromFiles(await Promise.all([...input.files].map(async (f) => ({ html: await f.text() }))))); } catch (error) { fail(error); } }; input.click(); }
  };
}
export { surnames };
