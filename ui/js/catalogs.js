// Weitere Kataloge und Aufsatzdatenbanken. Sie werden gleichzeitig abgefragt,
// der lokale Server holt die Daten nur stellvertretend (server/quellen.psd1).
import { vaultFetch, vaultJson } from "./net.js";
import { clean } from "./names.js";
import { decode, imprintText, marcRecords, tidy, yearOf } from "./works.js";

const list = (v) => (v === undefined || v === null ? [] : [].concat(v)).filter((x) => x !== "" && x !== null && x !== undefined);
const text = (v) => tidy(decode(String(list(v)[0] ?? "")));
const doiOf = (v) => clean(v).replace(/^https?:\/\/(dx\.)?doi\.org\//i, "").toLowerCase();
const flip = (name) => clean(name).replace(/\s*\((?:VerfasserIn|HerausgeberIn|[^)]*In)\)\s*$/, "");

/** Suchwörter aus allen Feldern. Operatoren verstehen nicht alle Kataloge gleich. */
export const plainQuery = (r) => clean([r.query, r.title, r.author, r.keywords, r.isbn].filter(Boolean).join(" ").replace(/["()]/g, " ").replace(/\b(AND|OR|NOT)\b/g, " "));
const cql = (index, r) => plainQuery(r).split(" ").map((w) => index + "=" + (/^[\p{L}\p{N}-]+$/u.test(w) ? w : '"' + w.replace(/"/g, "") + '"')).join(" and ");
const sru = (base, query, schema, limit, offset, version = "1.2") => base + "?" + new URLSearchParams({ version, operation: "searchRetrieve", query, recordSchema: schema, maximumRecords: String(limit), startRecord: String(offset + 1) });
const totalOf = (xml) => Number((/numberOfRecords>\s*(\d+)/.exec(xml) || [])[1] || 0);

/* --- PICA (K10plus-Verbund) ---------------------------------------------- */
export function picaRecords(xml) {
  return [...xml.matchAll(/<(?:\w+:)?record\b[^>]*picaXML[^>]*>([\s\S]*?)<\/(?:\w+:)?record>/gi)].map(([, body]) => {
    const fields = [...body.matchAll(/<(?:\w+:)?datafield\b([^>]*)>([\s\S]*?)<\/(?:\w+:)?datafield>/g)].map(([, a, inner]) => ({
      tag: (/tag="([^"]+)"/.exec(a) || [])[1], subs: [...inner.matchAll(/<(?:\w+:)?subfield\b[^>]*code="(.)"[^>]*>([\s\S]*?)<\/(?:\w+:)?subfield>/g)].map(([, c, v]) => [c, tidy(decode(v))])
    }));
    const each = (tag) => fields.filter((f) => f.tag === tag);
    const get = (tag, codes) => each(tag).flatMap((f) => f.subs.filter(([c]) => codes.includes(c)).map(([, v]) => v)).filter(Boolean);
    return { each, get, first: (tag, codes) => get(tag, codes)[0] || "" };
  });
}

export function picaItem(r, old = false) {
  const title = tidy(r.get("021A", "a").concat(r.get("021A", "d")).join(". ").replace(/(^|\s)@/g, "$1"));
  if (!title) return null;
  const names = ["028A", "028B", "028C"].flatMap((tag) => r.each(tag)).map((f) => {
    const pick = (codes) => (f.subs.find(([c]) => codes.includes(c)) || [])[1] || "";
    return [pick("Aa"), pick("Dd")].filter(Boolean).join(", ") || pick("8");
  }).filter(Boolean);
  // Kopien alter Drucke tragen in „a“ das Jahr der Digitalisierung, in „r“ das des Drucks.
  const years = [...r.get("011@", "a"), ...(old ? r.get("011@", "r") : []), ...r.get("031A", "j")].map(yearOf).filter(Boolean);
  const ppn = r.first("003@", "0"), article = r.each("031A").length > 0, isbn = r.get("004A", "0A").map((v) => v.replace(/[\s-]/g, "")).filter((v) => /^(97[89])?\d{9}[\dXx]$/.test(v));
  return {
    recordId: ppn, title, authors: [...new Set(names)], year: years.length ? (old ? Math.min(...years) : years[0]) : "", type: article ? "article" : /^Oa|^Aa|^O|^A/.test(r.first("002@", "0")) ? "book" : "book",
    doi: doiOf(r.first("004V", "0")), isbn, issn: r.get("005A", "0"), language: r.first("010@", "a"), place: imprintText(r.get("033A", "p")), publisher: imprintText(r.get("033A", "n")),
    container: article ? tidy((r.first("039B", "a") || r.first("039B", "t") || r.first("027D", "a")).replace(/(^|\s)@/g, "$1")) : "", volume: r.first("031A", "d"), issue: r.first("031A", "e"), pages: r.first("031A", "h"),
    keywords: r.get("044K", "a").concat(r.get("041A", "a")).slice(0, 12), sourceUrl: ppn ? "https://kxp.k10plus.de/DB=2.1/PPNSET?PPN=" + ppn : "", fulltextUrl: r.first("017C", "u"), sourceYear: old && years.length ? Math.min(...years) : ""
  };
}

const pica = (id, base, name, about, group, extra = {}) => ({
  id, name, about, group, ...extra,
  async search(request, { limit, offset, signal }) {
    const xml = await vaultFetch(sru((extra.root || "https://sru.k10plus.de/") + base, cql("pica.all", request), "picaxml", limit, offset), { signal });
    return { total: totalOf(xml), items: picaRecords(xml).map((r) => picaItem(r, extra.old)).filter(Boolean) };
  }
});

/* --- MARC (Alma-Verbünde) ------------------------------------------------- */
export function marcItem(r, link) {
  const title = tidy([...r.get("245", "a"), ...r.get("245", "b")].join(". ")); if (!title) return null;
  const imprint = r.each("264").length ? "264" : "260", host = r.each("773")[0] || {}, fixed = r.raw("008").slice(7, 11), id = r.control("001");
  return {
    recordId: id, title, authors: [...new Set([...r.get("100", "a"), ...r.get("700", "a")])], year: yearOf(r.get(imprint, "c").join(" ")) || (/^\d{4}$/.test(fixed) ? Number(fixed) : ""), type: r.get("502", "a").length ? "dissertation" : host.t ? "article" : "book",
    doi: doiOf(r.get("024", "a").find((v) => /^10\./.test(v)) || ""), isbn: r.get("020", "a").map((v) => v.replace(/[\s-]/g, "")).filter((v) => /^(97[89])?\d{9}[\dXx]$/.test(v)), issn: r.get("022", "a"), language: r.get("041", "a")[0] || "",
    place: imprintText(r.get(imprint, "a")), publisher: imprintText(r.get(imprint, "b")), container: host.t || "", pages: host.g || "", keywords: [...r.get("650", "a"), ...r.get("689", "a"), ...r.get("651", "a")].slice(0, 12), sourceUrl: link(r, id)
  };
}
const alma = (id, base, name, about, link, extra = {}) => ({
  id, name, about, group: "Bibliotheken", ...extra,
  async search(request, { limit, offset, signal }) {
    const xml = await vaultFetch(sru(base, cql("alma.all_for_ui", request), "marcxml", limit, offset), { signal });
    return { total: totalOf(xml), items: marcRecords(xml).map((r) => marcItem(r, link)).filter(Boolean) };
  }
});

/* --- JSON-Schnittstellen -------------------------------------------------- */
const json = (id, name, about, group, url, read, extra = {}) => ({
  id, name, about, group, ...extra,
  async search(request, { limit, offset, signal }) {
    const q = plainQuery(request);
    const r = read(await vaultJson(url(q, limit, offset), { signal }));
    return { total: Number(r.total) || 0, items: r.items.filter((i) => i && i.title) };
  }
});
const E = encodeURIComponent;

export const parseLobid = (d) => ({
  total: d.totalItems, items: list(d.member).map((m) => {
    const p = m.publication?.[0] || {}, article = list(m.type).includes("Article"), host = m.isPartOf?.[0]?.hasSuperordinate?.[0]?.label || "";
    return { recordId: m.hbzId || m.almaMmsId, title: [m.title, m.otherTitleInformation?.[0]].filter(Boolean).join(". "), authors: list(m.contribution).filter((c) => !/^(Verlag|Druck)/.test(c.role?.label || "")).map((c) => c.agent?.label).filter(Boolean).map((n) => n.replace(/\s*\(?\d{4}-(\d{4})?\)?$/, "")), year: yearOf(p.startDate || p.dateStatement) || "", type: list(m.type).includes("Thesis") ? "dissertation" : article ? "article" : "book", isbn: list(m.isbn), issn: list(m.issn), doi: doiOf(list(m.doi)[0]), language: m.language?.[0]?.id?.split("/").pop() || "", place: list(p.location).join("; "), publisher: list(p.publishedBy).join("; "), container: article ? host : "", keywords: list(m.subject).flatMap((s) => (s.componentList ? s.componentList.map((c) => c.label) : [s.label])).filter(Boolean).slice(0, 12), sourceUrl: "https://lobid.org/resources/" + (m.almaMmsId || m.hbzId), fulltextUrl: m.fulltextOnline?.[0]?.id || "" };
  })
});
export const parseOpenLibrary = (d) => ({ total: d.numFound, items: list(d.docs).map((b) => ({ recordId: b.key, title: b.title, authors: list(b.author_name), year: b.first_publish_year || "", type: "book", language: b.language?.[0] || "", sourceUrl: "https://openlibrary.org" + b.key, fulltextUrl: b.public_scan_b && b.ia?.[0] ? "https://archive.org/details/" + b.ia[0] : "", oa: b.public_scan_b ? "open" : "" })) });
export const parseArchiveOrg = (d) => ({ total: d.response?.numFound, items: list(d.response?.docs).map((b) => ({ recordId: b.identifier, title: text(b.title), authors: list(b.creator).map(flip), year: b.year || yearOf(String(list(b.date)[0] || "")) || "", type: "book", publisher: text(b.publisher), language: text(b.language), sourceUrl: "https://archive.org/details/" + b.identifier, fulltextUrl: "https://archive.org/details/" + b.identifier, oa: "open" })) });
export const parseZenodo = (d) => ({ total: d.hits?.total, items: list(d.hits?.hits).map((h) => { const m = h.metadata || {}; return { recordId: String(h.id), title: m.title, authors: list(m.creators).map((c) => c.name), year: yearOf(m.publication_date) || "", type: /article/.test(m.resource_type?.subtype) ? "article" : /thesis/.test(m.resource_type?.subtype) ? "dissertation" : m.resource_type?.type === "publication" ? "book" : m.resource_type?.title || "", abstract: text(m.description), keywords: list(m.keywords), doi: doiOf(h.doi), language: m.language || "", publisher: "Zenodo", container: m.journal?.title || "", volume: m.journal?.volume || "", issue: m.journal?.issue || "", pages: m.journal?.pages || "", sourceUrl: h.links?.self_html || "", oa: m.access_right === "open" ? "open" : "" }; }) });
export const parseDatacite = (d) => ({ total: d.meta?.total, items: list(d.data).map(({ attributes: a }) => ({ recordId: a.doi, title: a.titles?.[0]?.title, authors: list(a.creators).map((c) => c.name), year: a.publicationYear || "", type: /article/i.test(a.types?.resourceTypeGeneral) ? "article" : /dissertation/i.test(a.types?.resourceTypeGeneral) ? "dissertation" : a.types?.resourceTypeGeneral || "", abstract: text(a.descriptions?.[0]?.description), keywords: list(a.subjects).map((s) => s.subject).filter(Boolean).slice(0, 12), doi: doiOf(a.doi), language: a.language || "", publisher: typeof a.publisher === "string" ? a.publisher : a.publisher?.name || "", container: a.container?.title || "", volume: a.container?.volume || "", issue: a.container?.issue || "", pages: [a.container?.firstPage, a.container?.lastPage].filter(Boolean).join("–"), sourceUrl: "https://doi.org/" + a.doi })) });
export const parseDoaj = (d) => ({ total: d.total, items: list(d.results).map(({ bibjson: b, id }) => { const get = (t) => list(b.identifier).find((i) => i.type === t)?.id || ""; return { recordId: id || get("doi"), title: b.title, authors: list(b.author).map((a) => a.name), year: b.year || "", type: "article", abstract: text(b.abstract), keywords: list(b.keywords), doi: doiOf(get("doi")), issn: [get("eissn"), get("pissn")].filter(Boolean), container: b.journal?.title || "", volume: b.journal?.volume || "", issue: b.journal?.number || "", pages: [b.start_page, b.end_page].filter(Boolean).join("–"), publisher: b.journal?.publisher || "", language: b.journal?.language?.length === 1 ? b.journal.language[0].toLowerCase() : "", sourceUrl: get("doi") ? "https://doi.org/" + doiOf(get("doi")) : b.link?.[0]?.url || "", fulltextUrl: b.link?.[0]?.url || "", oa: "open" }; }) });
export const parseHal = (d) => ({ total: d.response?.numFound, items: list(d.response?.docs).map((h) => ({ recordId: h.uri_s, title: text(h.title_s), authors: list(h.authFullName_s), year: h.producedDateY_i || "", type: { ART: "article", COUV: "book-chapter", THESE: "dissertation" }[h.docType_s] || "book", abstract: text(h.abstract_s), doi: doiOf(h.doiId_s || ""), container: h.journalTitle_s || h.bookTitle_s || "", language: list(h.language_s)[0] || "", sourceUrl: h.uri_s })) });
export const parseEric = (d) => ({ total: d.response?.numFound, items: list(d.response?.docs).map((e) => ({ recordId: e.id, title: text(e.title), authors: list(e.author).map((n) => n.replace(/,\s*Ed\.?$/, "")), year: e.publicationdateyear || "", type: /^EJ/.test(e.id) ? "article" : "report", abstract: text(e.description), keywords: list(e.subject), container: text(e.source), publisher: text(e.publisher), sourceUrl: "https://eric.ed.gov/?id=" + e.id })) });
export const parseWikisource = (d) => ({ total: d.query?.searchinfo?.totalhits, items: list(d.query?.search).map((s) => ({ recordId: "ws" + s.pageid, title: s.title, authors: [], year: yearOf(decode(s.snippet)) || "", type: "webpage", abstract: text(s.snippet), publisher: "Wikisource", sourceUrl: "https://de.wikisource.org/wiki/" + E(s.title.replace(/ /g, "_")), fulltextUrl: "https://de.wikisource.org/wiki/" + E(s.title.replace(/ /g, "_")), oa: "open" })) });
export function parseArxiv(xml) {
  const tag = (body, name) => tidy(decode((new RegExp("<" + name + "\\b[^>]*>([\\s\\S]*?)</" + name + ">").exec(body) || [])[1] || ""));
  return { total: Number((/totalResults>(\d+)/.exec(xml) || [])[1] || 0), items: [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, b]) => ({ recordId: tag(b, "id"), title: tag(b, "title"), authors: [...b.matchAll(/<name>([\s\S]*?)<\/name>/g)].map((m) => tidy(decode(m[1]))), year: yearOf(tag(b, "published")) || "", type: "article", abstract: tag(b, "summary"), publisher: "arXiv", language: "en", sourceUrl: tag(b, "id"), oa: "open" })) };
}
export function parseBnf(xml) {
  return { total: totalOf(xml), items: [...xml.matchAll(/<oai_dc:dc\b[^>]*>([\s\S]*?)<\/oai_dc:dc>/g)].map(([, b]) => {
    const get = (t) => [...b.matchAll(new RegExp("<dc:" + t + "\\b[^>]*>([\\s\\S]*?)</dc:" + t + ">", "g"))].map((m) => tidy(decode(m[1])));
    const id = get("identifier").find((i) => /^http/.test(i)) || "", imprint = /^(.*?)\s*\(([^)]+)\)$/.exec(get("publisher")[0] || "");
    return { recordId: id, title: (get("title")[0] || "").split(" / ")[0], authors: get("creator").concat(get("contributor")).map((n) => n.replace(/\.\s*[^.]*$/, "").replace(/\s*\([\d.?\-–\s]*\)\s*$/, "")).filter(Boolean), year: yearOf(get("date")[0]) || "", type: "book", language: get("language")[0] || "", publisher: imprint ? imprint[1] : get("publisher")[0] || "", place: imprint ? imprint[2] : "", keywords: get("subject"), sourceUrl: id };
  }).filter((i) => i.title) };
}
/* SUDOC liefert UNIMARC: 200 Titel, 210/214 Erscheinungsvermerk, 7xx Beteiligte. */
export function parseSudoc(xml) {
  return { total: totalOf(xml), items: marcRecords(xml.replace(/<record>/g, '<record type="marc21">')).map((r) => {
    const title = tidy([...r.get("200", "a").slice(0, 1), ...r.get("200", "e").slice(0, 1)].join(". ")), imprint = r.each("214").length ? "214" : "210", id = r.control("001"); if (!title) return null;
    const names = ["700", "701", "702"].flatMap((t) => r.each(t)).map((f) => [f.a, f.b].map((v) => clean([].concat(v || "")[0])).filter(Boolean).join(", ")).filter(Boolean);
    return { recordId: id, title, authors: [...new Set(names)], year: yearOf(r.get(imprint, "d").join(" ")) || "", type: r.get("328", "a").length || r.get("328", "b").length ? "dissertation" : "book", isbn: r.get("010", "a").map((v) => v.replace(/[\s-]/g, "")).filter((v) => /^(97[89])?\d{9}[\dXx]$/.test(v)), issn: r.get("011", "a"), language: r.get("101", "a")[0] || "", place: imprintText(r.get(imprint, "a")), publisher: imprintText(r.get(imprint, "c")), keywords: r.get("606", "a").slice(0, 10), sourceUrl: "https://www.sudoc.fr/" + id };
  }).filter(Boolean) };
}
/** Königliche Bibliothek der Niederlande: Dublin Core mit niederländischen Datumsangaben. */
export function parseKb(xml) {
  return { total: totalOf(xml), items: [...xml.matchAll(/<srw:recordData>([\s\S]*?)<\/srw:recordData>/g)].map(([, b]) => {
    const get = (t) => [...b.matchAll(new RegExp("<(?:dc|dcx|dcterms):" + t + "\\b[^>]*>([\\s\\S]*?)</(?:dc|dcx|dcterms):" + t + ">", "g"))].map((m) => tidy(decode(m[1]))), titles = get("title").filter((t) => !/^(Voorloper|Naloper):/.test(t)), [place, publisher] = (get("publisher")[0] || "").split(/\s:\s/);
    return { recordId: get("recordIdentifier")[0] || get("identifier")[0], title: titles[0] || "", authors: [...get("creator"), ...get("contributor")].map(flip), year: (/(\d{4})\s*$/.exec(get("date")[0] || "") || [])[1] || "", type: /tijdschrift/.test(get("type").join(" ")) ? "journal" : "book", language: get("language").find((l) => /^[a-z]{3}$/.test(l)) || "", place: publisher ? place : "", publisher: publisher || place || "", sourceUrl: get("recordIdentifier").find((i) => /^http/.test(i)) || "" };
  }).filter((i) => i.title) };
}
/** MyCoRe-Repositorium: Digitale Bibliothek Thüringen. */
export const parseDbt = (d) => ({ total: d.response?.numFound, items: list(d.response?.docs).map((m) => { const g = list(m["mods.genre"])[0] || ""; return { recordId: m.id, title: [clean(m["mods.title.main"] || list(m["mods.title"])[0]), clean(m["mods.title.subtitle"])].filter(Boolean).join(". "), authors: list(m["mods.author"]).length ? list(m["mods.author"]) : list(m["mods.name"]).slice(0, 4), year: yearOf(String(list(m["mods.dateIssued"])[0] || "")) || "", type: /article/.test(g) ? "article" : /chapter/.test(g) ? "book-chapter" : /thesis|dissertation|habil/.test(g) ? "dissertation" : /blog|web/.test(g) ? "webpage" : "book", abstract: text(m["mods.abstract.result"]), publisher: clean(list(m["mods.publisher"])[0]), oa: m.worldReadableComplete ? "open" : "", sourceUrl: "https://www.db-thueringen.de/receive/" + m.id }; }) });
/** DSpace 7, hier der edoc-Server der Humboldt-Universität. */
export const parseDspace = (d, _q, home = "https://edoc.hu-berlin.de") => { const r = d._embedded?.searchResult || {}; return { total: r.page?.totalElements, items: list(r._embedded?.objects).map((o) => { const x = o._embedded?.indexableObject || {}, g = (k) => list(x.metadata?.[k]).map((v) => v.value).filter(Boolean), t = (g("dc.type")[0] || "").toLowerCase(); return { recordId: x.uuid, title: x.name || g("dc.title")[0], authors: g("dc.contributor.author"), year: yearOf(g("dc.date.issued")[0] || "") || "", type: /article/.test(t) ? "article" : /part/.test(t) ? "book-chapter" : /thesis/.test(t) ? "dissertation" : "book", abstract: text(g("dc.description.abstract")[0]), keywords: g("dc.subject").slice(0, 8), language: g("dc.language.iso")[0] || "", publisher: g("dc.publisher")[0] || "", oa: "open", doi: doiOf(g("dc.identifier.doi")[0] || ""), sourceUrl: home + "/handle/" + x.handle }; }) }; };
export const parseEconbiz = (d) => ({ total: d.hits?.total, items: list(d.hits?.hits).map((b) => { const [place, publisher] = String(list(b.publisher)[0] || "").split(/\s:\s/); return { recordId: b.id, title: tidy(b.title), authors: [...list(b.creator), ...list(b.contributor)], year: yearOf(String(list(b.date)[0] || "")) || "", type: b.type === "article" ? "article" : "book", container: clean(list(b.isPartOf)[0]?.title || list(b.isPartOf)[0]), place: publisher ? place : "", publisher: publisher || "", keywords: list(b.subject).slice(0, 8), sourceUrl: "https://www.econbiz.de/Record/" + b.id }; }) });
export const parseSemantic = (d) => ({ total: d.total, items: list(d.data).map((p) => ({ recordId: p.paperId, title: p.title, authors: list(p.authors).map((a) => a.name), year: p.year || "", type: /Book/.test(list(p.publicationTypes).join()) ? "book" : "article", container: p.venue || "", doi: doiOf(p.externalIds?.DOI), abstract: text(p.abstract), sourceUrl: p.url })) });
export const parseWellcome = (d) => ({ total: d.totalResults, items: list(d.results).map((w) => { const [title, by] = String(w.title || "").split(/\s\/\s/); return { recordId: w.id, title: tidy(title).replace(/\.$/, ""), authors: list(w.contributors).map((c) => c.agent?.label).filter(Boolean).concat(by && !list(w.contributors).length ? [clean(by).replace(/\.$/, "")] : []), year: yearOf(list(w.production).flatMap((p) => list(p.dates)).map((x) => x.label).join(" ")) || "", type: "book", place: clean(list(w.production)[0]?.places?.[0]?.label), publisher: clean(list(w.production)[0]?.agents?.[0]?.label), oa: list(w.availabilities).some((a) => a.id === "online") ? "open" : "", sourceUrl: "https://wellcomecollection.org/works/" + w.id }; }) });
/* --- International -------------------------------------------------------- */
const split = (v) => { const m = /^(.*?)\s:\s(.*?)(?:,\s*([^,]*))?$/.exec(clean(v)); return m ? { place: imprintText([m[1]]), publisher: imprintText([m[2]]) } : { place: "", publisher: clean(v) }; };
export const parseSbn = (d) => ({ total: d.numFound, items: list(d.briefRecords).map((b) => { const [title, resp] = String(b.titolo || "").split(/\s\/\s/); return { recordId: b.codiceIdentificativo, title: tidy(title), authors: b.autorePrincipale ? [b.autorePrincipale.replace(/\s*<[^>]*>/, "")] : resp ? [clean(resp).replace(/^(herausgegeben von|a cura di|di)\s+/i, "")] : [], year: yearOf(b.pubblicazione) || "", type: /spoglio/i.test(b.livello) ? "article" : "book", isbn: list(b.isbn), ...split(b.pubblicazione), sourceUrl: "https://opac.sbn.it/risultati-ricerca-avanzata?codiceIdentificativo=" + E(String(b.codiceIdentificativo || "").replace(/\\+/g, "")) }; }) });
export const parseCinii = (d) => ({ total: Number(d["opensearch:totalResults"]) || 0, items: list(d.items).map((b) => { const id = (t) => list(b["dc:identifier"]).find((i) => i["@type"] === "cir:" + t)?.["@value"] || ""; return { recordId: b["@id"], title: text(b.title), authors: list(b["dc:creator"]), year: yearOf(b["prism:publicationDate"]) || "", type: /article/i.test(b["dc:type"]) ? "article" : /thesis/i.test(b["dc:type"]) ? "dissertation" : "book", container: clean(b["prism:publicationName"]), volume: clean(b["prism:volume"]), issue: clean(b["prism:number"]), pages: [b["prism:startingPage"], b["prism:endingPage"]].filter(Boolean).join("–"), publisher: clean(list(b["dc:publisher"])[0]), doi: doiOf(id("DOI")), isbn: list(id("ISBN")), sourceUrl: b["@id"] }; }) });
export function parseJstage(xml) {
  const raw = (b, t) => (new RegExp("<" + t + "\\b[^>]*>([\\s\\S]*?)</" + t + ">").exec(b) || [])[1] || "", plain = (v) => tidy(decode(v.replace(/<!\[CDATA\[|\]\]>/g, ""))), en = (b, t) => { const x = raw(b, t); return plain(raw(x, "en") || raw(x, "ja")); };
  return { total: Number(plain(raw(xml, "opensearch:totalResults"))) || 0, items: [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, b]) => { const a = raw(b, "author"); return { recordId: plain(raw(b, "id")), title: en(b, "article_title") || plain(raw(b, "title")), authors: [...(raw(a, "en") || raw(a, "ja")).matchAll(/<name>([\s\S]*?)<\/name>/g)].map((m) => plain(m[1])), year: yearOf(raw(b, "pubyear")) || "", type: "article", container: en(b, "material_title"), volume: plain(raw(b, "prism:volume")), issue: plain(raw(b, "prism:number")), pages: [raw(b, "prism:startingPage"), raw(b, "prism:endingPage")].map(plain).filter(Boolean).join("–"), doi: doiOf(plain(raw(b, "prism:doi"))), sourceUrl: en(b, "article_link") }; }).filter((i) => i.title) };
}
export const parseEuropePmc = (d) => ({ total: d.hitCount, items: list(d.resultList?.result).map((r) => ({ recordId: r.source + r.id, title: text(r.title).replace(/\.$/, ""), authors: String(r.authorString || "").replace(/\.$/, "").split(/,\s*/).map((n) => n.replace(/^(.+?)\s+([A-Z-]{1,4})$/, "$1, $2")).filter(Boolean), year: r.pubYear || "", type: "article", container: r.journalTitle || "", volume: r.journalVolume || "", issue: r.issue || "", pages: r.pageInfo || "", doi: doiOf(r.doi), oa: r.isOpenAccess === "Y" ? "open" : "", sourceUrl: "https://europepmc.org/article/" + r.source + "/" + r.id })) });
export const parseThesesFr = (d) => ({ total: d.totalHits, items: list(d.theses).map((t) => ({ recordId: t.id, title: text(t.titrePrincipal), authors: list(t.auteurs).map((a) => [a.nom, a.prenom].filter(Boolean).join(", ")), year: yearOf(t.dateSoutenance) || "", type: "dissertation", publisher: t.etabSoutenanceN || "", keywords: [t.discipline].filter(Boolean), sourceUrl: "https://theses.fr/" + t.id })) });
export function parseNdl(xml) {
  const get = (b, t) => [...b.matchAll(new RegExp("<" + t + "\\b[^>]*>([\\s\\S]*?)</" + t + ">", "g"))].map((m) => tidy(decode(m[1])));
  return { total: Number((/totalResults>(\d+)/.exec(xml) || [])[1] || 0), items: [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, b]) => ({ recordId: get(b, "link")[0], title: get(b, "dc:title")[0] || get(b, "title")[0], authors: get(b, "dc:creator"), year: yearOf(get(b, "dcterms:issued")[0] || get(b, "dc:date")[0] || "") || "", type: get(b, "category").includes("記事") ? "article" : "book", publisher: get(b, "dc:publisher")[0] || "", sourceUrl: get(b, "link")[0] })) };
}
const nested = (v) => (v && typeof v === "object" ? v["#text"] ?? v.$ ?? "" : v ?? "");
export const parseHarvard = (d) => ({ total: d.pagination?.numFound, items: list(d.items?.mods).map((m) => {
  const t = list(m.titleInfo)[0] || {}, origin = list(m.originInfo), id = list(m.recordInfo).flatMap((r) => list(r.recordIdentifier)).map(nested)[0] || "", place = origin.flatMap((o) => list(o.place)).flatMap((p) => list(p.placeTerm)).filter((p) => p["@type"] === "text" && !p["@authority"]).map(nested)[0] || "";
  return { recordId: id, title: tidy([[nested(t.nonSort), nested(t.title)].filter(Boolean).join(" "), nested(t.subTitle)].filter(Boolean).join(". ")), authors: list(m.name).filter((n) => list(n.role).flatMap((r) => list(r.roleTerm)).map(nested).some((r) => /creator|author|editor/i.test(r))).map((n) => tidy(list(n.namePart).filter((p) => p?.["@type"] !== "date").map(nested).join(" ")).replace(/,$/, "")), year: yearOf(origin.flatMap((o) => list(o.dateIssued)).map(nested).join(" ")) || "", type: "book", language: list(m.language).flatMap((l) => list(l.languageTerm)).filter((l) => l["@type"] === "code").map(nested)[0] || "", isbn: list(m.identifier).filter((i) => i["@type"] === "isbn").map((i) => nested(i).replace(/[^\dXx]/g, "")), place: imprintText([place]), publisher: imprintText(origin.map((o) => nested(list(o.publisher)[0] || list(o.agent)[0]?.namePart)).filter(Boolean)), abstract: tidy(nested(list(m.abstract)[0])), keywords: list(m.subject).flatMap((s) => list(s.topic)).map(nested).slice(0, 10), sourceUrl: id ? "https://id.lib.harvard.edu/alma/" + id + "/catalog" : "" };
}) });
export const parseLibris = (d) => ({ total: d.xsearch?.records, items: list(d.xsearch?.list).map((b) => { const [place, publisher] = (list(b.publisher).filter(Boolean)[0] || "").split(/\s:\s/); return { recordId: b.identifier, title: text(b.title), authors: list(b.creator).map(flip), year: yearOf(String(list(b.date)[0] || "")) || "", type: /article/i.test(b.type) ? "article" : /journal/i.test(b.type) ? "journal" : "book", isbn: list(b.isbn), language: b.language || "", place: publisher ? place : "", publisher: publisher || "", sourceUrl: b.identifier }; }) });
export const parseBn = (d) => ({ total: list(d.bibs).length, items: list(d.bibs).map((b) => ({ recordId: String(b.id), title: tidy(b.title).replace(/\s*\/$/, ""), authors: String(b.author || "").split(/(?<=\))\s+(?=\p{Lu})/u).map((n) => clean(n.replace(/\s*\([\d?\- ]*\)/, ""))).filter(Boolean).slice(0, 6), year: yearOf(b.publicationYear) || "", type: /artyku/i.test(b.formOfWork + b.kind) ? "article" : "book", isbn: String(b.isbnIssn || "").split(" ").filter((v) => /^(97[89])?\d{9}[\dX]$/.test(v)), place: clean(String(b.placeOfPublication || "").split(" : ")[0]), publisher: imprintText([b.publisher || ""]), keywords: [], sourceUrl: (/^\d+$/.test(String(b.marc?.fields?.find((f) => f["009"])?.["009"] || "")) ? "https://katalogi.bn.org.pl/discovery/fulldisplay?docid=alma" + b.marc.fields.find((f) => f["009"])["009"] + "&vid=48OMNIS_NLOP:48OMNIS_NLOP" : "https://data.bn.org.pl/api/bibs.json?id=" + b.id) })) });
export const parseNorway = (d) => ({ total: d.page?.totalElements, items: list(d._embedded?.items).map((i) => { const m = i.metadata || {}, o = m.originInfo || {}; return { recordId: i.id, title: text(m.title), authors: list(m.creators), year: yearOf(String(o.issued || "")) || "", type: /artik/.test(list(m.mediaTypes).join(" ")) ? "article" : /avis|tidsskrift/.test(list(m.mediaTypes).join(" ")) ? "journal" : "book", language: m.languages?.[0]?.code || "", publisher: clean(o.publisher), oa: Boolean(i.accessInfo?.isPublicDomain), sourceUrl: "https://www.nb.no/items/" + i.id }; }) });
export const parseZenon = (d) => ({ total: d.resultCount, items: list(d.records).map((b) => ({ recordId: b.id, title: tidy(b.title).replace(/\.$/, ""), authors: [...list(b.primaryAuthorsNames), ...list(b.secondaryAuthorsNames)].map((n) => clean(n).replace(/[,.]$/, "")), year: yearOf(String(list(b.publicationDates)[0] || "")) || "", type: list(b.formats).some((f) => /article/i.test(f)) ? "article" : "book", isbn: list(b.isbns), issn: list(b.issns), publisher: imprintText(list(b.publishers)), keywords: list(b.subjects).flat().slice(0, 8), sourceUrl: "https://zenon.dainst.org/Record/" + b.id })) });
export const parseSlub = (d) => { const all = list(d); return { total: all.length, items: all.map((b) => { const p = list(b.publisher)[0] || {}, names = [...list(b.author), ...list(b.contributor)].map((c) => c.name).filter(Boolean), offer = list(b.offers)[0]; return { recordId: b["@id"], title: tidy(b.preferredName).replace(/\s+=\s+/, " = "), authors: [...new Set(names)].slice(0, 8), year: yearOf(list(b.datePublished).map((x) => x.dateParsed || x.dateParsedEarliest || x.dateOrigin || "").join(" ")) || "", type: "book", publisher: clean(p.name), place: clean(p.location?.name), language: list(b.language)[0] || "", keywords: list(b.about).map((a) => a.name).filter(Boolean).slice(0, 8), sourceUrl: offer?.availability || b["@id"] }; }) }; };
export const parseOpenAire = (d) => ({ total: Number(nested(d.response?.header?.total)) || 0, items: list(d.response?.results?.result).map((x) => {
  const r = x.metadata?.["oaf:entity"]?.["oaf:result"]; if (!r) return null; const title = list(r.title).find((t) => t["@classid"] === "main title") || list(r.title)[0], doi = list(r.pid).find((p) => p["@classid"] === "doi"), id = nested(x.header?.["dri:objIdentifier"]);
  return { recordId: id, title: text(nested(title)), authors: list(r.creator).map(nested), year: yearOf(nested(r.dateofacceptance)) || "", type: "article", doi: doiOf(nested(doi)), abstract: text(nested(list(r.description)[0])), oa: /open/i.test(r.bestaccessright?.["@classid"] || ""), container: nested(r.journal), publisher: nested(r.publisher), fulltextUrl: nested(list(r.fulltext)[0]), language: r.language?.["@classid"] || "", sourceUrl: "https://explore.openaire.eu/search/publication?articleId=" + id };
}).filter(Boolean) });
const xmlSource = (id, name, about, group, url, read, extra = {}) => ({ id, name, about, group, ...extra, search: async (request, { limit, offset, signal }) => read(await vaultFetch(url(request, limit, offset), { signal })) });

