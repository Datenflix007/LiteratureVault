// Weitere Volltextbestände neben dem Deutschen Zeitungsportal. Jeder liefert Seiten
// in derselben Form: Blatt oder Buch, Datum, Seite, Fundstelle, Link.
import { vaultFetch, vaultJson } from "./net.js";
import { clean } from "./names.js";
import { decode } from "./works.js";

const E = encodeURIComponent, list = (v) => (v === undefined || v === null ? [] : [].concat(v));
/** Suchzeile zerlegen: "feste Wendung", -Ausschluss, Wort*. */
export const terms = (text) => [...clean(text).matchAll(/(-?)(?:"([^"]+)"|(\S+))/g)].map(([, minus, phrase, word]) => ({ not: Boolean(minus), phrase: Boolean(phrase), text: (phrase || word).replace(/["\\]/g, " ").trim() })).filter((t) => /[\p{L}\d]/u.test(t.text));
const bare = (t) => !t.phrase && /^[\p{L}\d]+\*?$/u.test(t.text) && !/^(AND|OR|NOT|TO|NEAR)$/.test(t.text);
const quoted = (t) => (bare(t) ? t.text : '"' + t.text.replace(/\*/g, "") + '"');
/** Verknüpfung mit AND und NOT, wie sie Solr, CQL und die Norweger verstehen. */
export const andQuery = (text, { prefix = "", not = " AND NOT " } = {}) => { const all = terms(text); return all.filter((t) => !t.not).map((t) => prefix + quoted(t)).join(" AND ") + all.filter((t) => t.not).map((t) => not + prefix + quoted(t)).join(""); };
/** Abfrage für die Korpora des DWDS: alle Wörter im selben Text. */
export const ddcQuery = (text, from, to) => {
  const all = terms(text), word = (t) => { const w = t.text.replace(/[^\p{L}\d\s*-]/gu, " ").trim(); return /^[\p{L}\d]+$/u.test(w) ? w : /^[\p{L}\d]+\*$/u.test(w) ? w : '"' + w.replace(/\*/g, "").replace(/-/g, " ").replace(/\s+/g, " ") + '"'; };
  // Ein Bindestrichwort ist im Korpus ein einziges Wort und wird deshalb genau so gesucht.
  const one = (t) => (/^[\p{L}\d]+(-[\p{L}\d]+)+$/u.test(t.text) ? "@" + "'" + t.text + "'" : word(t));
  const yes = all.filter((t) => !t.not).map(one), no = all.filter((t) => t.not).map((t) => "!" + one(t));
  return [...yes, ...no].join(" && ") + (yes.length + no.length > 1 ? " #within file" : "") + (from || to ? " #asc_date[" + (from || 1000) + "," + (to || 2100) + "]" : "");
};

/* --- Luxemburg ------------------------------------------------------------ */
const luxNames = { luxwort: "Luxemburger Wort", tageblatt: "Escher Tageblatt", obermosel: "Obermosel-Zeitung", luxemburgerzeitung1868: "Luxemburger Zeitung", luxemburgerzeitung1858: "Luxemburger Zeitung", indeplux: "L’Indépendance luxembourgeoise", buergerbeamten: "Bürger- und Beamten-Zeitung", waechtersauer: "Der Wächter an der Sauer", volksblatt: "Luxemburger Volksblatt", dunioun: "D’Unio’n", luxembourg1935: "Luxembourg", lunion: "L’Union" };
export function parseLux(d) {
  return { total: d.data?.numFound || 0, pages: list(d.data?.articles).map((a) => {
    const page = Number((/(\d+)$/.exec(a.wordCoordinateSnippets?.[0]?.coordinates?.[0]?.page || "") || [])[1]) || 1, ark = String(a.pid || "").replace(/^ark:\/?/, "");
    // Der Bestand liefert Wortpositionen statt Text: daraus entsteht die Fundstelle.
    const snippets = list(a.wordCoordinateSnippets).slice(0, 3).map((s) => list(s.coordinates).map((w) => (w.hit ? "<em>" + w.word + "</em>" : w.word)).join(" ")).filter(Boolean);
    const known = luxNames[a.collection], raw = String(a.collection || "").replace(/\d+$/, "");
    return { id: "lu:" + a.id, headline: clean(a.title).replace(/\.$/, ""), paper: known || raw.charAt(0).toUpperCase() + raw.slice(1), full: known || a.collection, date: String(a.date || "").slice(0, 10), year: Number(String(a.date).slice(0, 4)) || 0, page, place: "Luxemburg", snippets: snippets.length ? ["… " + snippets.join(" … ") + " …"] : [], url: "https://viewer.eluxemburgensia.lu/ark:" + ark + "/pages/" + page + (a.begin ? "/articles/" + a.begin : "") };
  }) };
}

