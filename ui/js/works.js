// Werkverzeichnis einer Person aus DNB/GND, Crossref und OpenAlex.
// Portiert aus AuthorPublicationTracker (Provider, Normalisierung, Deduplizierung).
import { vaultFetch, vaultJson } from "./net.js";
import { bestNameMatch, clean, fold, nameSimilarity, similarity } from "./names.js";

export const decode = (text) => text.replace(/<[^>]+>/g, "").replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
export const tidy = (value) => clean(value).replace(/[\u0098\u009c]/g, "").replace(/^[\s,;:/]+|[\s,;:/]+$/g, "");
export const imprintText = (values) => values.map((v) => clean(v.replace(/\[s\. ?[ln]\.\]\s*@?;?/gi, " ").replace(/\s@;?/g, ";")).replace(/[\s:;,]+$/, "")).filter(Boolean).join("; ");
export const yearOf = (value) => Number((/(?<!\d)(1[4-9]\d{2}|20\d{2})(?!\d)/.exec(value || "") || [])[1]) || null;
const tidyTitle = (value) => fold(value).replace(/\b(der|die|das|ein|eine|the|a|an)\b/g, " ").replace(/\s+/g, " ").trim();

/** MARC21-XML ohne DOM lesen, damit derselbe Code im Browser und im Test läuft. */
export function marcRecords(xml) {
  return [...xml.matchAll(/<record[^>]*marc21[^>]*>([\s\S]*?)<\/record>/gi)].map(([, body]) => {
    const fields = [...body.matchAll(/<datafield\b([^>]*)>([\s\S]*?)<\/datafield>/g)].map(([, attributes, inner]) => ({
      tag: (/tag="(\d{3})"/.exec(attributes) || [])[1],
      subs: [...inner.matchAll(/<subfield\b[^>]*code="(.)"[^>]*>([\s\S]*?)<\/subfield>/g)].map(([, code, value]) => [code, tidy(decode(value))])
    }));
    const control = Object.fromEntries([...body.matchAll(/<controlfield\b[^>]*tag="(\d{3})"[^>]*>([\s\S]*?)<\/controlfield>/g)].map(([, tag, value]) => [tag, decode(value)]));
    return {
      leader: decode((/<leader>([\s\S]*?)<\/leader>/.exec(body) || [])[1] || ""), control: (tag) => tidy(control[tag]), raw: (tag) => control[tag] || "",
      get: (tag, codes) => fields.filter((f) => f.tag === tag).flatMap((f) => f.subs.filter(([c]) => codes.includes(c)).map(([, v]) => v)).filter(Boolean),
      each: (tag) => fields.filter((f) => f.tag === tag).map((f) => Object.fromEntries(f.subs.slice().reverse()))
    };
  });
}

const sru = (base, query, count, start = 1) => "https://services.dnb.de/sru/" + base + "?" + new URLSearchParams({ version: "1.1", operation: "searchRetrieve", query, recordSchema: "MARC21-xml", maximumRecords: String(count), startRecord: String(start) });

export function parseAuthorities(xml, author) {
  return marcRecords(xml).map((r) => {
    const name = r.get("100", "a")[0] || author.name;
    const dates = [...r.get("548", "a"), ...r.get("100", "d")].join(" ");
    let score = Math.max(nameSimilarity(name, author.name), ...r.get("400", "a").map((v) => nameSimilarity(v, author.name)));
    if (author.birthYear && dates.includes(String(author.birthYear))) score = Math.min(1, score + 0.18);
    const life = r.each("548").map((f) => f.a).find((d) => /\d{4}/.test(d || "")) || r.get("100", "d")[0] || "";
    return { gnd: r.control("001"), name, life, about: [...r.get("550", "a").slice(0, 3), ...r.get("678", "b").slice(0, 1)].join(", "), variants: r.get("400", "a").slice(0, 6), score };
  }).filter((c) => c.gnd).sort((a, b) => b.score - a.score).slice(0, 10);
}