export const groups = ["Thüringen, Sachsen-Anhalt, Sachsen", "Deutschland, Österreich, Schweiz", "Europa", "Weltweit", "Aufsätze und Forschung", "Alte Drucke und Digitalisate", "Fachdatenbanken"];
const homes = { [groups[0]]: "thulb haab ulbhalle erfurt weimar slub magdeburg", [groups[2]]: "bnf sudoc kbnl bnpl nbno libris sbn oxford nls bibsys csuc", [groups[3]]: "openlibrary harvard princeton penn orbis ndl cinii" };
const homeOf = new Map(Object.entries(homes).flatMap(([g, ids]) => ids.split(" ").map((id) => [id, g])));
/** Bibliotheken nach Gegend einordnen, alles Übrige behält seine Gruppe. */
export const groupOf = (c) => (c.group === "Bibliotheken" ? homeOf.get(c.id) || groups[1] : c.group);
const best = new Set("dnb k10plus thulb crossref openalex ulbhalle haab slub erfurt lobid obv swisscovery bnf harvard oxford sbn olc doaj dbt archiveorg wikisource dta openaire zdb".split(" "));
/** Suchräume der Literatursuche. Langsame und wackelige Quellen (off) gehören nur zu „Alles“. */
export const spaces = [
  { id: "empfohlen", name: "Empfohlen", hint: "Breite Mischung, die schnell antwortet", has: (c) => best.has(c.id) },
  { id: "region", name: "Region", hint: "Thüringen, Sachsen-Anhalt und Sachsen", has: (c) => c.group === groups[0] || c.id === "dbt" },
  { id: "dach", name: "Deutschsprachig", hint: "Deutschland, Österreich, Schweiz", has: (c) => !c.off && (groups.indexOf(c.group) < 2 || ["olc", "dbt", "edochu", "dta", "wikisource"].includes(c.id)) },
  { id: "welt", name: "International", hint: "Bibliotheken in Europa, Amerika und Asien, dazu weltweite Aufsatzsuchen", has: (c) => !c.off && ([groups[2], groups[3]].includes(c.group) || ["openalex", "crossref", "openaire", "thesesfr", "hal", "cinii", "doaj"].includes(c.id)) },
  { id: "aufsaetze", name: "Aufsätze", hint: "Zeitschriften, Hochschulschriften, Forschungsdaten", has: (c) => !c.off && c.group === groups[4] },
  { id: "alt", name: "Alte Drucke", hint: "Drucke vor 1900 und Digitalisate", has: (c) => !c.off && c.group === groups[5] },
  { id: "alles", name: "Alles", hint: "Jede Quelle, auch langsame", has: () => true }
];
export const catalogs = [
  pica("haab", "opac-de-32", "Herzogin Anna Amalia Bibliothek", "Weimar, Schwerpunkt 1750 bis 1850", "Bibliotheken"),
  pica("ulbhalle", "opac-de-3", "ULB Sachsen-Anhalt", "Halle, Landesbibliothek mit Regionalliteratur", "Bibliotheken"),
  pica("erfurt", "opac-de-547", "UB Erfurt und Forschungsbibliothek Gotha", "Thüringen, Frühe Neuzeit", "Bibliotheken"),
  pica("swb", "swb", "K10plus Südwest (SWB)", "Baden-Württemberg, Saarland, Sachsen", "Bibliotheken", { root: "https://sru.bsz-bw.de/" }),
  pica("weimar", "opac-de-wim2", "Bauhaus-Universität Weimar", "Architektur, Städtebau, Design", "Bibliotheken"),
  pica("magdeburg", "opac-de-ma9", "UB Magdeburg", "Technik, Medizin, Geschichte", "Bibliotheken", { off: true }),
  pica("hamburg", "opac-de-18", "SUB Hamburg", "Staats- und Universitätsbibliothek", "Bibliotheken", { off: true }),
  pica("kiel", "opac-de-8", "UB Kiel", "Schwerpunkt Skandinavien", "Bibliotheken", { off: true }),
  pica("greifswald", "opac-de-9", "UB Greifswald", "Pommern und Ostseeraum", "Bibliotheken", { off: true }),
  pica("rostock", "opac-de-28", "UB Rostock", "Mecklenburg", "Bibliotheken", { off: true }),
  pica("schwerin", "opac-de-33", "Landesbibliothek Schwerin", "Regionalliteratur Mecklenburg-Vorpommern", "Bibliotheken", { off: true }),
  pica("gwlb", "opac-de-35", "Leibniz Bibliothek Hannover", "Regionalliteratur Niedersachsen", "Bibliotheken", { off: true }),
  pica("hab", "opac-de-23", "Herzog August Bibliothek", "Wolfenbüttel, Mittelalter und Frühe Neuzeit", "Bibliotheken"),
  pica("sub", "opac-de-7", "SUB Göttingen", "Geschichte, Anglistik, Geowissenschaften", "Bibliotheken"),
  json("slub", "SLUB Dresden", "Sächsische Landesbibliothek, Kunst und Architektur", "Bibliotheken", (q, n, o) => "https://data.slub-dresden.de/search?q=" + E(q) + "&size=" + n + "&from=" + o + "&format=json", parseSlub),
  json("lobid", "hbz-Verbund (lobid)", "Bibliotheken in Nordrhein-Westfalen und Rheinland-Pfalz", "Bibliotheken", (q, n, o) => "https://lobid.org/resources/search?q=" + E(q) + "&size=" + n + "&from=" + o + "&format=json", parseLobid),
  alma("onb", "https://obv-at-oenb.alma.exlibrisgroup.com/view/sru/43ACC_ONB", "Österreichische Nationalbibliothek", "Wien", (r) => "https://search.onb.ac.at/primo-explore/search?query=any,contains," + E(r.control("009") || r.control("001")) + "&vid=ONB&tab=default_tab"),
  alma("swisscovery", "https://swisscovery.slsp.ch/view/sru/41SLSP_NETWORK", "swisscovery", "Wissenschaftliche Bibliotheken der Schweiz", (r, id) => "https://swisscovery.slsp.ch/discovery/search?query=any,contains," + E(id) + "&vid=41SLSP_NETWORK:VU1_UNION"),
  alma("obv", "https://obv-at-obvsg.alma.exlibrisgroup.com/view/sru/43ACC_NETWORK", "Österreichischer Verbund", "Gesamtkatalog der wissenschaftlichen Bibliotheken Österreichs", (r) => "https://search.obvsg.at/primo-explore/search?vid=OBV&query=any,contains," + E(r.control("009") || r.control("001"))),
  alma("oxford", "https://eu03.alma.exlibrisgroup.com/view/sru/44OXF_INST", "Oxford (Bodleian)", "Bodleian Libraries", (r, id) => "https://solo.bodleian.ox.ac.uk/discovery/fulldisplay?docid=alma" + id + "&vid=44OXF_INST:SOLO"),
  alma("nls", "https://nls.alma.exlibrisgroup.com/view/sru/44NLS_INST", "National Library of Scotland", "Edinburgh", (r, id) => "https://search.nls.uk/permalink/f/19q5vbt/44NLS_ALMA" + id),
  alma("bibsys", "https://bibsys.alma.exlibrisgroup.com/view/sru/47BIBSYS_NETWORK", "Norwegischer Verbund (BIBSYS)", "Hochschulbibliotheken Norwegens", (r, id) => "https://bibsys-almaprimo.hosted.exlibrisgroup.com/primo-explore/search?vid=BIBSYS&query=any,contains," + E(id)),
  alma("csuc", "https://eu03.alma.exlibrisgroup.com/view/sru/34CSUC_NETWORK", "Katalonischer Verbund (CCUC)", "Universitäten und Nationalbibliothek Kataloniens", (r, id) => "https://explora.bnc.cat/discovery/search?query=any,contains," + E(id) + "&vid=34CSUC_BC:VU1"),
  alma("princeton", "https://princeton.alma.exlibrisgroup.com/view/sru/01PRI_INST", "Princeton", "Princeton University Library", (r, id) => "https://catalog.princeton.edu/catalog/" + id),
  alma("penn", "https://na03.alma.exlibrisgroup.com/view/sru/01UPENN_INST", "University of Pennsylvania", "Penn Libraries, Philadelphia", (r, id) => "https://find.library.upenn.edu/catalog/" + id),
  alma("orbis", "https://na03.alma.exlibrisgroup.com/view/sru/01ALLIANCE_NETWORK", "Orbis Cascade Alliance", "38 Hochschulen im Nordwesten der USA, antwortet langsam", (r) => "https://search.worldcat.org/search?q=" + E(r.get("245", "a")[0] || ""), { off: true }),
  json("sbn", "SBN Italien", "Gesamtkatalog der italienischen Bibliotheken", "Bibliotheken", (q, n, o) => "https://opac.sbn.it/opacmobilegw/search.json?any=" + E(q) + "&type=0&start=" + o + "&rows=" + n, parseSbn),
  json("cinii", "CiNii Japan", "Japanische Hochschulbibliotheken und Aufsätze", "Bibliotheken", (q, n, o) => "https://cir.nii.ac.jp/opensearch/all?q=" + E(q) + "&format=json&count=" + n + "&start=" + (o + 1), parseCinii),
  xmlSource("ndl", "National Diet Library", "Japanische Nationalbibliothek", "Bibliotheken", (r, n, o) => "https://ndlsearch.ndl.go.jp/api/opensearch?any=" + E(plainQuery(r)) + "&cnt=" + n + "&idx=" + (o + 1), parseNdl, { off: true }),
  xmlSource("bnf", "Bibliothèque nationale de France", "Gesamtkatalog", "Bibliotheken", (r, n, o) => sru("https://catalogue.bnf.fr/api/SRU", 'bib.anywhere all "' + plainQuery(r).replace(/"/g, "") + '"', "dublincore", n, o), parseBnf),
  json("openlibrary", "Open Library", "Weltweiter Buchkatalog, teils mit Scans", "Bibliotheken", (q, n, o) => "https://openlibrary.org/search.json?q=" + E(q) + "&limit=" + n + "&offset=" + o, parseOpenLibrary),
  xmlSource("sudoc", "SUDOC", "Hochschulbibliotheken Frankreichs", "Bibliotheken", (r, n, o) => sru("https://www.sudoc.abes.fr/cbs/sru/", cql("mti", r), "unimarc", n, o, "1.1"), parseSudoc),
  xmlSource("kbnl", "Koninklijke Bibliotheek", "Nationalbibliothek der Niederlande", "Bibliotheken", (r, n, o) => "https://jsru.kb.nl/sru/sru?" + new URLSearchParams({ operation: "searchRetrieve", "x-collection": "GGC", query: plainQuery(r).split(" ").join(" AND "), maximumRecords: String(n), startRecord: String(o + 1) }), parseKb),
  json("bnpl", "Biblioteka Narodowa", "Polen, auch Schlesien, Pommern, Ostpreußen", "Bibliotheken", (q, n) => "https://data.bn.org.pl/api/bibs.json?title=" + E(q) + "&limit=" + n, parseBn),
  json("nbno", "Nasjonalbiblioteket", "Norwegen, viele Digitalisate", "Bibliotheken", (q, n, o) => "https://api.nb.no/catalog/v1/items?q=" + E(q) + "&size=" + n + "&page=" + Math.floor(o / n), parseNorway),
  json("libris", "LIBRIS", "Schwedischer Gesamtkatalog, antwortet langsam", "Bibliotheken", (q, n, o) => "https://libris.kb.se/xsearch?query=" + E(q) + "&format=json&n=" + n + "&start=" + (o + 1), parseLibris, { off: true }),
  json("harvard", "Harvard Library", "Größte Universitätsbibliothek der Welt", "Bibliotheken", (q, n, o) => "https://api.lib.harvard.edu/v2/items.json?q=" + E(q) + "&limit=" + n + "&start=" + o, parseHarvard),
  pica("olc", "olc", "Online Contents", "Aufsätze aus Zeitschriften des K10plus-Verbunds", "Aufsätze und Forschung"),
  json("doaj", "DOAJ", "Frei zugängliche Zeitschriften", "Aufsätze und Forschung", (q, n, o) => "https://doaj.org/api/search/articles/" + E(q) + "?pageSize=" + n + "&page=" + (Math.floor(o / n) + 1), parseDoaj),
  json("datacite", "DataCite", "Hochschulschriften, Forschungsdaten, Preprints", "Aufsätze und Forschung", (q, n, o) => "https://api.datacite.org/dois?query=" + E(q) + "&page[size]=" + n + "&page[number]=" + (Math.floor(o / n) + 1), parseDatacite),
  json("zenodo", "Zenodo", "Veröffentlichungen und Forschungsdaten", "Aufsätze und Forschung", (q, n, o) => "https://zenodo.org/api/records?q=" + E(q) + "&size=" + n + "&page=" + (Math.floor(o / n) + 1), parseZenodo),
  json("hal", "HAL", "Französische Forschung", "Aufsätze und Forschung", (q, n, o) => "https://api.archives-ouvertes.fr/search/?q=" + E(q) + "&wt=json&rows=" + n + "&start=" + o + "&fl=title_s,authFullName_s,producedDateY_i,uri_s,docType_s,journalTitle_s,bookTitle_s,abstract_s,doiId_s,language_s", parseHal),
  json("dbt", "Digitale Bibliothek Thüringen", "Hochschulschriften und Aufsätze aus Jena, Weimar, Erfurt, Ilmenau", "Aufsätze und Forschung", (q, n, o) => "https://www.db-thueringen.de/servlets/solr/select?" + new URLSearchParams({ q: q.split(" ").map((w) => "+" + (/^[\p{L}\d]+$/u.test(w) ? w : '"' + w + '"')).join(" "), fq: "objectType:mods", wt: "json", rows: String(n), start: String(o) }), parseDbt),
  json("edochu", "edoc HU Berlin", "Hochschulschriften und kunsttexte.de", "Aufsätze und Forschung", (q, n, o) => "https://edoc.hu-berlin.de/server/api/discover/search/objects?dsoType=item&query=" + E(q) + "&size=" + n + "&page=" + Math.floor(o / n), parseDspace),
  json("thesesfr", "theses.fr", "Dissertationen aus Frankreich", "Aufsätze und Forschung", (q, n, o) => "https://theses.fr/api/v1/theses/recherche/?q=" + E(q) + "&debut=" + o + "&nombre=" + n, parseThesesFr),
  json("helda", "Helda Helsinki", "Forschung der Universität Helsinki", "Aufsätze und Forschung", (q, n, o) => "https://helda.helsinki.fi/server/api/discover/search/objects?dsoType=item&query=" + E(q) + "&size=" + n + "&page=" + Math.floor(o / n), (d) => parseDspace(d, "", "https://helda.helsinki.fi"), { off: true }),
  json("kops", "KOPS Konstanz", "Forschung der Universität Konstanz", "Aufsätze und Forschung", (q, n, o) => "https://kops.uni-konstanz.de/server/api/discover/search/objects?dsoType=item&query=" + E(q) + "&size=" + n + "&page=" + Math.floor(o / n), (d) => parseDspace(d, "", "https://kops.uni-konstanz.de"), { off: true }),
  xmlSource("jstage", "J-STAGE", "Japanische Fachzeitschriften, meist mit englischen Titeln", "Fachdatenbanken", (r, n, o) => "https://api.jstage.jst.go.jp/searchapi/do?service=3&text=" + E(plainQuery(r)) + "&count=" + n + "&start=" + (o + 1), parseJstage, { off: true }),
  json("europepmc", "Europe PMC", "Medizin und Lebenswissenschaften", "Fachdatenbanken", (q, n, o) => "https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=" + E(q) + "&format=json&pageSize=" + n + "&page=" + (Math.floor(o / n) + 1), parseEuropePmc, { off: true }),
  json("econbiz", "EconBiz", "Wirtschaft und Wirtschaftsgeschichte", "Fachdatenbanken", (q, n, o) => "https://api.econbiz.de/v1/search?q=" + E(q) + "&size=" + n + "&from=" + o, parseEconbiz, { off: true }),
  json("semantic", "Semantic Scholar", "Weltweite Aufsatzsuche, lässt ohne Schlüssel nur wenige Anfragen zu", "Aufsätze und Forschung", (q, n, o) => "https://api.semanticscholar.org/graph/v1/paper/search?query=" + E(q) + "&limit=" + n + "&offset=" + o + "&fields=title,authors,year,venue,externalIds,url,abstract,publicationTypes", parseSemantic, { off: true }),
  json("openaire", "OpenAIRE", "Europäische Forschung aus Repositorien", "Aufsätze und Forschung", (q, n, o) => "https://api.openaire.eu/search/publications?title=" + E(q) + "&format=json&size=" + n + "&page=" + (Math.floor(o / n) + 1), parseOpenAire),
  json("wellcome", "Wellcome Collection", "Medizin, Körper und Gesellschaft, oft digitalisiert", "Alte Drucke und Digitalisate", (q, n, o) => "https://api.wellcomecollection.org/catalogue/v2/works?include=contributors,production&query=" + E(q) + "&pageSize=" + n + "&page=" + (Math.floor(o / n) + 1), parseWellcome),
  pica("hpb", "hpb", "CERL: Heritage of the Printed Book", "Europäische Drucke vor 1850", "Alte Drucke und Digitalisate", { old: true }),
  pica("ikar", "ikar", "IKAR", "Landkarten vor 1850 in deutschen Bibliotheken", "Alte Drucke und Digitalisate", { old: true }),
  pica("vd17", "vd17", "VD 17", "Drucke des 17. Jahrhunderts", "Alte Drucke und Digitalisate", { old: true }),
  pica("vd18", "vd18", "VD 18", "Drucke des 18. Jahrhunderts", "Alte Drucke und Digitalisate", { old: true }),
  json("archiveorg", "Internet Archive", "Gescannte Bücher und Zeitschriften", "Alte Drucke und Digitalisate", (q, n, o) => "https://archive.org/advancedsearch.php?q=" + E("(" + q + ") AND mediatype:texts") + ["identifier", "title", "creator", "year", "date", "publisher", "language"].map((f) => "&fl[]=" + f).join("") + "&rows=" + n + "&page=" + (Math.floor(o / n) + 1) + "&output=json", parseArchiveOrg),
  json("wikisource", "Wikisource", "Lexika, Zeitschriften und Quellen im Volltext", "Alte Drucke und Digitalisate", (q, n, o) => "https://de.wikisource.org/w/api.php?action=query&list=search&srsearch=" + E(q) + "&srlimit=" + n + "&sroffset=" + o + "&format=json", parseWikisource),
  json("zenon", "Zenon (DAI)", "Archäologie und Alte Geschichte", "Fachdatenbanken", (q, n, o) => "https://zenon.dainst.org/api/v1/search?lookfor=" + E(q) + "&limit=" + n + "&page=" + (Math.floor(o / n) + 1), parseZenon, { off: true }),
  json("eric", "ERIC", "Bildungsforschung und Unterricht, englisch", "Fachdatenbanken", (q, n, o) => "https://api.ies.ed.gov/eric/?search=" + E(q) + "&format=json&rows=" + n + "&start=" + o, parseEric, { off: true }),
  xmlSource("arxiv", "arXiv", "Informatik, Mathematik, Digital Humanities, englisch", "Fachdatenbanken", (r, n, o) => "https://export.arxiv.org/api/query?search_query=" + E(plainQuery(r).split(" ").map((w) => "all:" + w).join(" AND ")) + "&start=" + o + "&max_results=" + n, parseArxiv, { off: true })
];

/** Ohne offene Schnittstelle: die Suche öffnet sich dort im Browser. */
export const elsewhere = [
  ["Google Scholar", (q) => "https://scholar.google.com/scholar?q=" + E(q)], ["Google Bücher", (q) => "https://www.google.com/search?tbm=bks&q=" + E(q)], ["JSTOR", (q) => "https://www.jstor.org/action/doBasicSearch?Query=" + E(q)],
  ["BASE", (q) => "https://www.base-search.net/Search/Results?lookfor=" + E(q)], ["HathiTrust", (q) => "https://babel.hathitrust.org/cgi/ls?q1=" + E(q)], ["Gallica", (q) => "https://gallica.bnf.fr/services/engine/search/sru?operation=searchRetrieve&query=" + E('gallica all "' + q + '"')],
  ["Persée", (q) => "https://www.persee.fr/search?ta=article&q=" + E(q)], ["WorldCat", (q) => "https://search.worldcat.org/search?q=" + E(q)], ["Deutsches Zeitungsportal", (q) => "https://www.deutsche-digitale-bibliothek.de/search/newspaper?query=" + E(q)],
  ["ANNO (Zeitungen Österreichs)", (q) => "https://anno.onb.ac.at/anno-suche#searchMode=simple&query=" + E(q)], ["Library of Congress", (q) => "https://www.loc.gov/search/?q=" + E(q)], ["Handschriftenportal", (q) => "https://handschriftenportal.de/search?q=" + E(q)], ["Deutsche Inschriften Online", (q) => "https://www.inschriften.net/suche.html?tx_hisodat_search%5Bsearchterm%5D=" + E(q)], ["Regesta Imperii OPAC", () => "http://opac.regesta-imperii.de/"], ["Karlsruher Virtueller Katalog", () => "https://kvk.bibliothek.kit.edu/"]
];

/* Der Browser hält höchstens sechs Verbindungen zum lokalen Server: drei hier, zwei für die Kataloge
   des Servers, eine bleibt für die Oberfläche frei. Deshalb kommen die zuletzt
   schnellen Kataloge zuerst dran, und die Wartezeit zählt erst ab der eigentlichen Anfrage. */
const PARALLEL = 3, pace = { read() { try { return JSON.parse(localStorage.getItem("vault.katalogtempo")) || {}; } catch { return {}; } }, save(id, ms) { try { const t = pace.read(); t[id] = Math.round(t[id] ? (t[id] + ms) / 2 : ms); localStorage.setItem("vault.katalogtempo", JSON.stringify(t)); } catch { /* ohne Speicher bleibt die Reihenfolge */ } } };

/** Alle gewählten Kataloge, mehrere zugleich. `onDone` meldet jede Antwort, sobald sie da ist. */
export async function searchCatalogs(chosen, request, { limit = 25, offset = 0, signal, timeout = 20000, onDone } = {}) {
  const speed = pace.read(), queue = [...chosen].sort((a, b) => (speed[a.id] || 2500) - (speed[b.id] || 2500));
  const ask = async (c) => {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), timeout), cancel = () => stop.abort(), from = Date.now();
    signal?.addEventListener("abort", cancel);
    try {
      const r = await c.search(request, { limit, offset, signal: stop.signal }); pace.save(c.id, Date.now() - from);
      onDone?.(c, { total: r.total, items: r.items.map((i) => ({ provider: c.id, ...i, title: clean(i.title), authors: list(i.authors).map(clean), year: String(i.year || "") })) });
    } catch (error) {
      if (signal?.aborted) return;
      pace.save(c.id, timeout); onDone?.(c, { error: error.name === "AbortError" ? "Keine Antwort nach " + timeout / 1000 + " Sekunden." : error.message });
    } finally { clearTimeout(timer); signal?.removeEventListener("abort", cancel); }
  };
  await Promise.all(Array.from({ length: PARALLEL }, async () => { while (queue.length && !signal?.aborted) await ask(queue.shift()); }));
}
