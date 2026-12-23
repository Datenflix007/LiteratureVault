// Personen: Normdaten, Verwandtschaft, Lehrer, Mitgliedschaften und Briefwechsel
// aus GND (Entity Facts, lobid), Wikidata, Kalliope und correspSearch.
import { vaultFetch, vaultJson } from "./net.js";
import { clean, fold, splitName } from "./names.js";
import { decode, marcRecords, tidy } from "./works.js";

const list = (v) => (v === undefined || v === null ? [] : [].concat(v));
export const gndOf = (uri) => (/gnd\/([0-9]{5,}-?[0-9X]?)/i.exec(uri || "") || [])[1] || "";
export const personKey = (p) => (p.gnd ? "g" + p.gnd : "n" + fold(plainName(p.name)).replace(/ /g, "-"));
/** „Franck, Hans (1879-1964)“ wird zu „Hans Franck“. */
export function plainName(name) {
  // Körperschaften unter den Briefpartnern: „Leipzig / Insel-Verlag (-)“.
  const body = /^([^/,]+) \/ (.+?)(?:\s*\([^)]*\))?$/.exec(clean(name)); if (body) return clean(body[2]) + " (" + clean(body[1]) + ")";
  const bare = clean(String(name || "").replace(/\s*\(\s*-\s*\)\s*$/, "").replace(/\s*\([^)]*\d{3,4}[^)]*\)\s*$/, "").replace(/,\s*\d{3,4}\s*-\s*\d{0,4}$/, ""));
  if (!bare.includes(",")) return bare;
  const { firstName, lastName } = splitName(bare);
  return clean(firstName + " " + lastName);
}

export const kinds = {
  family: "Familie", letters: "Briefe", work: "Lehre und Zusammenarbeit", org: "Institutionen", title: "Im Projekt"
};

/* --- GND ------------------------------------------------------------------ */
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** „June 10, 1869“ und „1869-06-10“ werden zu einem ISO-Datum. */
export function isoDate(value) {
  const v = clean(list(value)[0]); let m;
  if ((m = /^([A-Z][a-z]+) (\d{1,2}), (\d{3,4})$/.exec(v)) && MONTHS.includes(m[1])) return m[3].padStart(4, "0") + "-" + String(MONTHS.indexOf(m[1]) + 1).padStart(2, "0") + "-" + m[2].padStart(2, "0");
  return v;
}

const relations = (entries, kind, source) => list(entries).map((r) => ({ name: kind === "org" ? clean(r.preferredName || r.label) : plainName(r.preferredName || r.label), gnd: gndOf(r["@id"] || r.id), kind, label: clean(r.relationship).replace(/(\d{4})\s*-\s*(\d{4})/, "$1–$2") || (kind === "family" ? "Familie" : kind === "org" ? "Institution" : "Zusammenarbeit"), source })).filter((r) => r.name);

export function parseEntityFacts(d) {
  const label = (v) => list(v).map((x) => clean(x.preferredName || x.label || x)).filter(Boolean);
  const links = list(d.sameAs).map((s) => ({ name: s.collection?.name || "", url: s["@id"] })).filter((s) => s.name && /^https?:/.test(s.url));
  return {
    gnd: gndOf(d["@id"]), name: clean(d.preferredName).replace(/^(.+) (\S+), (Graf|Gräfin|Freiherr|Freifrau|Freiin|Fürst|Fürstin|Herzog|Herzogin|Prinz|Prinzessin|Baron|Baronin)$/, "$1 $3 $2"), kind: d["@type"] === "person" || !d["@type"] ? "person" : "org",
    placeIds: Object.fromEntries([d.placeOfBirth, d.placeOfDeath, d.placeOfActivity].flatMap(list).map((x) => [clean(x.preferredName), gndOf(x["@id"])]).filter(([n, g]) => n && g)),
    born: { date: isoDate(d.dateOfBirth), place: label(d.placeOfBirth)[0] || "" }, died: { date: isoDate(d.dateOfDeath), place: label(d.placeOfDeath)[0] || "" },
    gender: /female/.test(d.gender?.["@id"]) ? "w" : /male/.test(d.gender?.["@id"]) ? "m" : "", jobs: label(d.professionOrOccupation), places: label(d.placeOfActivity), degree: label(d.academicDegree), variants: label(d.variantName),
    info: list(d.biographicalOrHistoricalInformation).map(clean).filter(Boolean),
    image: d.depiction?.thumbnail?.["@id"] ? { thumb: d.depiction.thumbnail["@id"], page: d.depiction.url, credit: list(d.depiction.creditText).concat(list(d.depiction.creator)).filter(Boolean)[0] || "", license: list(d.depiction.license)[0]?.name || "" } : null,
    links, wiki: links.find((l) => /de\.wikipedia\.org/.test(l.url))?.url || "", qid: (/entity\/(Q\d+)/.exec(links.find((l) => /wikidata/.test(l.url))?.url || "") || [])[1] || "",
    relations: [...relations(d.familialRelationship, "family", "GND"), ...relations(d.professionalRelationship, "work", "GND"), ...relations(d.relatedPerson, "work", "GND"), ...relations(d.affiliation, "org", "GND"), ...relations(d.isMemberOf, "org", "GND")]
  };
}

