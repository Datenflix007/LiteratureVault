// Zitieren: einheitliche Titelaufnahme, Zitierstile, Fußnoten, BibTeX.
// Stile und Kurztitelregeln aus PaperMaker, erweitert um Archivalien.
import { clean, fold, splitName } from "./names.js";

export const citationStyles = { germania: "Geschichte (Germania Sacra)", chicago: "Chicago Notes", apa: "APA", manual: "Eigenes Muster" };
export const shortModes = { "author-short": "Nachname, Kurztitel", "author-year": "Nachname Jahr", short: "Nur Kurztitel" };
export const citeDefaults = { citationStyle: "germania", shortTitleMode: "author-short", firstCitationFull: true, useIbid: true, authorCaps: false, archiveUrls: true, manualPattern: "{author}: {title}, {place} {year}, {locator}." };

const join = (parts, separator = ", ") => parts.map((p) => String(p ?? "").trim()).filter(Boolean).join(separator);
const year = (value) => (/(?<!\d)(1[0-9]\d{2}|20\d{2})(?!\d)/.exec(value || "") || [])[1] || "";
const TYPES = { book: "book", bookSection: "collection", encyclopediaArticle: "collection", dictionaryEntry: "collection", conferencePaper: "collection", journalArticle: "article", magazineArticle: "article", newspaperArticle: "newspaper", thesis: "thesis", webpage: "web", blogPost: "web", manuscript: "archive", letter: "archive" };

/** Zotero-Eintrag → Titelaufnahme. Zotero bleibt die maßgebliche Quelle. */
export function fromZotero({ data, kind }) {
  const people = data.creators || [];
  const name = (c) => (c.name ? c.name : join([c.lastName, c.firstName]));
  const authors = people.filter((c) => !["editor", "seriesEditor", "translator", "contributor", "recipient"].includes(c.creatorType)).map(name);
  const editors = people.filter((c) => c.creatorType === "editor").map(name);
  const isArchive = Boolean(data.archive || data.archiveLocation) && ["document", "manuscript", "letter", "report", "map", "artwork"].includes(data.itemType);
  const type = isArchive ? "archive" : TYPES[data.itemType] || (data.publicationTitle ? "article" : "book");
  const host = data.bookTitle || data.encyclopediaTitle || data.dictionaryTitle || data.proceedingsTitle || data.publicationTitle || data.websiteTitle || "";
  return {
    id: "z:" + data.key, zoteroKey: data.key, kind: kind || (isArchive ? "source" : "literature"), type, title: data.title || "Ohne Titel", shortTitle: data.shortTitle || "",
    authors: authors.length ? authors : type === "collection" ? [] : editors, edited: !authors.length && editors.length > 0 && type !== "collection", editors: type === "collection" ? editors : [],
    year: year(data.date), date: data.date || "", place: data.place || "", publisher: data.publisher || data.university || data.institution || "", container: type === "book" || type === "archive" ? "" : host,
    volume: data.volume || "", issue: data.issue || "", pages: data.pages || "", edition: data.edition || "", series: join([data.series, data.seriesNumber], " "), doi: data.DOI || "", isbn: data.ISBN || "", url: data.url || "", accessed: data.accessDate || "",
    archive: isArchive ? { institution: data.archive || data.libraryCatalog || "", collection: "", reference: data.archiveLocation || data.callNumber || "" } : null, status: "geprueft", note: ""
  };
}

const flip = (name) => { const { firstName, lastName } = splitName(name); return { firstName, lastName }; };
function people(ref, settings, reverse = true) {
  const list = (ref.authors || []).filter(Boolean).map((n) => {
    const { firstName, lastName } = flip(n);
    const last = settings.authorCaps ? lastName.toLocaleUpperCase("de") : lastName;
    return reverse ? join([last, firstName]) : join([firstName, last], " ");
  });
  const names = list.length > 3 ? list[0] + " u. a." : list.join(" / ");
  return names + (ref.edited && names ? " (Hrsg.)" : "");
}
const withDot = (value) => { const t = clean(value).replace(/\b(S|Bl|Bd|Sp|H|Nr|Fol)\. (?=\d)/g, "$1.\u00a0"); return !t || /[.!?…]$/.test(t) ? t : t + "."; };
const day = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ""); return m ? m[3] + "." + m[2] + "." + m[1] : iso || ""; };
const pagesOf = (pages) => (pages ? (/^\D/.test(pages) ? pages : "S. " + pages.replace(/(\d)\s*-+\s*(\d)/g, "$1–$2")) : "");
const editionOf = (e) => (!e ? "" : /^\d+$/.test(e) ? e + ". Aufl." : e);

