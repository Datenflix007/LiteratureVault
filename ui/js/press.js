// Zeitungen und Bücher im Volltext: Deutsches Zeitungsportal der DDB und die
// Bestände aus papers.js in einer Ansicht.
import { $, esc, fail, href, icon } from "./ui.js";
import { vaultJson } from "./net.js";
import { clean, splitName } from "./names.js";
import { columns, tips } from "./charts.js";
import { loadMaterial } from "./store.js";
import { indexMaterial } from "./smart.js";
import { take } from "./material.js";
import { stocks } from "./papers.js";

const API = "https://api.deutsche-digitale-bibliothek.de/2/search/index/newspaper-issues/select?", PAGE = 20;
const quote = (t) => '"' + t.replace(/["\\]/g, " ").trim() + '"';
/** Suchzeile zu Solr: Wörter müssen auf derselben Seite stehen, "…" bleibt zusammen, -Wort schließt aus. */
export function pressQuery(text, { place = "", paper = "" } = {}) {
  const want = [], not = [];
  for (const [, minus, phrase, word] of clean(text).matchAll(/(-?)(?:"([^"]+)"|(\S+))/g)) {
    // Ein Wort mit Bindestrich als Phrase, sonst zerlegt es die Suchmaschine. * am Ende bleibt Platzhalter.
    const t = phrase ? quote(phrase) : /^[\p{L}\d]+\*?$/u.test(word) && !/^(AND|OR|NOT|TO)$/.test(word) ? word : quote(word);
    if (/[\p{L}\d]/u.test(t)) (minus ? not : want).push("plainpagefulltext:" + t);
  }
  return [...want, ...(place ? ["place_of_distribution:" + quote(place)] : []), ...(paper ? ["paper_title:" + quote(paper)] : [])].join(" AND ") + not.map((t) => " AND NOT " + t).join("");
}
const between = (from, to) => (from || to ? { fq: "publication_date:[" + (from ? String(from).padStart(4, "0") + "-01-01T00:00:00Z" : "*") + " TO " + (to ? String(to).padStart(4, "0") + "-12-31T23:59:59Z" : "*") + "]" } : {});
const get = (params, options) => vaultJson(API + new URLSearchParams(params), options);

/** „6VB5…-DDB_FULLTEXT_00000006“ und „2QQU…-FILE_0005_DDB_FULLTEXT“: Ausgabe und Seite. */
export function pageLink(id, page) { const issue = (/^([A-Z0-9]{32})/.exec(id) || [])[1] || id, n = page || Number((/FILE_(\d+)|FULLTEXT_(\d+)/.exec(id) || []).slice(1).find(Boolean)) || 1; return "https://www.deutsche-digitale-bibliothek.de/newspaper/item/" + issue + "?issuepage=" + n; }
/** Das Portal liefert ganze Absätze. Gezeigt wird, was um den ersten Fund herum steht. */
export function excerpt(text, before = 130, after = 300) {
  const t = clean(text), at = t.indexOf("<em>"); let from = Math.max(0, at - before), to = Math.min(t.length, at + after);
  if (from) from = t.indexOf(" ", from) + 1; if (to < t.length) to = t.lastIndexOf(" ", to);
  let part = t.slice(from, to); if ((part.match(/<em>/g) || []).length > (part.match(/<\/em>/g) || []).length) part += "</em>";
  return (from ? "… " : "") + part + (to < t.length ? " …" : "");
}
export function parsePress(d) {
  return { total: d.response?.numFound || 0, pages: (d.response?.docs || []).map((x) => {
    const date = String([].concat(x.publication_date || "")[0]).slice(0, 10), page = Number([].concat(x.pagenumber || 0)[0]) || Number((/FILE_(\d+)|FULLTEXT_(\d+)/.exec(x.id) || []).slice(1).find(Boolean)) || 0;
    return { id: x.id, paper: clean(String(x.paper_title || "").split(/\s[:;]\s|,\s*\d\d-/)[0]), full: clean(x.paper_title), date, year: Number(date.slice(0, 4)) || 0, page, place: [].concat(x.place_of_distribution || [])[0] || "", holder: x.provider || "", snippets: (d.highlighting?.[x.id]?.plainpagefulltext || []).map((t) => excerpt(t)), url: pageLink(x.id, page) };
  }) };
}
export const searchPress = async (q, { from, to, place, paper, start = 0, rows = PAGE, signal } = {}) => parsePress(await get({ q: pressQuery(q, { place, paper }), ...between(from, to), start: String(start), rows: String(rows), fl: "id,pagenumber,paper_title,provider,publication_date,place_of_distribution", hl: "true", "hl.fl": "plainpagefulltext", "hl.snippets": "3", "hl.fragsize": "260" }, { signal }));
export async function pressYears(q, { from = 1750, to = 1955, place, paper, signal } = {}) {
  const d = await get({ q: pressQuery(q, { place, paper }), rows: "0", facet: "true", "facet.range": "publication_date", "facet.range.start": from + "-01-01T00:00:00Z", "facet.range.end": to + 1 + "-01-01T00:00:00Z", "facet.range.gap": "+1YEAR" }, { signal });
  const c = d.facet_counts?.facet_ranges?.publication_date?.counts || [], years = []; for (let i = 0; i + 1 < c.length; i += 2) years.push([Number(c[i].slice(0, 4)), c[i + 1]]);
  return { total: d.response?.numFound || 0, years };
}
export async function pressPlaces(q, { from, to, signal } = {}) {
  const c = (await get({ q: pressQuery(q), ...between(from, to), rows: "0", facet: "true", "facet.field": "place_of_distribution", "facet.limit": "25", "facet.mincount": "1" }, { signal })).facet_counts?.facet_fields?.place_of_distribution || [], out = [];
  for (let i = 0; i + 1 < c.length; i += 2) if (c[i + 1]) out.push([c[i], c[i + 1]]); return out;
}
/** Suchbegriff für eine Person: seltene Doppelnamen allein, sonst Vor- und Nachname zusammen. */
export const pressPhrase = (name) => { const { firstName, lastName } = splitName(name); return /-/.test(lastName) && lastName.length > 9 ? lastName : clean(firstName + " " + lastName); };
/** Zeitungsnennungen einer Person zu Lebzeiten und in den Jahren danach. */
export async function pressFor(p, options) {
  const born = Number((/\d{4}/.exec(p.born?.date || "") || [])[0]) || 0, died = Number((/\d{4}/.exec(p.died?.date || "") || [])[0]) || 0, phrase = pressPhrase(p.name), from = born ? born + 10 : 1800, to = Math.min(1955, died ? died + 10 : 1955); if (from >= to) return null;
  const d = await pressYears('"' + phrase + '"', { from, to, ...options }); return { phrase, years: d.years, total: d.years.reduce((s, [, n]) => s + n, 0) };
}

/** Alle Volltextbestände, das deutsche Portal zuerst. */
export const collections = [{ id: "de", name: "Deutschland", about: "Deutsches Zeitungsportal, 1671 bis 1994", kind: "newspaper", unit: "Zeitungsseiten", search: searchPress, years: pressYears, places: pressPlaces }, ...stocks];

const germanDay = (iso) => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(iso); return m ? Number(m[3]) + "." + Number(m[2]) + "." + m[1] : iso; };
export function pressItem(x, q, stock = collections[0]) {
  const plain = (t) => t.replace(/<\/?em>/g, ""), base = {
    id: "zeitung:" + x.id, kind: "source", authors: [], year: x.year ? String(x.year) : "", date: x.date, pages: x.page ? String(x.page) : "", place: x.place, url: x.url, status: "offen",
    details: x.snippets.map(plain).slice(0, 2), abstract: x.snippets[0] ? "Texterkennung: „" + plain(x.snippets[0]) + "“" : "", provenance: { sourceId: "zeitungen", sourceName: stock.id === "de" ? "Deutsches Zeitungsportal" : stock.about.split(",")[0], retrievedAt: new Date().toISOString(), query: q }
  };
  if (stock.kind === "web") return { ...base, type: "web", title: x.paper, pages: "" };
  // Bücher und Zeitschriftenbände zitiert man als Titel, die Fundseite steht in der Notiz.
  if (stock.kind === "book") return { ...base, type: "book", title: x.paper, authors: x.authors || [], edited: Boolean(x.edited), publisher: x.publisher || "", pages: "", note: x.page ? "Fundstelle: Bild " + x.page + " des Digitalisats, die gedruckte Seitenzahl weicht oft ab" : "" };
  return { ...base, type: "newspaper", title: x.headline || x.paper + " vom " + germanDay(x.date), container: x.paper };
}
const marked = (s) => esc(s).replace(/&lt;em&gt;/g, "<mark>").replace(/&lt;\/em&gt;/g, "</mark>");

const memory = new Map();
export function pressView(root, context, preset) {
  const { projectId } = context, key = projectId || "-";
  if (!memory.has(key)) memory.set(key, { stock: "de", counts: {}, q: "", from: "", to: "", place: "", pages: [], total: 0, years: null, places: null, busy: false, error: "", run: 0 });
  const s = memory.get(key); if (preset) { const m = /^(.*?)\s*\|\s*(\d{4})-(\d{4})$/.exec(preset); Object.assign(s, { stock: "de", counts: {}, q: m ? m[1] : preset, from: m ? m[2] : "", to: m ? m[3] : "", place: "", pages: [], total: 0, years: null, places: null }); }
  root.innerHTML = '<form class="search-form"><div class="search-line">' + icon("search") + '<input name="q" type="search" value="' + esc(s.q) + '" placeholder="Wort, &quot;feste Wendung&quot; oder -Ausschluss" aria-label="In Zeitungen suchen" autocomplete="off" required><button class="btn" type="submit">Suchen</button></div><div class="search-under press-under"><label class="inline">Von <input name="from" inputmode="numeric" pattern="\\d{4}" maxlength="4" size="5" value="' + esc(s.from) + '"></label><label class="inline">bis <input name="to" inputmode="numeric" pattern="\\d{4}" maxlength="4" size="5" value="' + esc(s.to) + '"></label><label class="inline">Erschienen in <select name="place"></select></label></div><div class="stocks" role="group" aria-label="Bestand"></div></form><div data-chart></div><div class="results" aria-live="polite"></div>';
  const form = $("form", root), out = $(".results", root), chart = $("[data-chart]", root), E = form.elements, tabs = $(".stocks", root), stock = () => collections.find((c) => c.id === s.stock) || collections[0];
  const rows = [["Zeitungen", (c) => c.kind === "newspaper"], ["Bücher und Texte", (c) => c.kind !== "newspaper"]];
  const drawStocks = () => { tabs.innerHTML = rows.map(([label, has]) => "<div><span>" + label + "</span>" + collections.filter(has).map((c) => { const n = s.counts[c.id]; return '<button type="button" data-stock="' + c.id + '" aria-pressed="' + (c.id === s.stock) + '" title="' + esc(c.about) + '"' + (n === 0 ? ' class="none"' : "") + ">" + esc(c.name) + (typeof n === "number" ? " <small>" + n.toLocaleString("de-DE") + "</small>" : n === null ? " <small>…</small>" : n ? " <small>?</small>" : "") + "</button>"; }).join("") + "</div>").join(""); E.place.closest("label").hidden = !stock().places; };
  const drawPlaces = () => { E.place.innerHTML = '<option value="">allen Orten</option>' + (s.places || (s.place ? [[s.place, ""]] : [])).map(([n, c]) => '<option value="' + esc(n) + '"' + (n === s.place ? " selected" : "") + ">" + esc(n) + (c ? " (" + c.toLocaleString("de-DE") + ")" : "") + "</option>").join(""); E.place.disabled = !s.places && !s.place; };
  const drawChart = () => {
    const years = (s.years || []).filter(([, n]) => n); if (years.length < 2) { chart.innerHTML = s.years === null && s.busy && s.pages.length ? '<p class="soft">Der Verlauf wird gezählt.</p>' : ""; return; }
    const a = years[0][0], b = years[years.length - 1][0], step = b - a > 90 ? 10 : b - a > 45 ? 5 : 1, groups = []; for (let y = Math.floor(a / step) * step; y <= b; y += step) groups.push(y);
    const values = groups.map((g) => years.filter(([y]) => y >= g && y < g + step).reduce((t, [, n]) => t + n, 0)), top = groups[values.indexOf(Math.max(...values))];
    chart.innerHTML = '<figure class="chart press-chart"><figcaption><h3>' + (step === 1 ? "Die meisten Nennungen fallen in das Jahr " + top : "Die meisten Nennungen fallen in die Jahre " + top + " bis " + (top + step - 1)) + "</h3><p>Zeitungsseiten je " + (step === 1 ? "Jahr" : step + " Jahre") + ". Wie viele Zeitungen digitalisiert sind, schwankt je Zeitraum. Ein Klick grenzt ein.</p></figcaption>" + columns(groups.map(String), [{ name: "Seiten", cls: "c-main", values }], { height: 150, width: Math.min(900, Math.max(320, chart.clientWidth || 900)), key: String(step) }) + "</figure>";
  };
  const draw = context.redraw = () => {
    if (s.error) { out.innerHTML = '<p class="note-line">' + icon("warn") + esc(s.error) + "</p>"; return; }
    if (!s.pages.length) { out.innerHTML = s.busy ? '<p class="working" role="status"><span></span>' + esc(stock().about) + " wird durchsucht</p>" : s.done ? '<p class="soft">Keine Seite gefunden. Die Texterkennung liest Fraktur oft falsch: kürzere Wörter, ein * am Wortende oder andere Schreibweisen helfen.</p>' : '<p class="soft">Durchsucht ' + collections.length + " Bestände im Volltext: Zeitungen aus fünf Ländern, Schulbücher, Lexika, Zeitschriften und Millionen gescannter Bücher. Mehrere Wörter müssen auf derselben Seite oder im selben Text stehen.</p>"; return; }
    out.innerHTML = '<p class="soft press-count">' + s.total.toLocaleString("de-DE") + " " + esc(stock().unit) + ", " + esc(stock().about) + "</p>" + s.pages.map((x) => { const known = context.known(pressItem(x, s.q, stock())); return '<article class="hit source" data-id="' + esc(x.id) + '"><div class="hit-main"><a class="work-link" target="_blank" rel="noreferrer" href="' + href(x.url) + '" title="' + esc(x.full) + '">' + esc(x.headline || x.paper) + "</a><p>" + esc([x.headline && x.paper, germanDay(x.date), x.page && (stock().kind === "book" ? "Bild " : "S. ") + x.page, x.place, x.subject].filter(Boolean).join(", ")) + "</p>" + x.snippets.map((t) => '<p class="snippet">' + marked(t) + "</p>").join("") + '</div><div class="hit-actions">' + (known ? '<span class="flag used">liegt bereit</span>' : '<button type="button" class="btn small" data-take>Übernehmen</button>') + '<a class="icon-btn" target="_blank" rel="noreferrer" href="' + href(x.url) + '" aria-label="Seite im Zeitungsportal öffnen" title="Seite im Zeitungsportal öffnen">' + icon("open") + "</a></div></article>"; }).join("") + (s.pages.length < s.total ? '<div class="btn-row center"><button type="button" class="btn plain" data-next' + (s.busy ? " disabled" : "") + ">Weitere Seiten laden</button></div>" : "");
  };
  /** Trefferzahlen der übrigen Bestände, nacheinander zu zweit, damit Leitung für die Oberfläche bleibt. */
  const count10 = (run, scope) => { const rest = collections.filter((c) => s.counts[c.id] === undefined); rest.forEach((c) => { s.counts[c.id] = null; }); drawStocks(); [0, 1].forEach(async () => { while (rest.length) { const c = rest.shift(); let n; try { n = (await c.search(s.q, { ...scope, place: "", rows: 1 })).total; } catch { n = "?"; } if (run.key !== undefined && run.key !== s.key) return; s.counts[c.id] = n; drawStocks(); } }); };
  const search = async (more = false) => {
    const run = (s.run += 1), scope = { from: s.from, to: s.to, place: stock().places ? s.place : "" }, key = s.q + "|" + s.from + "|" + s.to; if (key !== s.key) { s.key = key; s.counts = {}; } s.busy = true; s.error = ""; if (!more) { s.pages = []; s.total = 0; s.done = false; } draw();
    try { const c = stock(), r = await c.search(s.q, { ...scope, start: more ? s.pages.length : 0 }); if (run !== s.run) return; s.pages.push(...r.pages); s.total = r.total; s.counts[c.id] = r.total; drawStocks(); } catch (error) { if (run === s.run) s.error = error.message; } finally { if (run === s.run) { s.busy = false; s.done = true; } }
    if (run !== s.run) return; draw();
    if (!more) count10({ key: s.key }, scope); if (more || !s.total || !stock().years) { if (!stock().years) s.years = []; drawChart(); return; }
    s.busy = true; drawChart(); s.busy = false;
    // Verlauf und Orte rechnet das Portal langsam, deshalb erst nach den Treffern.
    const years = pressYears(s.q, { place: s.place, ...(s.from ? { from: Number(s.from) } : {}), ...(s.to ? { to: Number(s.to) } : {}) }).then((r) => { if (run === s.run) { s.years = r.years; drawChart(); } }).catch(() => { if (run === s.run) { s.years = []; drawChart(); } });
    await years; if (!s.places && run === s.run) pressPlaces(s.q, scope).then((r) => { if (run === s.run) { s.places = r; drawPlaces(); } }).catch(() => {});
  };
  drawStocks(); drawPlaces(); drawChart(); draw(); tips(chart);
  tabs.onclick = (e) => { const b = e.target.closest("[data-stock]"); if (!b || b.dataset.stock === s.stock) return; read(); s.stock = b.dataset.stock; s.years = null; s.pages = []; s.total = 0; s.done = false; s.error = ""; drawStocks(); drawChart(); if (s.q) search().catch(fail); else draw(); };
  const read = () => { Object.assign(s, { q: clean(E.q.value), from: E.from.value, to: E.to.value, place: E.place.value }); };
  form.onsubmit = (e) => { e.preventDefault(); const old = s.q; read(); if (old !== s.q) { s.places = null; s.place = ""; drawPlaces(); } s.years = null; search().catch(fail); };
  E.place.onchange = () => { read(); s.years = null; search().catch(fail); };
  chart.onclick = (e) => { const p = e.target.closest("[data-pick]")?.dataset.pick; if (!p) return; const [step, y] = p.split(":").map(Number); E.from.value = y; E.to.value = y + step - 1; read(); s.years = null; search().catch(fail); };
  chart.onkeydown = (e) => { if (e.key === "Enter") e.target.closest("[data-pick]")?.dispatchEvent(new MouseEvent("click", { bubbles: true })); };
  out.onclick = (e) => { if (e.target.closest("[data-next]")) return search(true).catch(fail); const b = e.target.closest("[data-take]"); if (b) { const x = s.pages.find((p) => p.id === b.closest("[data-id]").dataset.id); take(projectId, [pressItem(x, s.q, stock())]).then(async () => { context.known = indexMaterial(await loadMaterial(projectId)); draw(); }).catch(fail); } };
  if (preset) search().catch(fail);
}