/* --- Wikidata ------------------------------------------------------------- */
const WD = { P22: ["family", "Vater"], P25: ["family", "Mutter"], P26: ["family", "Ehe"], P40: ["family", "Kind"], P3373: ["family", "Geschwister"], P1038: ["family", "verwandt"], P1066: ["work", "Schüler von"], P802: ["work", "Lehrer von"], P737: ["work", "beeinflusst von"], P1327: ["work", "Zusammenarbeit"], P184: ["work", "promoviert bei"], P185: ["work", "betreute Promotion"], P69: ["org", "Ausbildung"], P108: ["org", "tätig bei"], P463: ["org", "Mitglied"], P102: ["org", "Partei"], P1416: ["org", "zugehörig"] };
export const relationQuery = (gnd) => 'SELECT ?prop ?o ?oLabel ?g ?from ?to ?ob ?od WHERE { ?p wdt:P227 "' + gnd + '". VALUES ?prop { ' + Object.keys(WD).map((k) => "wd:" + k).join(" ") + " } ?prop wikibase:claim ?claim; wikibase:statementProperty ?ps. ?p ?claim ?s. ?s ?ps ?o. OPTIONAL { ?s pq:P580 ?from } OPTIONAL { ?s pq:P582 ?to } OPTIONAL { ?o wdt:P227 ?g } OPTIONAL { ?o wdt:P569 ?ob } OPTIONAL { ?o wdt:P570 ?od } SERVICE wikibase:label { bd:serviceParam wikibase:language \"de,en,mul\". } } LIMIT 300";
export function parseWikidataRelations(d) {
  const seen = new Set();
  return list(d.results?.bindings).flatMap((b) => {
    const [kind, label] = WD[b.prop?.value.split("/").pop()] || [], name = clean(b.oLabel?.value), qid = b.o?.value.split("/").pop() || "";
    if (!kind || !name || /^Q\d+$/.test(name) || seen.has(kind + qid + label)) return [];
    seen.add(kind + qid + label);
    const y = (v) => (/^-?(\d{4})/.exec(v?.value || "") || [])[1] || "", span = [y(b.from), y(b.to)];
    return [{ name, qid, gnd: b.g?.value || "", kind, label: label + (span[0] || span[1] ? " " + (span[0] === span[1] ? span[0] : span.join("–")) : ""), source: "Wikidata", ...(y(b.ob) || y(b.od) ? { lived: [Number(y(b.ob)) || 0, Number(y(b.od)) || 0] } : {}) }];
  });
}