/** Personen aus dem GND-Dienst des hbz. Findet auch, was die Normdatensuche der DNB auslässt. */
export function parseLobidPersons(d, author) {
  const year = (v) => (/\d{4}/.exec([].concat(v || "")[0] || "") || [""])[0];
  return [].concat(d?.member || []).filter((m) => m.gndIdentifier && !(m.type || []).includes("UndifferentiatedPerson")).map((m) => {
    const born = year(m.dateOfBirth), died = year(m.dateOfDeath), variants = [].concat(m.variantName || []), life = born || died ? born + "-" + died : [].concat(m.periodOfActivity || [])[0] || "";
    let score = Math.max(nameSimilarity(m.preferredName, author.name), ...variants.map((v) => nameSimilarity(v, author.name)));
    if (author.birthYear && born === String(author.birthYear)) score = Math.min(1, score + 0.18);
    return { gnd: m.gndIdentifier, name: m.preferredName, life, about: [...[].concat(m.professionOrOccupation || []).slice(0, 3).map((p) => p.label), ...[].concat(m.biographicalOrHistoricalInformation || []).slice(0, 1)].filter(Boolean).join(", "), variants: variants.slice(0, 6), score };
  });
}

/** Namensgleiche trennen: erst die Person in der GND bestimmen, dann ihre Werke holen. */
export async function findAuthors(author, options) {
  const name = author.name.replace(/["\\]/g, " "), errors = [], quiet = (p) => p.catch((e) => { errors.push(e); return []; });
  const [hbz, dnb] = await Promise.all([
    quiet(vaultJson("https://lobid.org/gnd/search?q=" + encodeURIComponent(name.replace(/[():/]/g, " ")) + "&filter=type:Person&size=30&format=json", options).then((d) => parseLobidPersons(d, author))),
    quiet(vaultFetch(sru("authorities", 'PER="' + name + '" and BBG=Tp*', 20), options).then((x) => parseAuthorities(x, author)))
  ]);
  if (errors.length === 2) throw errors[0];
  const seen = new Set();
  // Bei gleichem Namen zuerst, wer Lebensdaten und Beruf im Datensatz hat.
  const known = (c) => (/\d{4}/.test(c.life) ? 2 : 0) + (c.about ? 1 : 0);
  return [...hbz, ...dnb].filter((c) => !seen.has(c.gnd) && seen.add(c.gnd)).sort((a, b) => b.score - a.score || known(b) - known(a)).filter((c, i) => c.score > 0.5 || i < 5).slice(0, 12);
}

export function dnbWork(r, author) {
  const title = tidy([...r.get("245", "a"), ...r.get("245", "b")].join(". "));
  if (!title) return null;
  const authors = [...r.get("100", "a"), ...r.get("700", "a")];
  if (authors.length && bestNameMatch(authors, author.names) < 0.58) return null;
  const imprint = r.each("264").length ? "264" : "260";
  const date = r.get(imprint, "c").join("; ");
  const fixed = r.raw("008").slice(7, 11);
  const parent = r.each("773")[0] || {};
  const series = r.each("490")[0] || {};
  const thesis = r.get("502", "abcd").join(", ");
  const id = r.control("001");
  return {
    title, authors, year: yearOf(date) || (/^\d{4}$/.test(fixed) ? Number(fixed) : null), place: imprintText(r.get(imprint, "a")), publisher: imprintText(r.get(imprint, "b")),
    type: thesis ? "thesis" : parent.t ? "collection" : ["s", "b"].includes(r.leader[7]) ? "journal" : "book", container: parent.t || "", pages: parent.g || "",
    series: [series.a, series.v].filter(Boolean).join(", "), edition: r.get("250", "a").join("; "), doi: r.get("024", "a").find((v) => /^10\./.test(v)) || "", isbn: r.get("020", "a")[0] || "",
    url: "https://d-nb.info/" + id, ids: { dnb: id }, sources: ["DNB"], byRelated: !authors.length
  };
}

export function crossrefWork(item, author) {
  const title = tidy((item.title || []).join(" "));
  const authors = (item.author || []).map((a) => tidy(a.name || [a.family, a.given].filter(Boolean).join(", "))).filter(Boolean);
  if (!title || !authors.length || bestNameMatch(authors, author.names) < 0.8) return null;
  const parts = ["published-print", "published-online", "published", "issued"].map((k) => item[k]?.["date-parts"]?.[0]).find((p) => p?.[0]);
  const kind = String(item.type || "");
  return {
    title, authors, year: parts ? Number(parts[0]) : null, place: item["publisher-location"] || "", publisher: tidy(item.publisher),
    type: /chapter|proceedings-article|section/.test(kind) ? "collection" : /dissertation/.test(kind) ? "thesis" : /article/.test(kind) ? "article" : "book",
    container: tidy(item["container-title"]?.[0]), volume: item.volume || "", issue: item.issue || "", pages: item.page || "", series: "", edition: "",
    doi: String(item.DOI || "").toLowerCase(), isbn: item.ISBN?.[0] || "", url: "https://doi.org/" + String(item.DOI || "").toLowerCase(), ids: {}, sources: ["Crossref"]
  };
}

export function openAlexWork(item, author) {
  const title = tidy(item.display_name || item.title);
  const authors = (item.authorships || []).map((a) => tidy(a.author?.display_name)).filter(Boolean);
  if (!title || (authors.length && bestNameMatch(authors, author.names) < 0.7)) return null;
  const b = item.biblio || {}, source = item.primary_location?.source || {};
  const doi = clean(item.doi).replace(/^https?:\/\/doi\.org\//i, "").toLowerCase();
  const id = clean(item.id).split("/").pop();
  return {
    title, authors, year: item.publication_year || null, place: "", publisher: source.host_organization_name || "",
    type: /chapter/.test(item.type) ? "collection" : /dissertation/.test(item.type) ? "thesis" : /article|review/.test(item.type) ? "article" : "book",
    container: tidy(source.display_name), volume: b.volume || "", issue: b.issue || "", pages: [b.first_page, b.last_page].filter(Boolean).filter((p, i, a) => a.indexOf(p) === i).join("–"), series: "", edition: "",
    doi, isbn: "", url: item.primary_location?.landing_page_url || item.id, ids: { openalex: id }, sources: ["OpenAlex"]
  };
}

/** Die DNB findet über die GND-Nummer auch Titel über die Person. Hier zählen nur Verfasser und Mitwirkende. */
export const hasGnd = (r, gnd) => [...r.get("100", "0"), ...r.get("700", "0")].some((v) => v.replace(/^\(DE-588\)/, "") === gnd || v.endsWith("/gnd/" + gnd));

export const workSources = [
  {
    id: "dnb", name: "DNB", about: "Bücher, Broschüren, Reihen, Auflagen",
    async collect(author, { max = 500, progress, ...options }) {
      const queries = author.gnd ? ['WOE="' + author.gnd + '"'] : author.names.map((n) => 'PER="' + n.replace(/"/g, "") + '"');
      const works = new Map();
      for (const query of queries) {
        for (let start = 1; start <= max; start += 100) {
          const xml = await vaultFetch(sru("dnb", query, 100, start), { gap: 300, ...options });
          const records = marcRecords(xml);
          records.filter((r) => !author.gnd || hasGnd(r, author.gnd)).forEach((r) => { const w = dnbWork(r, author); if (w) works.set(w.ids.dnb, w); });
          const total = Number((/<numberOfRecords>(\d+)</.exec(xml) || [])[1] || 0);
          progress?.("DNB: " + Math.min(start + records.length - 1, total) + " von " + total + " Datensätzen gelesen");
          if (records.length < 100 || start + 100 > total) break;
        }
      }
      return [...works.values()];
    }
  },
  {
    id: "crossref", name: "Crossref", about: "Aufsätze, Kapitel, Rezensionen mit DOI",
    async collect(author, { progress, ...options }) {
      const data = await vaultJson("https://api.crossref.org/v1/works?" + new URLSearchParams({ "query.author": author.names[0], rows: "300" }), options);
      progress?.("Crossref: Namen werden abgeglichen");
      return (data.message?.items || []).map((i) => crossrefWork(i, author)).filter(Boolean);
    }
  },
  {
    id: "openalex", name: "OpenAlex", about: "Autorenprofile und Werke",
    async collect(author, { progress, ...options }) {
      const found = await vaultJson("https://api.openalex.org/authors?" + new URLSearchParams({ search: author.names[0], per_page: "10" }), options);
      const best = (found.results || []).map((a) => ({ id: clean(a.id).split("/").pop(), score: nameSimilarity(a.display_name, author.names[0]), works: a.works_count })).filter((a) => a.score > 0.85).sort((a, b) => b.score - a.score || b.works - a.works)[0];
      if (!best) return [];
      progress?.("OpenAlex: Werke werden geladen");
      const data = await vaultJson("https://api.openalex.org/works?" + new URLSearchParams({ filter: "authorships.author.id:" + best.id, per_page: "200", sort: "publication_date" }), options);
      return (data.results || []).map((i) => openAlexWork(i, author)).filter(Boolean);
    }
  }
];

const FIELDS = ["place", "publisher", "container", "volume", "issue", "pages", "series", "edition", "doi", "isbn", "url"];
const weight = (w) => FIELDS.filter((f) => w[f]).length + Object.keys(w.ids).length * 2;

function merge(items) {
  const best = { ...[...items].sort((a, b) => weight(b) - weight(a))[0] };
  for (const item of items) {
    FIELDS.forEach((f) => { if (!best[f] && item[f]) best[f] = item[f]; });
    best.year ??= item.year;
    best.ids = { ...item.ids, ...best.ids };
  }
  best.sources = [...new Set(items.flatMap((i) => i.sources))];
  best.merged = items.length;
  return best;
}

/** Erst gleiche Kennungen, dann gleicher Titel im selben Jahr. Auflagen bleiben getrennt. */
export function dedupe(works) {
  const byId = new Map(), rest = [];
  for (const w of works) {
    const key = w.doi ? "doi:" + w.doi : w.isbn ? "isbn:" + w.isbn.replace(/[^\dX]/gi, "") : "";
    if (key) byId.set(key, [...(byId.get(key) || []), w]); else rest.push(w);
  }
  const groups = new Map();
  for (const w of [...[...byId.values()].map(merge), ...rest]) {
    const title = tidyTitle(w.title);
    let home = null;
    for (const year of w.year ? [w.year, w.year - 1, w.year + 1, 0] : [0]) {
      home = (groups.get(year) || []).find((g) => {
        if (fold(g.edition) !== fold(w.edition) && g.edition && w.edition) return false;
        if (Math.abs(g.key.length - title.length) > 0.12 * Math.max(g.key.length, title.length)) return false;
        if (similarity(g.key, title) < 0.94) return false;
        return !g.container || !w.container || similarity(tidyTitle(g.container), tidyTitle(w.container)) >= 0.72;
      });
      if (home) break;
    }
    if (home) home.items.push(w);
    else { const g = { key: title, edition: w.edition, container: w.container, items: [w] }; groups.set(w.year || 0, [...(groups.get(w.year || 0) || []), g]); }
  }
  return [...groups.values()].flat().map((g) => merge(g.items)).sort((a, b) => (a.year || 9999) - (b.year || 9999) || a.title.localeCompare(b.title, "de"));
}

export const typeNames = { book: "Buch", article: "Aufsatz", newspaper: "Zeitung", collection: "Beitrag", thesis: "Hochschulschrift", journal: "Periodikum", web: "Webseite", archive: "Archivale", object: "Objekt" };

export function worksCsv(works) {
  const cell = (v) => { const s = String(v ?? ""); const safe = /^[=+\-@\t\r]/.test(s) ? "'" + s : s; return /[";\n\r]/.test(safe) ? '"' + safe.replace(/"/g, '""') + '"' : safe; };
  const rows = [["Nr.", "Jahr", "Titel", "Typ", "In", "Band", "Heft", "Seiten", "Ort", "Verlag", "Auflage", "Beteiligte", "DOI", "ISBN", "Nachweis", "Quellen"],
    ...works.map((w, i) => [i + 1, w.year, w.title, typeNames[w.type], w.container || w.series, w.volume, w.issue, w.pages, w.place, w.publisher, w.edition, w.authors.join("; "), w.doi, w.isbn, w.url, w.sources.join(", ")])];
  return "\ufeff" + rows.map((r) => r.map(cell).join(";")).join("\r\n") + "\r\n";
}