function archival(ref, settings) {
  const a = ref.archive || {};
  const quoted = ref.title && ref.title !== a.reference ? "„" + ref.title + "“" : "";
  const main = join([a.institution, a.collection, a.reference, quoted, ref.date || ref.year]);
  return settings.archiveUrls && ref.url ? main + ", online: " + ref.url + (ref.accessed || ref.provenance?.retrievedAt ? " (abgerufen am " + day(ref.accessed || ref.provenance.retrievedAt) + ")" : "") : main;
}

/** Zeitungsseite: „Hamburger Echo, 07.06.1929, S. 5“, mit Artikelüberschrift, sobald eine eingetragen ist. */
function newspaper(ref, settings) {
  const bare = !ref.title || (ref.container && ref.title.startsWith(ref.container)), author = people(ref, settings);
  const main = (author ? author + ": " : "") + join([bare ? "" : settings.citationStyle === "germania" ? ref.title : "„" + ref.title + "“", (bare ? "" : "in: ") + (ref.container ? ref.container + (ref.place && !fold(ref.container).includes(fold(ref.place.replace(/\s*\(.*$/, ""))) ? " (" + ref.place.replace(/\s*\(.*$/, "") + ")" : "") : "[Zeitung fehlt]"), day(ref.date) || ref.year, pagesOf(ref.pages)]);
  return settings.archiveUrls && ref.url ? main + ", online: " + ref.url + (ref.accessed || ref.provenance?.retrievedAt ? " (abgerufen am " + day(ref.accessed || ref.provenance.retrievedAt) + ")" : "") : main;
}

function pattern(template, ref, locator) {
  const values = { author: people(ref, {}), title: ref.title, shortTitle: ref.shortTitle, place: ref.place, year: ref.year, publisher: ref.publisher, container: ref.container, volume: ref.volume, pages: ref.pages, url: ref.url, institution: ref.archive?.institution, reference: ref.archive?.reference, locator };
  return template.replace(/\{(\w+)\}/g, (_, key) => values[key] || "").replace(/\s+([,.:;)])/g, "$1").replace(/([,:;])(?=[,.:;])/g, "").replace(/\s+/g, " ").replace(/^[\s,.:;]+/, "").trim();
}

/** Vollständige Titelaufnahme ohne Schlusspunkt. */
export function formatFull(ref, settings = citeDefaults, locator = "") {
  if (!ref) return "";
  if (settings.citationStyle === "manual") return pattern(settings.manualPattern || citeDefaults.manualPattern, ref, locator).replace(/\.$/, "");
  if (ref.type === "archive" || (ref.archive?.reference && ref.type === "object")) return archival(ref, settings);
  if (ref.type === "newspaper") return newspaper(ref, settings);
  const author = people(ref, settings);
  const lead = author ? author + ": " : "";
  const volume = join([ref.volume, ref.issue && (ref.volume ? "H. " + ref.issue : ref.issue)]);
  const web = ref.url ? join([ref.url, (ref.accessed || ref.provenance?.retrievedAt) && "(abgerufen am " + day(ref.accessed || ref.provenance.retrievedAt) + ")"], " ") : "";
  if (settings.citationStyle === "apa") {
    const head = author ? author.replace(/ \/ /g, ", ") + " (" + (ref.year || "o. J.") + "). " + ref.title : ref.title + " (" + (ref.year || "o. J.") + ")";
    if (ref.type === "article") return join([head + ". " + join([ref.container, join([ref.volume, ref.issue && "(" + ref.issue + ")"], ""), ref.pages]), ref.doi && "https://doi.org/" + ref.doi], ". ");
    if (ref.type === "collection") return head + ". In " + join([ref.editors?.length && ref.editors.join(" / ") + " (Hrsg.)", ref.container]) + (ref.pages ? " (S. " + ref.pages + ")" : "") + (ref.publisher ? ". " + ref.publisher : "");
    if (ref.type === "web") return head + (web ? ". " + web : "");
    return head + (ref.publisher || ref.place ? ". " + (ref.publisher || ref.place) : "");
  }
  if (settings.citationStyle === "chicago") {
    const start = author ? withDot(author) + " " : "";
    if (ref.type === "article") return start + "„" + ref.title + ".“ " + join([ref.container, ref.volume], " ") + (ref.issue ? ", Nr. " + ref.issue : "") + (ref.year ? " (" + ref.year + ")" : "") + (ref.pages ? ": " + ref.pages : "");
    if (ref.type === "collection") return start + "„" + ref.title + ".“ In " + join([ref.container, ref.editors?.length && "hrsg. von " + ref.editors.map((e) => { const n = flip(e); return join([n.firstName, n.lastName], " "); }).join(" und "), ref.pages]) + ". " + join([join([ref.place, ref.publisher], ": "), ref.year]);
    if (ref.type === "web") return start + "„" + ref.title + ".“ " + web;
    return start + withDot(ref.title) + " " + join([join([ref.place, ref.publisher], ": "), ref.year]);
  }
  if (ref.type === "article") return lead + join([ref.title, "in: " + join([ref.container || "[Zeitschrift fehlt]", volume], " ") + (ref.year ? " (" + ref.year + ")" : ""), pagesOf(ref.pages)]);
  if (ref.type === "collection") return lead + join([ref.title, "in: " + (ref.editors?.length ? people({ authors: ref.editors, edited: true }, settings) + ": " : "") + (ref.container || "[Sammelband fehlt]"), ref.volume && "Bd. " + ref.volume, editionOf(ref.edition), join([ref.place, ref.year], " "), pagesOf(ref.pages)]);
  if (ref.type === "thesis") return lead + join([ref.title, "Diss. " + join([ref.place || ref.publisher, ref.year], " ")]);
  if (ref.type === "web") return lead + join([ref.title, web]);
  return lead + join([ref.title, ref.series && "(" + ref.series + ")", editionOf(ref.edition), join([ref.place, ref.year || "o. J."], " ")]).replace(/, \(/, " (");
}

/** Kurztitel: hinterlegter Kurztitel, sonst erstes tragendes Substantiv. */
export function shortTitle(ref) {
  if (ref.shortTitle) return ref.shortTitle;
  const main = clean(ref.title).split(/[.:–(]\s/)[0].replace(/[„“”»«"]/g, "");
  const words = main.split(" ");
  if (words.length <= 3) return main.replace(/^(Der|Die|Das|Ein|Eine|Zur|Zum)\s+/, "");
  return words.find((w, i) => i > 0 && /^[A-ZÄÖÜ][\wäöüß-]{4,}/.test(w)) || words.slice(0, 3).join(" ");
}

export function formatShort(ref, settings = citeDefaults) {
  if (ref.type === "archive" || (ref.archive?.reference && ref.type === "object")) return join([ref.archive.institution.replace(/^.*\((\w+)\)$/, "$1"), ref.archive.reference]) || ref.title;
  if (ref.type === "newspaper" && !ref.authors?.length) return join([ref.container || shortTitle(ref), day(ref.date) || ref.year]);
  let last = (ref.authors || []).slice(0, 3).map((n) => flip(n).lastName).join(" / ");
  if (settings.authorCaps) last = last.toLocaleUpperCase("de");
  if (settings.shortTitleMode === "author-year") return join([last || shortTitle(ref), ref.year], " ");
  if (settings.shortTitleMode === "short") return shortTitle(ref);
  return join([last, shortTitle(ref)]);
}

/** Text jeder Fußnote in Reihenfolge, mit Erstnennung, Kurztitel und „Ebenda“. */
export function formatNotes(notes, refs, settings = citeDefaults) {
  const byId = refs instanceof Map ? refs : new Map(refs.map((r) => [r.id, r]));
  const cited = new Set();
  let previous = null;
  return notes.map((note) => {
    if (!note.refId) { previous = null; return withDot(note.custom || ""); }
    const ref = byId.get(note.refId);
    if (!ref) { previous = null; return "[Titel nicht mehr vorhanden: " + (note.label || note.refId) + "]"; }
    let text;
    if (settings.useIbid && previous === ref.id) text = join(["Ebenda", note.locator]);
    else if (settings.firstCitationFull && !cited.has(ref.id)) {
      const full = formatFull(ref, settings, note.locator);
      text = settings.citationStyle === "manual" ? full : join([full, note.locator && (ref.pages && ["article", "collection", "newspaper"].includes(ref.type) ? "hier " : "") + note.locator]);
    } else text = join([formatShort(ref, settings), note.locator]);
    // Nach einer Fußnote mit mehreren Belegen wäre „Ebenda“ mehrdeutig.
    previous = note.suffix ? null : ref.id;
    cited.add(ref.id);
    text = join([note.prefix, text], " ");
    if (note.prefix && /^Ebenda/.test(text.slice(note.prefix.length + 1))) text = note.prefix + " ebenda" + text.slice(note.prefix.length + 7);
    return withDot(join([text, note.suffix], /^[,;.]/.test(note.suffix || "") ? "" : ", "));
  });
}

const sortKey = (ref) => fold(ref.authors?.[0] || ref.archive?.institution || ref.title);
export function bibliography(refs, settings = citeDefaults) {
  const sorted = [...refs].sort((a, b) => sortKey(a).localeCompare(sortKey(b), "de") || String(a.year).localeCompare(String(b.year)));
  const line = (ref) => withDot(formatFull(ref, settings));
  const sources = sorted.filter((r) => r.kind === "source");
  return {
    unprinted: sources.filter((r) => r.type === "archive" || r.type === "object").map(line), printed: sources.filter((r) => r.type !== "archive" && r.type !== "object").map(line),
    literature: sorted.filter((r) => r.kind !== "source").map(line)
  };
}

/** Fehlende Angaben, die ein Zitat unvollständig machen. */
export function missingFields(ref) {
  const need = { book: { authors: "Autor:in", place: "Ort", year: "Jahr" }, article: { authors: "Autor:in", container: "Zeitschrift", year: "Jahr", pages: "Seiten" }, collection: { authors: "Autor:in", container: "Sammelband", year: "Jahr", pages: "Seiten" }, newspaper: { container: "Zeitung", date: "Datum", pages: "Seite" }, thesis: { authors: "Autor:in", year: "Jahr" }, web: { url: "Adresse" } }[ref.type];
  if (ref.type === "archive") return [!ref.archive?.institution && "Archiv", !ref.archive?.reference && "Signatur"].filter(Boolean);
  return Object.entries(need || {}).filter(([field]) => !ref[field]?.length).map(([, label]) => label);
}

const slug = (v) => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ß/g, "ss").replace(/[^a-z0-9]/gi, "");
export function bibKeys(refs) {
  const used = new Set();
  return new Map(refs.map((ref) => {
    const base = (slug(ref.authors?.[0] ? flip(ref.authors[0]).lastName : ref.archive?.institution || "Titel").slice(0, 18) || "Titel") + (ref.year || "oJ");
    let key = base;
    for (let i = 0; used.has(key); i += 1) key = base + String.fromCharCode(97 + (i % 26)) + (i > 25 ? Math.floor(i / 26) : "");
    used.add(key);
    return [ref.id, key];
  }));
}

export const texEscape = (v) => String(v ?? "").replace(/[\\{}$&#_%~^]/g, (c) => ({ "\\": "\\textbackslash{}", "~": "\\textasciitilde{}", "^": "\\textasciicircum{}" }[c] || "\\" + c));

export function toBibtex(refs) {
  const keys = bibKeys(refs);
  const types = { article: "article", newspaper: "article", collection: "incollection", thesis: "phdthesis", web: "online", archive: "unpublished", object: "misc" };
  return refs.map((ref) => {
    const fields = {
      author: ref.edited ? "" : (ref.authors || []).join(" and "), editor: ref.edited ? ref.authors.join(" and ") : (ref.editors || []).join(" and "), title: ref.title, shorttitle: ref.shortTitle, year: ref.year, location: ref.place, publisher: ref.publisher, edition: ref.edition, series: ref.series,
      booktitle: ref.type === "collection" ? ref.container : "", date: ref.type === "newspaper" ? ref.date : "", journaltitle: ["article", "newspaper"].includes(ref.type) ? ref.container : "", volume: ref.volume, number: ref.issue, pages: (ref.pages || "").replace(/[–-]+/g, "--"), doi: ref.doi, isbn: ref.isbn,
      howpublished: ref.archive ? join([ref.archive.institution, ref.archive.collection, ref.archive.reference]) : "", url: ref.url, urldate: (ref.accessed || ref.provenance?.retrievedAt || "").slice(0, 10), keywords: ref.kind === "source" ? "quelle" : "literatur"
    };
    return "@" + (types[ref.type] || "book") + "{" + keys.get(ref.id) + ",\n" + Object.entries(fields).filter(([, v]) => String(v || "").trim()).map(([k, v]) => "  " + k + " = {" + (["url", "doi"].includes(k) ? v : texEscape(v)) + "}").join(",\n") + "\n}";
  }).join("\n\n") + "\n";
}

const untex = (v) => v.replace(/\\["'`^~=.]\{?(\w)\}?/g, (m, c) => (m[1] === '"' ? { a: "ä", o: "ö", u: "ü", A: "Ä", O: "Ö", U: "Ü" }[c] || c : c)).replace(/\\ss\b\{?\}?/g, "ß").replace(/\\([&%$#_{}])/g, "$1").replace(/[{}]/g, "").replace(/--/g, "–").trim();
export function parseBibtex(text) {
  const types = { article: "article", incollection: "collection", inproceedings: "collection", inbook: "collection", phdthesis: "thesis", mastersthesis: "thesis", thesis: "thesis", online: "web", webpage: "web", unpublished: "archive" };
  return String(text || "").split(/(?=@\w+\s*\{)/).flatMap((chunk) => {
    const head = /@(\w+)\s*\{\s*([^,\s]+)\s*,([\s\S]*)\}/.exec(chunk);
    if (!head || /^(comment|string|preamble)$/i.test(head[1])) return [];
    const f = {};
    for (const m of head[3].matchAll(/(\w+)\s*=\s*(\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\}|"[^"]*"|[^,\n]+)/g)) f[m[1].toLowerCase()] = untex(m[2].replace(/^[{"]|[}"]$/g, ""));
    const names = (v) => (v ? v.split(/\s+and\s+/) : []);
    const type = types[head[1].toLowerCase()] || "book";
    return [{
      id: "bib:" + head[2], kind: /quelle/.test(f.keywords || "") ? "source" : "literature", type, title: join([f.title, f.subtitle], ". ") || head[2], shortTitle: f.shorttitle || "", authors: names(f.author || (type !== "collection" ? f.editor : "")), edited: !f.author && Boolean(f.editor) && type !== "collection", editors: type === "collection" ? names(f.editor) : [],
      year: year(f.year || f.date), date: "", place: f.location || f.address || "", publisher: f.publisher || "", container: f.booktitle || f.journaltitle || f.journal || "", volume: f.volume || "", issue: f.number || "", pages: f.pages || "", edition: f.edition || "", series: f.series || "",
      doi: f.doi || "", isbn: f.isbn || "", url: f.url || "", accessed: f.urldate || "", archive: type === "archive" ? { institution: f.howpublished || "", collection: "", reference: "" } : null, status: "offen", note: ""
    }];
  });
}