/* --- Briefe --------------------------------------------------------------- */
const one = (body, tag) => tidy(decode((new RegExp("<(?:\\w+:)?" + tag + "\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?" + tag + ">").exec(body) || [])[1] || ""));
/** Kalliope liefert Handschriften als MODS: Verfasser (aut), Adressat (rcp), Datum, Signatur. */
export function parseKalliope(xml) {
  const letters = [...xml.matchAll(/<mods\b[^>]*>([\s\S]*?)<\/mods>/g)].map(([, body]) => {
    const outer = body.replace(/<relatedItem>[\s\S]*?<\/relatedItem>/g, ""), holding = (/<relatedItem>([\s\S]*?)<\/relatedItem>/.exec(body) || [])[1] || "";
    const people = [...outer.matchAll(/<name\b([^>]*)>([\s\S]*?)<\/name>/g)].filter(([, a]) => /personal/.test(a)).map(([, a, n]) => ({ raw: one(n, "namePart"), name: plainName(one(n, "namePart")), gnd: gndOf((/valueURI="([^"]*)"/.exec(a) || [])[1]), role: (/type="code"[^>]*>(\w+)</.exec(n) || [])[1] || "" }));
    const id = one(outer, "recordIdentifier"), date = one(outer, "dateCreated");
    return { id, url: "https://kalliope-verbund.info/" + id, title: one(outer, "title"), date, year: Number((/\d{4}/.exec(date) || [])[0]) || 0, place: one(outer, "placeTerm"), people, institution: one(outer, "recordContentSource"), shelf: one(outer, "shelfLocator"), extent: one(outer, "extent"), abstract: one(outer, "abstract"), holding: one(holding, "title"), holdingUrl: (/<identifier type="uri">([^<]+)</.exec(holding) || [])[1] || "" };
  });
  return { total: Number((/numberOfRecords>\s*(\d+)/.exec(xml) || [])[1] || 0), letters };
}
export const kalliopeUrl = (query, count, start = 1) => "https://kalliope-verbund.info/sru?" + new URLSearchParams({ version: "1.2", operation: "searchRetrieve", query, recordSchema: "mods", maximumRecords: String(count), startRecord: String(start) });

export function parseCorresp(d) {
  const head = d.teiHeader || {}, bibl = new Map(list(head.fileDesc?.sourceDesc?.bibl).map((b) => ["#" + b["xml:id"], clean(b["#text"])]));
  const total = Number((/of (\d+) hits/.exec(head.fileDesc?.notesStmt?.note || "") || [])[1] || 0);
  return { total, letters: list(head.profileDesc?.correspDesc).map((c) => {
    const act = (t) => list(c.correspAction).find((a) => a.type === t) || {}, who = (a) => list(a.persName).map((p) => ({ name: plainName(p["#text"]), gnd: gndOf(p.ref) })), sent = act("sent"), date = list(sent.date)[0] || {};
    const when = date.when || date.from || date.notBefore || "";
    return { id: c.ref || c.source + (c.key || ""), url: /^https?:/.test(c.ref) ? c.ref : "", date: when, year: Number(when.slice(0, 4)) || 0, place: list(sent.placeName)[0]?.["#text"] || "", people: [...who(sent).map((p) => ({ ...p, role: "aut" })), ...who(act("received")).map((p) => ({ ...p, role: "rcp" }))], holding: bibl.get(c.source) || "" };
  }) };
}

/** Lebte jemand schon nicht mehr oder noch nicht, als er Lehrer oder Kollege gewesen sein soll? */
export function impossible(r, p) {
  const born = Number((/\d{4}/.exec(p.born?.date || "") || [])[0]) || 0, died = Number((/\d{4}/.exec(p.died?.date || "") || [])[0]) || 0, [b, d] = r.lived || [0, 0];
  if (r.kind !== "work") return "";
  return born && d && d < born ? "starb " + d + ", vor der Geburt von " + p.name : born && d && /^Schüler von/.test(r.label) && d < born + 8 ? "starb " + d + ", als " + p.name + " " + (d - born) + (d - born === 1 ? " Jahr" : " Jahre") + " alt war" : died && b && b > died ? "geboren " + b + ", nach dem Tod von " + p.name : "";
}

/** Briefe zu Beziehungen zusammenfassen: je Gegenüber Anzahl, Richtung und Zeitraum. */
export function letterRelations(letters, self, source) {
  const map = new Map();
  for (const l of letters) {
    const mine = l.people.find((p) => p.gnd === self); if (!mine) continue;
    const from = mine.role === "aut";
    // Beteiligte ohne klare Rolle (erwähnte Personen) sind keine Briefpartner.
    for (const p of l.people.filter((x) => x !== mine && x.name && !/^(unbekannt|unbekannter?|anonym)\b/i.test(x.name) && x.gnd !== self && x.role === (from ? "rcp" : "aut"))) {
      const key = personKey(p), r = map.get(key) || { name: p.name, gnd: p.gnd, kind: "letters", label: "Briefe", source, count: 0, sent: 0, got: 0, years: [], byYear: {} };
      r.count += 1; r[from ? "sent" : "got"] += 1;
      if (l.year) r.byYear[l.year] = (r.byYear[l.year] || 0) + 1;
      if (l.year) r.years = r.years.length ? [Math.min(r.years[0], l.year), Math.max(r.years[1], l.year)] : [l.year, l.year];
      map.set(key, r);
    }
  }
  return [...map.values()].sort((a, b) => b.count - a.count);
}

/** Schreiborte: wo eine Person ihre datierten Briefe aufgegeben hat, je Jahr und Ort. */
export function letterPlaces(letters, self) {
  const map = new Map();
  for (const l of letters) {
    // Kalliope kennzeichnet erschlossene und unbekannte Orte: „[Weimar]“, „o. O.“, „S.l.“
    const place = clean(String(l.place || "").replace(/[[\]?]/g, "")), mine = l.people.find((p) => p.gnd === self);
    if (!l.year || mine?.role !== "aut" || !/^\p{Lu}[\p{L}]{2,}/u.test(place) || /^(ohne|unbekannt|ort )/i.test(place)) continue;
    const key = l.year + "|" + fold(place), e = map.get(key) || { year: l.year, place, n: 0, to: [] };
    e.n += 1; l.people.filter((p) => p !== mine && p.role === "rcp").forEach((p) => { if (!e.to.includes(p.name)) e.to.push(p.name); }); map.set(key, e);
  }
  return [...map.values()].sort((a, b) => a.year - b.year);
}

const tally = (values) => { const m = new Map(); values.filter(Boolean).forEach((v) => m.set(v, (m.get(v) || 0) + 1)); return [...m].sort((a, b) => b[1] - a[1]); };

/** Gleiche Beziehung aus mehreren Quellen zusammenlegen, die genauere Angabe behalten. */
export function mergeRelations(all) {
  const out = [];
  for (const r of all) {
    const same = out.find((o) => o.kind === r.kind && (r.gnd && o.gnd ? r.gnd === o.gnd : fold(o.name) === fold(r.name)) && (r.kind !== "org" || o.label.split(" ")[0] === r.label.split(" ")[0] || o.label === "Institution" || r.label === "Institution"));
    if (!same) { out.push({ ...r }); continue; }
    if (r.kind === "letters") { same.byYear = { ...same.byYear }; Object.entries(r.byYear || {}).forEach(([y, n]) => { same.byYear[y] = (same.byYear[y] || 0) + n; }); same.count += r.count; same.sent += r.sent; same.got += r.got; const y = [...same.years, ...r.years]; same.years = y.length ? [Math.min(...y), Math.max(...y)] : []; }
    if (/^(Familie|Institution|Zusammenarbeit)$/.test(same.label) || (/\d/.test(r.label) && !/\d/.test(same.label))) same.label = r.label;
    same.gnd ||= r.gnd; same.qid ||= r.qid; if (r.lived) same.lived ||= r.lived;
    if (!same.source.includes(r.source)) same.source += ", " + r.source;
  }
  return out;
}

const LETTER_LIMIT = 300;
/** Alles, was die Verbünde über eine Person mit GND-Nummer wissen. */
export async function fetchPerson(gnd, { progress = () => {}, signal } = {}) {
  const issues = [], attempt = async (name, run) => { progress(name + " wird gelesen"); try { return await run(); } catch (error) { if (error.name === "AbortError") throw error; issues.push(name + ": " + error.message); return null; } };
  const base = await attempt("GND", async () => parseEntityFacts(await vaultJson("https://hub.culturegraph.org/entityfacts/" + gnd, { signal })));
  if (!base) throw new Error(issues[0] || "Die GND antwortet nicht.");
  const [wikidata, sent, got, edited] = await Promise.all([
    attempt("Wikidata", async () => parseWikidataRelations(await vaultJson("https://query.wikidata.org/sparql?format=json&query=" + encodeURIComponent(relationQuery(gnd)), { signal }))),
    ...["creator", "addressee"].map((role) => attempt("Kalliope", async () => {
      const found = { total: 0, letters: [] };
      for (let start = 1; start <= LETTER_LIMIT; start += 100) { const part = parseKalliope(await vaultFetch(kalliopeUrl("ead." + role + '.gnd=="' + gnd + '"', 100, start), { signal })); found.total = part.total; found.letters.push(...part.letters); if (start + 99 >= part.total || !part.letters.length) break; }
      return found;
    })),
    attempt("correspSearch", async () => { const found = { total: 0, letters: [] }; for (let page = 1; page <= 5; page += 1) { const part = parseCorresp(await vaultJson("https://correspsearch.net/api/v2.0/tei-json.xql?s=http://d-nb.info/gnd/" + gnd + (page > 1 ? "&x=" + page : ""), { signal })); found.total = part.total; found.letters.push(...part.letters); if (page * 10 >= part.total) break; } return found; })
  ]);
  const kalliope = [...new Map([...(sent?.letters || []), ...(got?.letters || [])].map((l) => [l.id, l])).values()], digital = edited?.letters || [];
  const years = tally([...kalliope, ...digital].map((l) => l.year)).sort((a, b) => a[0] - b[0]);
  // Für Zeiträume je Briefpartner zählen nur Jahre zu Lebzeiten; Digitalisate tragen oft das Jahr der Aufnahme.
  const first = Number((/\d{4}/.exec(base.born.date) || [])[0]) || 0, last = Number((/\d{4}/.exec(base.died.date) || [])[0]) || 9999, sane = (l) => (l.year && (l.year < first || l.year > last) ? { ...l, year: 0 } : l);
  const holdings = new Map();
  kalliope.forEach((l) => { const k = l.institution; const h = holdings.get(k) || { institution: k, n: 0, names: new Map() }; h.n += 1; if (l.holding) h.names.set(l.holding, l.holdingUrl); holdings.set(k, h); });
  return {
    ...base, relations: mergeRelations([...base.relations, ...(wikidata || []), ...letterRelations(kalliope.map(sane), gnd, "Kalliope"), ...letterRelations(digital.map(sane), gnd, "correspSearch")]),
    letters: { sent: sent?.total || 0, got: got?.total || 0, read: kalliope.length, edited: edited?.total || 0, editedRead: digital.length, years, places: letterPlaces([...kalliope, ...digital], gnd), holdings: [...holdings.values()].filter((h) => h.institution).sort((a, b) => b.n - a.n).slice(0, 12).map((h) => ({ institution: h.institution, n: h.n, names: [...h.names].slice(0, 6) })), editions: tally(digital.map((l) => l.holding)).slice(0, 5) },
    issues, at: new Date().toISOString()
  };
}

/** Literatur über eine Person: DNB-Titel, die sie als Thema führen. */
export async function literatureAbout(gnd, options) {
  const xml = await vaultFetch("https://services.dnb.de/sru/dnb?" + new URLSearchParams({ version: "1.1", operation: "searchRetrieve", query: 'WOE="' + gnd + '"', recordSchema: "MARC21-xml", maximumRecords: "100", startRecord: "1" }), options);
  const seen = new Set();
  return marcRecords(xml).filter((r) => r.get("600", "0").some((v) => v.endsWith(gnd))).map((r) => {
    const title = tidy([...r.get("245", "a"), ...r.get("245", "b")].join(". ")), imprint = r.each("264").length ? "264" : "260";
    return { id: "w:" + r.control("001"), kind: "literature", type: r.get("502", "a").length ? "thesis" : "book", title, authors: [...r.get("100", "a"), ...r.get("700", "a")].slice(0, 6), year: (/\d{4}/.exec(r.get(imprint, "c").join(" ")) || [""])[0], place: r.get(imprint, "a")[0] || "", publisher: r.get(imprint, "b")[0] || "", isbn: r.get("020", "a")[0] || "", url: "https://d-nb.info/" + r.control("001") };
  }).filter((i) => i.title && !seen.has(fold(i.title)) && seen.add(fold(i.title))).sort((a, b) => (b.year || 0) - (a.year || 0));
}