/* --- Niederlande (Delpher) ------------------------------------------------ */
export function parseDelpher(xml) {
  const get = (b, t) => clean(decode((new RegExp("<(?:dc|dcx):" + t + "\\b[^>]*>([\\s\\S]*?)</(?:dc|dcx):" + t + ">").exec(b) || [])[1] || ""));
  return { total: Number((/numberOfRecords>(\d+)/.exec(xml) || [])[1] || 0), pages: [...xml.matchAll(/<srw:recordData>([\s\S]*?)<\/srw:recordData>/g)].map(([, b]) => {
    const name = [get(b, "papertitle"), get(b, "publisher")].find((v) => v && !/^\[?s\.\s?n\.?/i.test(v)) || ""; const id = get(b, "identifier").replace(/:ocr$/, ""), date = get(b, "date").slice(0, 10).replace(/\//g, "-");
    return { id: "nl:" + id.split("urn=").pop(), headline: get(b, "title").replace(/\.$/, ""), paper: name, full: name || "Den Namen der Zeitung zeigt erst das Digitalisat", date, year: Number(date.slice(0, 4)) || 0, page: Number(get(b, "page")) || 0, place: get(b, "spatialCreation") || "", snippets: [], url: id.replace(/^http:/, "https:") };
  }) };
}

/* --- Norwegen ------------------------------------------------------------- */
export function parseNorwegianPapers(d) {
  return { total: d.page?.totalElements || 0, pages: list(d._embedded?.items).map((i) => {
    const m = i.metadata || {}, t = String(m.originInfo?.issued || ""), date = t.length === 8 ? t.slice(0, 4) + "-" + t.slice(4, 6) + "-" + t.slice(6) : t, urn = m.identifiers?.urn || "";
    return { id: "no:" + (urn || i.id), paper: clean(m.title), full: clean(m.title), date, year: Number(t.slice(0, 4)) || 0, page: 0, place: m.geographic?.city || "", snippets: [], url: "https://www.nb.no/items/" + (urn || i.id), closed: i.accessInfo?.viewability === "NONE" || i.accessInfo?.isPublicDomain === false };
  }) };
}

/* --- Tschechien ----------------------------------------------------------- */
export function parseKramerius(d) {
  return { total: d.response?.numFound || 0, pages: list(d.response?.docs).map((x) => {
    const t = String(x.datum_str || ""), m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(t), date = m ? m[3] + "-" + m[2].padStart(2, "0") + "-" + m[1].padStart(2, "0") : t;
    return { id: "cz:" + x.PID, paper: clean(x.root_title).split(/\s*[:;]\s/)[0], full: clean(x.root_title), date, year: Number((/\d{4}/.exec(t) || [])[0]) || 0, page: Number((/\d+/.exec(list(x.details)[0] || "") || [])[0]) || 0, place: "", snippets: list(d.highlighting?.[x.PID]?.text_ocr).map((s) => "… " + clean(s).replace(/<\/em>([-\s]?)<em>/g, "$1") + " …"), url: "https://kramerius5.nkp.cz/uuid/" + x.PID };
  }) };
}

/* --- Korpora des DWDS ----------------------------------------------------- */
const ddcLink = { gei_digital: (m, p) => "https://gei-digital.gei.de/viewer/image/" + m.basename + "/" + (p || 1) + "/", dta: (m, p) => "https://www.deutschestextarchiv.de/" + m.basename + (p ? "/" + p : ""), dingler: (m) => "https://dingler.bbaw.de/articles/" + String(m.basename).split("/").pop() + ".html" };
export function parseDdc(d, corpus, query = "") {
  const seen = new Map(), pages = [];
  for (const h of list(d.hits_)) {
    const m = h.meta_ || {}, page = Number(h.matches?.[0]?.page) || 0, key = m.basename + "|" + page;
    const join = (words) => list(words).reduce((s, w) => s + (String(w.ws) === "0" || !s ? "" : " ") + (w.hl_ ? "<em>" + w.w + "</em>" : w.w), "");
    const text = clean(list(h.ctx_).map(join).filter(Boolean).join(" "));
    if (seen.has(key)) { if (text && seen.get(key).snippets.length < 3) seen.get(key).snippets.push(text); continue; }
    const date = String(m.date_ || ""), day = /^\d{4}-\d\d-\d\d$/.test(date) && !/-12-31$/.test(date);
    const link = ddcLink[corpus]?.(m, page) || (/^https?:/.test(m.url || "") ? m.url : "https://ddc.dwds.de/dstar/" + corpus + "/dstar.perl?q=" + E(query));
    const x = { id: corpus + ":" + key, paper: clean(day ? String(m.bibl || "").replace(/\.?\s*\d{4}-\d\d-\d\d\.?$/, "") : String(m.title || m.bibl || "").split(/\s*;\s|\s*\[/)[0]), full: clean(m.bibl || m.title), date: day ? date : date.slice(0, 4), year: Number(date.slice(0, 4)) || 0, page, place: m.place || "", publisher: m.publisher || "", authors: clean(m.author || m.editor || "").split(/\s*[:;]\s*(?=\p{Lu})/u).filter(Boolean), edited: !clean(m.author) && Boolean(clean(m.editor)), subject: [m.unterrichtsfach, m.schulform].filter(Boolean).join(", "), snippets: text ? [text] : [], url: link };
    seen.set(key, x); pages.push(x);
  }
  return { total: Number(d.nhits_) || 0, pages };
}
const ddc = (corpus, name, about, kind) => ({
  id: corpus, name, about, kind, unit: "Fundstellen",
  async search(q, { from, to, start = 0, rows = 20, signal } = {}) {
    const query = ddcQuery(q, from, to), d = await vaultJson("https://ddc.dwds.de/dstar/" + corpus + "/dstar.perl?fmt=json&limit=" + rows + "&start=" + (start + 1) + "&q=" + E(query), { signal });
    if (d.error_) throw new Error("Das Korpus versteht diese Suche nicht: " + clean(d.error_).slice(0, 120));
    return parseDdc(d, corpus, query);
  }
});

/* --- Internet Archive ----------------------------------------------------- */
export function parseArchiveText(d) {
  const h = d.response?.body?.hits || {};
  return { total: h.total || 0, pages: list(h.hits).map((x) => { const f = x.fields || {}; return { id: "ia:" + f.identifier, paper: clean(list(f.title)[0]), full: clean(list(f.title)[0]), date: String(f.year || String(f.date || "").slice(0, 4) || ""), year: Number(f.year) || Number(String(f.date || "").slice(0, 4)) || 0, page: 0, place: "", authors: list(f.creator).map(clean), subject: list(f.collection).includes("inlibrary") ? "zum Ausleihen" : "", snippets: list(x.highlight?.text).slice(0, 3).map((s) => "… " + clean(s).replace(/\{\{\{/g, "<em>").replace(/\}\}\}/g, "</em>") + " …"), url: "https://archive.org" + (f.__href__ || "/details/" + f.identifier) }; }) };
}
/* --- Wikisource und Old Bailey ------------------------------------------- */
const wikisource = (lang, name, about) => ({ id: "ws" + lang, name, about, kind: "web", unit: "Seiten", undated: true,
  async search(q, { start = 0, rows = 20, signal } = {}) { const d = await vaultJson("https://" + lang + ".wikisource.org/w/api.php?action=query&list=search&format=json&srsearch=" + E(q) + "&srlimit=" + rows + "&sroffset=" + start, { signal }); return { total: d.query?.searchinfo?.totalhits || 0, pages: list(d.query?.search).map((s) => ({ id: "ws" + lang + s.pageid, paper: s.title, full: s.title, date: "", year: 0, page: 0, place: "", snippets: [clean(decode(s.snippet.replace(/<span class="searchmatch">/g, "[[[").replace(/<\/span>/g, "]]]").replace(/<[^>]+>/g, "")).replace(/\[\[\[/g, "<em>").replace(/\]\]\]/g, "</em>"))], url: "https://" + lang + ".wikisource.org/wiki/" + encodeURIComponent(s.title.replace(/ /g, "_")) })) }; } });
export function parseOldBailey(d, q) {
  const words = terms(q).filter((t) => !t.not).map((t) => t.text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), mark = words.length ? new RegExp("(" + words.join("|") + ")", "gi") : null;
  return { total: typeof d.hits?.total === "object" ? d.hits.total.value : d.hits?.total || 0, pages: list(d.hits?.hits).map((h) => { const s = h._source || {}, m = /(\d{1,2})(?:st|nd|rd|th) (\w+) (\d{4})/.exec(s.title || ""), month = m ? ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"].indexOf(m[2]) + 1 : 0, date = month ? m[3] + "-" + String(month).padStart(2, "0") + "-" + m[1].padStart(2, "0") : "", at = mark ? Math.max(0, String(s.text).search(mark)) : 0; return { id: "ob:" + s.idkey, paper: clean(s.title), full: clean(s.title), date, year: m ? Number(m[3]) : 0, page: 0, place: "London", snippets: [(at > 130 ? "… " : "") + clean(String(s.text).slice(Math.max(0, at - 130), at + 260)).replace(mark || /$^/, "<em>$1</em>") + " …"], url: "https://www.oldbaileyonline.org/record/" + s.idkey }; }) };
}

const day = (y, end) => String(y) + (end ? "-12-31" : "-01-01");
export const stocks = [
  { id: "lu", name: "Luxemburg", about: "Deutsch- und französischsprachige Zeitungen, erschlossen nach Artikeln", kind: "newspaper", unit: "Artikel",
    search: async (q, { from, to, start = 0, rows = 20, signal } = {}) => parseLux(await vaultJson("https://viewer.eluxemburgensia.lu/api/viewer2/search?" + new URLSearchParams({ query: andQuery(q), start: String(start), rows: String(rows), ...(from || to ? { startDate: day(from || 1700), endDate: day(to || 2100, true) } : {}) }), { signal })) },
  { id: "cz", name: "Tschechien", about: "Periodika der Nationalbibliothek Prag, darunter Bohemia", kind: "newspaper", unit: "Seiten",
    search: async (q, { from, to, start = 0, rows = 20, signal } = {}) => parseKramerius(await vaultJson("https://kramerius5.nkp.cz/search/api/v5.0/search?" + new URLSearchParams({ wt: "json", q: andQuery(q, { prefix: "text_ocr:" }) + " AND model_path:periodical*", rows: String(rows), start: String(start), fl: "PID,datum_str,details,root_title", hl: "true", "hl.fl": "text_ocr", "hl.snippets": "2", ...(from || to ? { fq: "datum_begin:[" + (from || 1500) + " TO " + (to || 2100) + "]" } : {}) }), { signal })) },
  { id: "nl", name: "Niederlande", about: "Delpher, Zeitungsartikel bis 1995, niederländisch", kind: "newspaper", unit: "Artikel",
    search: async (q, { from, to, start = 0, rows = 20, signal } = {}) => parseDelpher(await vaultFetch("https://jsru.kb.nl/sru/sru?" + new URLSearchParams({ operation: "searchRetrieve", "x-collection": "DDD_artikel", query: andQuery(q, { not: " NOT " }) + (from || to ? ' AND date within "' + (from || 1600) + " " + (to || 2000) + '"' : ""), maximumRecords: String(rows), startRecord: String(start + 1) }), { signal })) },
  { id: "no", name: "Norwegen", about: "Zeitungen der Nationalbibliothek, auch die Deutsche Zeitung in Norwegen", kind: "newspaper", unit: "Ausgaben",
    search: async (q, { from, to, start = 0, rows = 20, signal } = {}) => parseNorwegianPapers(await vaultJson("https://api.nb.no/catalog/v1/items?" + new URLSearchParams([["q", andQuery(q)], ["searchType", "FULL_TEXT_SEARCH"], ["size", String(rows)], ["page", String(Math.floor(start / rows))], ["filter", "mediatype:aviser"], ...(from || to ? [["filter", "date:[" + (from || 1700) + "0101 TO " + (to || 2100) + "1231]"]] : [])]), { signal })) },
  { id: "ia", name: "Internet Archive", about: "Volltext von Millionen gescannter Bücher und Zeitschriften aus aller Welt", kind: "book", unit: "Titel",
    // Zehn je Seite und keine Facetten: Mehr bringt den dortigen Volltextindex regelmäßig zum Abbruch.
    search: async (q, { from, to, start = 0, signal } = {}) => {
      try { return parseArchiveText(await vaultJson("https://archive.org/services/search/beta/page_production/?" + new URLSearchParams({ service_backend: "fts", user_query: andQuery(q), hits_per_page: "10", page: String(Math.floor(start / 10) + 1), aggregations: "false", ...(from || to ? { filter_map: JSON.stringify({ year: { [from || 1000]: "gte", [to || 2100]: "lte" } }) } : {}) }), { signal })); }
      catch (error) { if (/HTTP 400|HTTP 50|rechtzeitig/.test(error.message)) throw new Error("Die Volltextsuche des Internet Archive ist gerade überlastet. Genauere Wörter helfen, sonst in einigen Minuten noch einmal suchen."); throw error; }
    } },
  ddc("gei_digital", "Schulbücher", "GEI-Digital, deutsche Schulbücher von 1648 bis 1921", "book"),
  ddc("boersenblatt", "Börsenblatt", "Börsenblatt für den deutschen Buchhandel, 1834 bis 1945", "newspaper"),
  ddc("gartenlaube", "Gartenlaube", "Die Gartenlaube, 1853 bis 1899", "book"),
  ddc("dta", "Textarchiv", "Deutsches Textarchiv, Drucke von etwa 1600 bis 1900", "book"),
  ddc("reichstag", "Reichstag", "Handbücher und Verzeichnisse des Reichstags", "book"),
  ddc("dingler", "Dingler", "Polytechnisches Journal, 1820 bis 1931", "book"),
  wikisource("de", "Wikisource", "Lexika wie ADB, Pierer und Meyers, Quellen und Zeitschriften"),
  wikisource("en", "Wikisource englisch", "Encyclopædia Britannica 1911, New York Times und mehr"),
  { id: "ob", name: "Old Bailey", about: "Londoner Strafprozesse, 1674 bis 1913, englisch", kind: "web", unit: "Prozesse", undated: true,
    search: async (q, { start = 0, signal } = {}) => parseOldBailey(await vaultJson("https://www.dhi.ac.uk/api/data/oldbailey_record?text=" + E(terms(q).filter((t) => !t.not).map((t) => (t.phrase ? '"' + t.text + '"' : t.text)).join(" ")) + "&from=" + start, { signal }), q) }
];
