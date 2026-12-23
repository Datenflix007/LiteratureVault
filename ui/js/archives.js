// Personensuche in Archiven. Adapter aus archive-tracer, Abruf über den lokalen
// Server statt über einen eigenen Cloudflare-Proxy.
import { vaultFetch, vaultJson } from "./net.js";
import { clean, describePerson, fold, fullName, surnames } from "./names.js";
import { pressItem, pressPhrase, searchPress } from "./press.js";
import { kalliopeUrl, parseKalliope } from "./people.js";
import { MANIFEST_URL, COLLECTIONS, catalogUrl, parseManifest, parseRoll, rollUrl, searchFrames, selectRolls } from "./nsdap.js";

const NARA = "National Archives and Records Administration (NARA)";
const short = (text, n = 240) => (text && text.length > n ? text.slice(0, n - 1) + "…" : text || "");

/** Einheitlicher Fund: gleiche Form wie ein Eintrag im Handapparat. */
export function find(source, person, now, fields) {
  return {
    id: source.id + ":" + fields.id, kind: "source", type: fields.type || "archive", title: fields.title || "(ohne Titel)", authors: [], date: fields.date || "", year: (/\d{4}/.exec(fields.date || "") || [""])[0],
    details: (fields.details || []).filter(Boolean), url: fields.url || "", pro: fields.pro || [], contra: fields.contra || [],
    archive: { institution: fields.institution || "", collection: fields.collection || "", reference: fields.reference || "" },
    provenance: { sourceId: source.id, sourceName: source.name, retrievedAt: now.toISOString(), query: describePerson(person) },
    person: fullName(person), ...(fields.thumb ? { thumb: fields.thumb } : {}), linkOnly: Boolean(fields.linkOnly), following: fields.following
  };
}

const solr = (term) => { const t = clean(term).replace(/([+\-!(){}[\]^"~*?:\\/]|&&|\|\|)/g, "\\$1"); return /\s/.test(t) ? '"' + t + '"' : t; };
export function solrName(person) {
  const names = surnames(person).map(solr);
  const last = names.length > 1 ? "(" + names.join(" OR ") + ")" : names[0] || "";
  return clean(person.firstName) ? last + " AND " + solr(person.firstName) : last;
}

const ddbYear = (days, end) => Math.floor((end ? days - 1 : days) / 365.2425) + 1;
const range = (a, b) => (!a && !b ? "" : a && b && a !== b ? a + "–" + b : String(a || b));

export function parseDdb(data, person, source, now = new Date()) {
  const base = source.id === "archivportal" ? "https://www.archivportal-d.de/item/" : "https://www.deutsche-digitale-bibliothek.de/item/";
  return {
    total: data.response.numFound,
    hits: data.response.docs.map((d) => find(source, person, now, {
      id: d.id, title: d.label?.[0], details: [d.apd_document_type?.[0], short(d.description?.[0])],
      date: range(d.begin_time?.[0] && ddbYear(d.begin_time[0]), d.end_time?.[0] && ddbYear(d.end_time[0], true)),
      institution: d.provider?.[0], collection: d.apd_context, reference: d.apd_reference_number?.[0], url: base + encodeURIComponent(d.id),
      type: source.id === "archivportal" ? "archive" : "object"
    }))
  };
}

function ddb(id, name, about, filter, link) {
  const source = { id, name, about };
  return {
    ...source, link: (p) => link + encodeURIComponent(fullName(p)),
    async search(person, options) {
      const params = new URLSearchParams({ q: solrName(person), fq: filter, rows: "50", fl: "id,label,provider,apd_reference_number,apd_context,apd_document_type,begin_time,end_time,description" });
      return parseDdb(await vaultJson("https://api.deutsche-digitale-bibliothek.de/2/search/index/search/select?" + params, options), person, source);
    }
  };
}

export function parseEhri(data, person, holders = new Map(), now = new Date()) {
  const source = { id: "ehri", name: "EHRI-Portal" };
  return {
    total: data.meta?.total ?? data.data.length,
    hits: data.data.map((item) => {
      const d = item.attributes.descriptions?.[0] ?? {};
      const agent = item.type === "HistoricalAgent";
      const holder = item.relationships?.holder?.data?.id ?? "";
      return find(source, person, now, {
        id: item.id, type: agent ? "object" : "archive", title: d.name ?? item.attributes.name ?? item.id,
        details: [agent ? "Normdatensatz (Person oder Körperschaft)" : "Archivbeschreibung", short(d.scopeAndContent), short(d.biographicalHistory)],
        date: d.unitDates?.join(", ") || d.datesOfExistence || "", institution: holders.get(holder) ?? holder,
        reference: item.attributes.alternateIds?.[0] ?? item.attributes.localId, url: "https://portal.ehri-project.eu/" + (agent ? "authorities/" : "units/") + encodeURIComponent(item.id)
      });
    })
  };
}

const ehri = {
  id: "ehri", name: "EHRI-Portal", about: "Bestände zur Holocaust-Forschung in Archiven weltweit",
  link: (p) => "https://portal.ehri-project.eu/search?q=" + encodeURIComponent([...surnames(p), clean(p.firstName)].join(" ")),
  async search(person, options) {
    const params = new URLSearchParams({ q: [...surnames(person), clean(person.firstName)].filter(Boolean).join(" "), limit: "50" });
    params.append("type", "DocumentaryUnit"); params.append("type", "HistoricalAgent");
    const data = await vaultJson("https://portal.ehri-project.eu/api/v1/search?" + params, options);
    const ids = [...new Set(data.data.map((d) => d.relationships?.holder?.data?.id).filter(Boolean))].slice(0, 15);
    const holders = new Map();
    await Promise.all(ids.map(async (id) => {
      try { const r = await vaultJson("https://portal.ehri-project.eu/api/v1/" + encodeURIComponent(id), options); if (r.data.attributes.name) holders.set(id, r.data.attributes.name); } catch { /* Name der Einrichtung ist entbehrlich */ }
    }));
    return parseEhri(data, person, holders);
  }
};

export function parseWikidata(data, person, now = new Date()) {
  const source = { id: "wikidata", name: "Wikidata" };
  const items = new Map();
  for (const row of data.results.bindings) if (row.item?.value) items.set(row.item.value, [...(items.get(row.item.value) ?? []), row]);
  const hits = [...items].map(([uri, rows]) => {
    const all = (key) => [...new Set(rows.map((r) => r[key]?.value).filter(Boolean))];
    const qid = uri.split("/").pop();
    const stone = all("type").some((t) => t.endsWith("Q26703203"));
    const birth = all("birth")[0]?.slice(0, 10), death = all("death")[0]?.slice(0, 10);
    const life = (word, date, place) => (date || place ? word + " " + [date, place && "in " + place].filter(Boolean).join(" ") : "");
    const pro = [], contra = [];
    if (birth && person.birthDate) (birth === person.birthDate ? pro : contra).push((birth === person.birthDate ? "Geburtsdatum stimmt überein (" : "anderes Geburtsdatum (") + birth + ")");
    else if (birth && person.birthYear) { const ok = Math.abs(Number(birth.slice(0, 4)) - Number(person.birthYear)) <= 1; (ok ? pro : contra).push((ok ? "Geburtsjahr passt (" : "anderes Geburtsjahr (") + birth.slice(0, 4) + ")"); }
    return find(source, person, now, {
      id: qid, type: "object", title: rows[0].itemLabel?.value ?? qid, pro, contra,
      details: [stone ? "Stolperstein" : "", rows[0].itemDescription?.value, life("geboren", birth, all("birthPlaceLabel").join(" / ")), life("gestorben", death, all("deathPlaceLabel").join(" / ")), all("address").length ? "Adresse: " + all("address").join(" / ") : ""],
      date: birth || death ? (birth?.slice(0, 4) ?? "?") + "–" + (death?.slice(0, 4) ?? "?") : "", institution: "Wikidata", reference: qid, url: "https://www.wikidata.org/wiki/" + qid
    });
  });
  return { hits, total: hits.length };
}

export function wikidataQuery(person) {
  const strip = (s) => clean(s).replace(/["\\]/g, "");
  const names = surnames(person).map((s) => '"' + [strip(person.firstName), strip(s)].filter(Boolean).join(" ") + '"');
  const search = (names.length > 1 ? "(" + names.join(" OR ") + ")" : names[0]) + " haswbstatement:P31=Q5|P31=Q26703203";
  return `SELECT ?item ?itemLabel ?itemDescription ?type ?birth ?death ?birthPlaceLabel ?deathPlaceLabel ?address WHERE {
  SERVICE wikibase:mwapi { bd:serviceParam wikibase:endpoint "www.wikidata.org"; wikibase:api "Search"; mwapi:srsearch "${search.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"; mwapi:srlimit "50". ?item wikibase:apiOutputItem mwapi:title. }
  ?item wdt:P31 ?type . VALUES ?type { wd:Q5 wd:Q26703203 }
  OPTIONAL { ?item wdt:P569 ?birth } OPTIONAL { ?item wdt:P570 ?death } OPTIONAL { ?item wdt:P19 ?birthPlace } OPTIONAL { ?item wdt:P20 ?deathPlace } OPTIONAL { ?item wdt:P6375 ?address }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "de,en". }
} LIMIT 200`;
}

const wikidata = {
  id: "wikidata", name: "Wikidata", about: "Personendaten und Stolpersteine",
  link: (p) => "https://www.wikidata.org/w/index.php?search=" + encodeURIComponent(fullName(p)),
  search: async (person, options) => parseWikidata(await vaultJson("https://query.wikidata.org/sparql?" + new URLSearchParams({ query: wikidataQuery(person), format: "json" }), options), person)
};

export function parseEuropeana(data, person, now = new Date()) {
  const source = { id: "europeana", name: "Europeana" };
  const types = { TEXT: "Text", IMAGE: "Bild", SOUND: "Ton", VIDEO: "Video", "3D": "3D-Objekt" };
  return {
    total: data.totalResults,
    hits: (data.items ?? []).map((it) => find(source, person, now, {
      id: it.id, type: "object", title: it.title?.[0] ?? it.dcTitleLangAware?.def?.[0], details: [types[it.type] ?? it.type, short(it.dcDescription?.[0])], date: it.year?.[0],
      institution: it.dataProvider?.[0], reference: it.id, url: "https://www.europeana.eu/item" + it.id
    }))
  };
}

const europeana = {
  id: "europeana", name: "Europeana", about: "Digitalisate europäischer Archive, Bibliotheken, Museen", needsKey: "Europeana",
  link: (p) => "https://www.europeana.eu/de/search?query=" + encodeURIComponent(fullName(p)),
  search: async (person, options) => parseEuropeana(await vaultJson("https://api.europeana.eu/record/v2/search.json?" + new URLSearchParams({ query: solrName(person), rows: "50", profile: "minimal" }), options), person)
};

export function naraQuery(person) {
  const terms = surnames(person).flatMap((s) => [fullName({ ...person, lastName: s }), s]);
  const number = clean(person.membershipNumber).replace(/\D/g, "");
  if (number) terms.push(number);
  let query = "";
  for (const term of new Set(terms.map((t) => clean(t.replace(/["-]/g, " "))).filter(Boolean))) {
    const next = query ? query + " OR " + term : term;
    if (next.length > 1024) break;
    query = next;
  }
  return query;
}

export const NARA_CREDIT = "This product uses the National Archives Catalog API but is not endorsed or certified by the National Archives and Records Administration.";

export function parseNara(data, person, now = new Date()) {
  const source = { id: "nara", name: "NARA Catalog" };
  const at = (o, path) => path.reduce((v, k) => v?.[k], o);
  const list = [["body", "hits", "hits"], ["hits", "hits"], ["body", "hits"], ["records"], ["results"]].map((p) => at(data, p)).find(Array.isArray) ?? [];
  const totals = [data?.total, at(data, ["body", "hits", "total"]), at(data, ["hits", "total"])].map((t) => (typeof t === "number" ? t : t?.value));
  const hits = list.map((h) => h?._source?.record ?? h?._source ?? h?.record ?? h).filter((r) => r && (r.naId !== undefined || r.title)).map((r) => {
    const id = String(r.naId ?? "");
    return find(source, person, now, {
      id, title: r.title ?? "NAID " + id, linkOnly: true, details: [r.digitalObjects?.length ? r.digitalObjects.length + " Digitalisate" : "", short(r.description)],
      institution: NARA, collection: (r.ancestors ?? []).map((a) => a.title).filter(Boolean).join(" › ") || (r.recordGroupNumber !== undefined ? "Record Group " + r.recordGroupNumber : ""),
      reference: ["NAID " + id, r.localIdentifier].filter(Boolean).join(", "), url: catalogUrl(id)
    });
  });
  return { hits, total: totals.find((t) => typeof t === "number") ?? hits.length };
}

const nara = {
  id: "nara", name: "NARA Catalog", about: "Gesamter Katalog des US-Nationalarchivs", needsKey: "NARA",
  link: (p) => "https://catalog.archives.gov/search?q=" + encodeURIComponent(fullName(p)),
  // Diesen Satz verlangen die Nutzungsbedingungen der Schnittstelle im Wortlaut.
  search: async (person, options) => ({ ...parseNara(await vaultJson("https://catalog.archives.gov/api/v2/records/search?" + new URLSearchParams({ q: naraQuery(person), limit: "50", page: "1" }), options), person), notice: NARA_CREDIT })
};

const a3340 = {
  id: "a3340", name: "NSDAP-Mitgliederkartei", about: "Karteikarten mit OCR-Text (NARA A3340)", slow: true,
  link: () => "https://catalog.archives.gov/id/12044361",
  async search(person, options = {}) {
    const rolls = parseManifest(await vaultJson(MANIFEST_URL, options));
    const selected = [];
    for (const name of surnames(person).slice(0, 3)) for (const r of selectRolls(rolls, name, person.firstName)) if (!selected.some((x) => x.naid === r.naid)) selected.push(r);
    const frames = [], failed = [];
    let done = 0;
    const queue = [...selected];
    await Promise.all([0, 1, 2].map(async () => {
      for (let roll = queue.shift(); roll; roll = queue.shift()) {
        try { frames.push(...parseRoll(await vaultJson(rollUrl(roll), options), roll)); }
        catch (error) { if (options.signal?.aborted) throw error; failed.push(roll); }
        options.progress?.("Rolle " + (done += 1) + " von " + selected.length + " durchsucht");
      }
    }));
    frames.sort((a, b) => (a.roll.naid === b.roll.naid ? a.number - b.number : a.roll.naid < b.roll.naid ? -1 : 1));
    const matches = searchFrames(frames, person);
    const now = new Date();
    const hits = matches.slice(0, 60).map((m) => {
      const r = m.frame.roll;
      return find(a3340, person, now, {
        id: r.naid + "-" + m.frame.number, title: "Karteikarte aus der " + COLLECTIONS[r.collection].replace(/ \(.*/, "") + ", Bild " + m.frame.number, pro: m.pro, contra: m.contra,
        details: ["Maschinell gelesen: „" + m.excerpt + "“"], institution: NARA, collection: "RG 242, A3340-" + r.collection + ", Rolle " + r.box,
        reference: m.frame.filename.replace(/\.\w+$/, "") || "NAID " + r.naid + ", Bild " + m.frame.number, url: catalogUrl(r.naid, m.frame.number),
        following: m.following.map((n) => ({ number: n, url: catalogUrl(r.naid, n) }))
      });
    });
    failed.forEach((r) => hits.push(find(a3340, person, now, {
      id: "rolle-" + r.naid, title: COLLECTIONS[r.collection] + ", Rolle " + r.box + ": " + r.title, details: ["Diese Rolle ließ sich nicht laden. Der Name fällt alphabetisch hinein, bitte von Hand durchsehen."],
      institution: NARA, collection: "RG 242, A3340-" + r.collection + ", Rolle " + r.box, reference: "NAID " + r.naid, url: catalogUrl(r.naid)
    })));
    return {
      hits, total: matches.length + failed.length,
      notice: frames.length.toLocaleString("de-DE") + " Kartenbilder aus " + (selected.length - failed.length) + " Rollen durchsucht. Der Text ist maschinell gelesen und fehlerhaft: Jede Karte am Bild prüfen. Kein Treffer beweist nicht, dass jemand kein Mitglied war." + (clean(person.firstName) ? "" : " Mit Vornamen lässt sich die passende Rolle genauer bestimmen.")
    };
  }
};

/** Lebensdaten eines Funds gegen die gesuchte Person halten. */
function compareYears(person, born, died) {
  const pro = [], contra = [], want = Number(person.birthYear || String(person.birthDate || "").slice(0, 4)), b = Number((/\d{4}/.exec(born || "") || [])[0]);
  if (want && b) (Math.abs(want - b) <= 1 ? pro : contra).push("Geburtsjahr " + b + (Math.abs(want - b) <= 1 ? " passt" : " weicht ab"));
  return { pro, contra, life: [born, died].filter(Boolean).join("–") };
}

const roleNames = { aut: "Verfasser", rcp: "Empfänger", oth: "erwähnt" };
export function kalliopeHits(data, person, source, now = new Date()) {
  const wanted = surnames(person).map(fold), first = fold(person.firstName);
  return data.letters.map((l) => {
    const same = l.people.find((p) => wanted.some((w) => fold(p.name).endsWith(w)) && (!first || fold(p.name).startsWith(first.split(" ")[0])));
    const years = /\((\d{3,4})\s*-\s*(\d{3,4})?\)/.exec(same?.raw || "") || [], c = compareYears(person, years[1], years[2]);
    const from = l.people.filter((p) => p.role === "aut").map((p) => p.name).join(", "), to = l.people.filter((p) => p.role === "rcp").map((p) => p.name).join(", ");
    return { ...find(source, person, now, {
      id: l.id, title: from && to ? from + " an " + to : l.title || "Handschrift", details: [l.title, short(l.abstract), [l.extent, l.holding && "aus: " + l.holding].filter(Boolean).join(", ")],
      date: l.date, institution: l.institution, collection: l.holding, reference: l.shelf, url: l.url, pro: [...(same ? ["Name stimmt überein" + (roleNames[same.role] ? ", " + roleNames[same.role] : "")] : []), ...c.pro], contra: c.contra
    }), people: l.people.map(({ name, gnd, role }) => ({ name, gnd, role })) };
  });
}
const kalliope = {
  id: "kalliope", name: "Kalliope", about: "Briefe, Nachlässe und Autographen", link: (p) => "https://kalliope-verbund.info/de/query?q=" + encodeURIComponent(fullName(p)),
  async search(person, options) {
    // Verknüpfungen mit „and“ und „or“ wertet Kalliope hier nicht zuverlässig aus, eine Ansetzungsform je Abfrage schon.
    const first = clean(person.firstName).split(" ")[0], forms = surnames(person).slice(0, 4).map((n) => '"' + [n, first].filter(Boolean).join(", ").replace(/"/g, "") + '"');
    const parts = await Promise.all(forms.map(async (q) => parseKalliope(await vaultFetch(kalliopeUrl(q, 50), options)))), seen = new Set();
    const data = { total: parts.reduce((n, p) => n + p.total, 0), letters: parts.flatMap((p) => p.letters).filter((l) => !seen.has(l.id) && seen.add(l.id)) };
    return { hits: kalliopeHits(data, person, this), total: data.total };
  }
};

export function parseGermaniaSacra(data, person, source, now = new Date()) {
  const strip = (v) => clean(String(v ?? "").replace(/<[^>]+>/g, ""));
  return (data.records || []).map((r) => {
    const p = r.person, c = compareYears(person, p.geburtsdatum, p.sterbedatum), name = clean([p.vorname, p.namenspraefix, p.familienname, p.namenszusatz].join(" "));
    return find(source, person, now, {
      id: p.id, title: name || p.herkunftsname, date: p.belegdaten || c.life, type: "object",
      details: [...(r.aemter || []).slice(0, 4).map((a) => clean([a.bezeichnung, a.institution, a.ort].filter(Boolean).join(", ") + (a.von || a.bis ? " (" + [a.von, a.bis].filter(Boolean).join("–") + ")" : ""))), short(p.taetigkeit), p.verwandtschaften && "Verwandtschaft: " + short(p.verwandtschaften), short(strip(p.anmerkungen))],
      institution: "Germania Sacra", collection: (r.fundstellen || []).map((f) => f.kurztitel).slice(0, 2).join("; "), reference: "S. " + strip(r.fundstellen?.[0]?.seiten), url: "https://personendatenbank.germania-sacra.de/index/gsn/" + (r["item.gsn"]?.[0]?.nummer || ""), pro: c.pro, contra: c.contra
    });
  });
}
const germaniaSacra = {
  id: "germaniasacra", name: "Germania Sacra", about: "Geistliche und Stiftspersonal bis 1810, auch Domstift Naumburg", link: () => "https://personendatenbank.germania-sacra.de/",
  async search(person, options) {
    const part = (n, f, v) => "query[" + n + "][field]=person." + f + "&query[" + n + "][value]=" + encodeURIComponent(v) + (n ? "&query[" + n + "][connector]=and" : "");
    const url = "https://personendatenbank.germania-sacra.de/api/v1.0/person?" + part(0, "familienname", surnames(person)[0] || "") + (person.firstName ? "&" + part(1, "vorname", clean(person.firstName).split(" ")[0]) : "") + "&format=json&limit=50";
    const hits = parseGermaniaSacra(await vaultJson(encodeURI(url).replace(/%25/g, "%"), options), person, this);
    return { hits, total: hits.length };
  }
};
const factgrid = {
  id: "factgrid", name: "FactGrid", about: "Historische Forschungsdaten, Schwerpunkt Thüringen und Gotha", link: (p) => "https://database.factgrid.de/w/index.php?search=" + encodeURIComponent(fullName(p)),
  async search(person, options) {
    const data = await vaultJson("https://database.factgrid.de/w/api.php?action=wbsearchentities&search=" + encodeURIComponent(fullName(person)) + "&language=de&uselang=de&format=json&limit=20", options);
    const hits = (data.search || []).map((h) => { const y = /\*\s*[^\d]*(\d{3,4})/.exec(h.description || ""), c = compareYears(person, y?.[1]); return find(this, person, new Date(), { id: h.id, type: "object", title: h.label || h.id, details: [h.description], institution: "FactGrid", reference: h.id, url: "https://database.factgrid.de/wiki/Item:" + h.id, pro: c.pro, contra: c.contra }); });
    return { hits, total: hits.length };
  }
};
const wikisource = {
  id: "wikisource", name: "Wikisource", about: "Lexikonartikel (ADB, Meyers, Pierer) und Quellen", link: (p) => "https://de.wikisource.org/w/index.php?search=" + encodeURIComponent('"' + fullName(p) + '"'),
  async search(person, options) {
    const data = await vaultJson("https://de.wikisource.org/w/api.php?action=query&list=search&srsearch=" + encodeURIComponent('"' + fullName(person) + '"') + "&srlimit=20&format=json", options);
    return { total: data.query?.searchinfo?.totalhits || 0, hits: (data.query?.search || []).map((s) => find(this, person, new Date(), { id: s.pageid, type: "object", title: s.title, details: [clean(s.snippet.replace(/<[^>]+>/g, "").replace(/&quot;/g, '"').replace(/&amp;/g, "&"))], institution: "Wikisource", reference: "Seite " + s.pageid, url: "https://de.wikisource.org/wiki/" + encodeURIComponent(s.title.replace(/ /g, "_")) })) };
  }
};

/* Zeitungsseiten, auf denen der volle Name steht. */
export function pressHits(pages, person, query) {
  const born = Number(person.birthYear) || 0;
  return pages.map((x) => ({ ...pressItem(x, query), person: fullName(person), pro: [], contra: born && x.year && x.year < born + 12 ? ["Erschienen " + x.year + ", die gesuchte Person wurde " + born + " geboren"] : [] }));
}
const newspapers = {
  id: "zeitungen", name: "Deutsches Zeitungsportal", about: "Historische Zeitungen im Volltext", link: (p) => "https://www.deutsche-digitale-bibliothek.de/search/newspaper?query=" + encodeURIComponent('"' + fullName(p) + '"'),
  async search(person, options) { const q = '"' + (clean(person.firstName) ? fullName(person) : surnames(person)[0]) + '"', d = await searchPress(q, { rows: 25, signal: options?.signal }); return { total: d.total, hits: pressHits(d.pages, person, q), notice: d.total > 25 ? "Mehr davon, mit Verlauf und Ortsfilter, unter Recherche, Zeitungen." : "" }; }
};

export function parseMuseum(data, person, source, host, now = new Date()) {
  return (Array.isArray(data) ? data : []).map((o) => find(source, person, now, { id: host.split(".")[0] + o.objekt_id, type: "object", title: clean(String(o.objekt_name || "").replace(/<[^>]+>/g, "")), institution: clean(o.institution_name), reference: clean(o.objekt_inventarnr), url: "https://" + host + "/object/" + o.objekt_id, thumb: o.image ? "https://" + host + "/" + o.image : "" }));
}
const museum = {
  id: "museumdigital", name: "museum-digital", about: "Objekte aus Museen, Schwerpunkt Sachsen-Anhalt", link: (p) => "https://global.museum-digital.org/objects?s=" + encodeURIComponent(fullName(p)),
  async search(person, options) {
    const hosts = ["st.museum-digital.de", "global.museum-digital.org"], parts = await Promise.all(hosts.map(async (h) => { const d = await vaultJson("https://" + h + "/json/objects?s=" + encodeURIComponent('"' + pressPhrase(fullName(person)) + '"'), options).catch((error) => { if (/HTTP 404/.test(error.message)) return []; throw error; }); return [Number(d?.[0]?.total) || 0, parseMuseum(d, person, this, h)]; })), seen = new Set();
    const hits = parts.flatMap((p) => p[1]).filter((h) => { const k = h.title + h.archive.reference; return !seen.has(k) && seen.add(k); }); return { total: Math.max(hits.length, parts[1][0]), hits };
  }
};

/* ThULB Jena: digitalisierte Handschriften, Nachlässe, Flurkarten und Drucke. */
export function parseThulb(d, person, source, now = new Date()) {
  const first = (v) => clean([].concat(v ?? "")[0]);
  return { total: d.response?.numFound || 0, hits: (d.response?.docs || []).map((x) => {
    const shelf = first(x.shelfmark), titles = [].concat(x.title || []).map(clean).filter((t) => t && t !== shelf), date = [].concat(x.date || []).find((v) => !/T00:00/.test(v)) || "";
    return find(source, person, now, { id: x.id, type: "archive", title: titles[0] || first(x.search_result_link_text) || shelf || x.id, date, details: [[x.facetObjectType, ...[].concat(x.area || [])].filter(Boolean).join(", "), titles.slice(1, 3).join("; ")], institution: "Thüringer Universitäts- und Landesbibliothek Jena", reference: shelf || x.id, url: "https://collections.thulb.uni-jena.de/receive/" + x.id });
  }) };
}
const thulbCollections = {
  id: "thulbsammlungen", name: "Collections@UrMEL", about: "ThULB Jena: Handschriften, Nachlässe, alte Drucke", link: (p) => "https://collections.thulb.uni-jena.de/servlets/solr/select?q=" + encodeURIComponent('"' + pressPhrase(fullName(p)) + '"'),
  async search(person, options) { return parseThulb(await vaultJson("https://collections.thulb.uni-jena.de/servlets/solr/select?" + new URLSearchParams({ q: '"' + pressPhrase(fullName(person)) + '"', wt: "json", rows: "40" }), options), person, this); }
};

/* Open Archives: Personenstand niederländischer Archive und Kartei der NSDAP nach Namen und Ort. */
const dutch = { "Lidmaatschap NSDAP": "Mitgliedschaft in der NSDAP", "NSDAP-ledenkartotheek": "NSDAP-Mitgliederkartei", Geboorte: "Geburt", Overlijden: "Tod", Huwelijk: "Heirat", Doop: "Taufe", Begraven: "Begräbnis", Registratie: "Eintrag", Bevolkingsregister: "Einwohnerregister", Geregistreerde: "eingetragen", Overledene: "verstorben", Kind: "Kind", Bruid: "Braut", Bruidegom: "Bräutigam", Vader: "Vater", Moeder: "Mutter", Getuige: "Zeuge" };
const german = (v) => dutch[v] || clean(v);
export function parseOpenArch(d, person, source, now = new Date()) {
  const r = d.response || {};
  return { total: r.number_found || 0, hits: (r.docs || []).map((x) => { const e = x.eventdate || {}, date = [e.year, e.month, e.day].filter(Boolean).map((v, i) => String(v).padStart(i ? 2 : 4, "0")).join("-"), c = /Geboorte|Doop/.test(x.eventtype || "") ? compareYears(person, date) : { pro: [], contra: [] }; return find(source, person, now, { id: x.archive_code + ":" + x.identifier + x.pid, title: clean(x.personname), date, details: [[german(x.eventtype), [].concat(x.eventplace || []).join(", "), german(x.relationtype) !== "eingetragen" && german(x.relationtype)].filter(Boolean).join(", ")], institution: clean(x.archive_org || x.archive), collection: german(x.sourcetype), reference: "Open Archives " + x.archive_code + ":" + String(x.identifier).slice(0, 8), url: x.url, pro: c.pro, contra: c.contra }); }) };
}
const openArch = {
  id: "openarch", name: "Open Archives", about: "Personenstand aus den Niederlanden, NSDAP-Kartei mit Ortsangabe", link: (p) => "https://www.openarchieven.nl/search.php?lang=de&name=" + encodeURIComponent(fullName(p)),
  async search(person, options) { return parseOpenArch(await vaultJson("https://api.openarch.nl/1.0/records/search.json?number_show=50&name=" + encodeURIComponent(fullName(person)) + (clean(person.residence) ? "&eventplace=" + encodeURIComponent(clean(person.residence)) : ""), options), person, this); }
};

/* Deutsche Biographie: Index von rund 1,3 Millionen Personen mit den Projekten, die sie führen. */
export function parseBiographie(d, person, source, now = new Date()) {
  const skip = /^(NDB\/ADB\/Index|Literaturnachweis|Werknachweis)/;
  return { total: d.response?.numFound || 0, hits: (d.response?.docs || []).map((x) => {
    const life = clean(x.r_flr).replace(/^(Lebensdaten|Wirkungsdaten)\s*/, "").replace(/\s+[–-]\s+/, "–"), c = /Wirkungsdaten/.test(x.r_flr || "") ? { pro: [], contra: [] } : compareYears(person, life), projects = [].concat(x.f_pids || []).filter((p) => !skip.test(p));
    return find(source, person, now, { id: x.id, type: "object", title: x.defnam, date: life, details: [clean([].concat(x.r_leb || [])[0]), projects.length ? "Verzeichnet in: " + projects.slice(0, 9).join("; ") + (projects.length > 9 ? " und " + (projects.length - 9) + " weiteren" : "") : ""], institution: "Deutsche Biographie", reference: x.defgnd ? "GND " + x.defgnd : x.id, url: "https://www.deutsche-biographie.de/" + x.id + ".html", pro: c.pro, contra: c.contra });
  }) };
}
const biographie = {
  id: "deutschebiographie", name: "Deutsche Biographie", about: "Personenindex über mehr als hundert Projekte", link: (p) => "https://www.deutsche-biographie.de/search?name=" + encodeURIComponent(fullName(p)),
  async search(person, options) { const word = (v) => clean(v).replace(/["\\]/g, " "), last = surnames(person).map((n) => 'r_nam:"' + word(n) + '"').join(" OR "), first = word(person.firstName).split(" ")[0]; return parseBiographie(await vaultJson("https://data.deutsche-biographie.de/beta/solr-open/?" + new URLSearchParams({ wt: "json", rows: "25", fl: "id,defgnd,defnam,r_flr,r_leb,f_pids", q: "(" + last + ")" + (first ? " AND r_nam:" + '"' + first + '"' : "") }), options), person, this); }
};

/* PMB: Personen der Wiener Moderne und ihrer Briefpartner. */
export function parsePmb(d, person, source, now = new Date()) {
  return { total: d.count || 0, hits: (d.results || []).map((x) => { const c = compareYears(person, x.start_date, x.end_date); return find(source, person, now, { id: String(x.id), type: "object", title: clean([x.first_name, x.name].filter(Boolean).join(" ")), date: c.life, details: [[].concat(x.profession || []).map((p) => p.label).filter(Boolean).slice(0, 4).join(", "), [].concat(x.collection || []).map((p) => p.label).filter(Boolean).slice(0, 5).join("; ")], institution: "PMB, Personen der Moderne Basis", reference: "PMB " + x.id, url: "https://pmb.acdh.oeaw.ac.at/entity/" + x.id + "/", pro: c.pro, contra: c.contra }); }) };
}
const pmb = {
  id: "pmb", name: "PMB", about: "Personen der Moderne, Wien um 1900", link: () => "https://pmb.acdh.oeaw.ac.at/",
  async search(person, options) { return parsePmb(await vaultJson("https://pmb.acdh.oeaw.ac.at/apis/api/entities/person/?format=json&name=" + encodeURIComponent(surnames(person)[0] || "") + (person.firstName ? "&first_name=" + encodeURIComponent(clean(person.firstName)) : ""), options), person, this); }
};

export const archiveSources = [
  ddb("archivportal", "Archivportal-D", "Landes-, Staats-, Kommunalarchive, Bundesarchiv", "sector_fct:sec_01", "https://www.archivportal-d.de/objekte?query="),
  kalliope, newspapers, a3340, germaniaSacra, factgrid, ehri, wikidata, wikisource,
  ddb("ddb", "Deutsche Digitale Bibliothek", "Bibliotheken, Museen, Mediatheken", "-sector_fct:sec_01", "https://www.deutsche-digitale-bibliothek.de/searchresults?query="),
  museum, thulbCollections, biographie, openArch, pmb, europeana, nara
];

export const archiveGroups = ["Akten, Briefe und Handschriften", "Lexika und Personenindizes", "NS-Zeit", "Zeitungen, Museen und Bilder"];
const archiveHome = { kalliope: 0, archivportal: 0, thulbsammlungen: 0, germaniasacra: 1, factgrid: 1, wikidata: 1, wikisource: 1, deutschebiographie: 1, pmb: 1, a3340: 2, openarch: 2, ehri: 2, nara: 2 };
export const archiveGroupOf = (a) => archiveGroups[archiveHome[a.id] ?? 3];
export const archiveSpaces = [
  { id: "alles", name: "Alles", hint: "Alle Bestände", has: () => true },
  { id: "archive", name: "Archive und Briefe", hint: "Akten, Nachlässe, Briefe", has: (a) => a.group === archiveGroups[0] },
  { id: "wer", name: "Wer war das?", hint: "Lebensdaten und Nachweise, um eine Person zu bestimmen", has: (a) => a.group === archiveGroups[1] || a.id === "kalliope" },
  { id: "ns", name: "NS-Zeit", hint: "Mitgliederkartei, Verfolgung, amerikanische Beuteakten", has: (a) => a.group === archiveGroups[2] || a.id === "wikidata" },
  { id: "bilder", name: "Presse und Bilder", hint: "Zeitungen, Museen, Fotos", has: (a) => a.group === archiveGroups[3] }
];

const e = encodeURIComponent;
const last = (p) => surnames(p)[0] ?? "";
/** Ohne offene Schnittstelle: nur verlinkt, nichts wird dort ausgelesen. */
export const linkedArchives = [
  { group: "Verfolgung und Krieg", id: "arolsen", name: "Arolsen Archives", about: "NS-Verfolgung, Zwangsarbeit, Displaced Persons", link: (p) => "https://collections.arolsen-archives.org/en/search?s=" + e(fullName(p)), filled: true },
  { id: "yadvashem", name: "Yad Vashem", about: "Namen der Holocaustopfer, Gedenkblätter", link: (p) => "https://collections.yadvashem.org/en/names/search-results?q=" + e(fullName(p)), filled: true },
  { id: "gedenkbuch", name: "Gedenkbuch des Bundesarchivs", about: "Opfer der Judenverfolgung 1933–1945", link: () => "https://apps.bundesarchiv.de/gedenkbuch/directory" },
  { id: "invenio", name: "invenio (Bundesarchiv)", about: "Recherchesystem des Bundesarchivs", link: () => "https://invenio.bundesarchiv.de/invenio/" },
  { id: "volksbund", name: "Volksbund Gräbersuche", about: "Kriegstote beider Weltkriege", link: () => "https://www.volksbund.de/erinnern-gedenken/graebersuche-online" },
  { id: "mapping", name: "Mapping the Lives", about: "Verfolgte in der Volkszählung 1939", link: () => "https://www.mappingthelives.org/" },
  { id: "ushmm", name: "USHMM", about: "Datenbank der Überlebenden und Opfer", link: () => "https://www.ushmm.org/remember/resources-holocaust-survivors-victims/database-of-holocaust-survivor-and-victim-names" },
  { id: "joods", name: "Joods Monument", about: "Verfolgte aus den Niederlanden", link: (p) => "https://www.joodsmonument.nl/en/search?q=" + e(fullName(p)), filled: true },
  { id: "stolperberlin", name: "Stolpersteine Berlin", about: "Biografien", link: (p) => "https://www.stolpersteine-berlin.de/de/stolpersteine-finden?name=" + e(last(p)) + "&street=&district=All", filled: true },
  { id: "stolperhamburg", name: "Stolpersteine Hamburg", about: "Biografien", link: (p) => "https://stolpersteine-hamburg.de/suchergebnisse?search=" + e(last(p)), filled: true },
  { id: "doew", name: "DÖW Wien", about: "Österreichische Opfer der NS-Verfolgung", link: () => "https://www.doew.at/personensuche" },
  { id: "verlustlisten", name: "Verlustlisten 1914 bis 1919", about: "Gefallene, Verwundete und Vermisste", link: () => "https://des.genealogy.net/eingabe-verlustlisten/search" },
  { group: "Biografien", id: "saebi", name: "Sächsische Biografie", about: "Personen der sächsischen Geschichte, auch Naumburg-Zeitz", link: () => "https://saebi.isgv.de/" },
  { id: "halensis", name: "Catalogus Professorum Halensis", about: "Lehrende in Halle und Wittenberg", link: () => "https://www.catalogus-professorum-halensis.de/" },
  { id: "lagis", name: "LAGIS Hessen", about: "Hessische Biografie", link: () => "https://www.lagis-hessen.de/" },
  { id: "hls", name: "Historisches Lexikon der Schweiz", about: "Personen und Familien", link: (p) => "https://hls-dhs-dss.ch/de/search/?text=" + e(fullName(p)), filled: true },
  { id: "cerl", name: "CERL Thesaurus", about: "Drucker, Verleger und Besitzer vor 1850", link: (p) => "https://data.cerl.org/thesaurus/_search?query=" + e(fullName(p)), filled: true },
  { id: "inschriften", name: "Deutsche Inschriften Online", about: "Grabmäler, Glocken und Bauinschriften bis 1650, auch Naumburg", link: () => "https://www.inschriften.net/" },
  { id: "hsp", name: "Handschriftenportal", about: "Mittelalterliche Handschriften, Schreiber und Vorbesitzer", link: (p) => "https://handschriftenportal.de/search?q=" + e(fullName(p)), filled: true },
  { group: "Archive in der Region", id: "lasa", name: "Landesarchiv Sachsen-Anhalt", about: "Merseburg, Magdeburg, Wernigerode, Dessau", link: () => "https://recherche.landesarchiv.sachsen-anhalt.de/" },
  { id: "archthueringen", name: "Archivportal Thüringen", about: "Staats-, Kommunal- und Kirchenarchive", link: () => "https://www.archive-in-thueringen.de/" },
  { id: "sachsen", name: "Sächsisches Staatsarchiv", about: "Dresden, Leipzig, Chemnitz", link: () => "https://www.archiv.sachsen.de/" },
  { id: "arcinsys", name: "Arcinsys", about: "Niedersachsen, Hessen, Schleswig-Holstein, Bremen", link: () => "https://www.arcinsys.de/" },
  { id: "tna", name: "The National Archives", about: "Großbritannien, Kew", link: (p) => "https://discovery.nationalarchives.gov.uk/results/r?_q=" + e(fullName(p)), filled: true },
  { group: "Familie und Zeitungen", id: "familysearch", name: "FamilySearch", about: "Kirchenbücher und Standesamt, mit Anmeldung", link: (p) => "https://www.familysearch.org/search/record/results?q.givenName=" + e(p.firstName) + "&q.surname=" + e(last(p)) + (p.birthYear ? "&q.birthLikeDate.from=" + (p.birthYear - 2) + "&q.birthLikeDate.to=" + (Number(p.birthYear) + 2) : ""), filled: true },
  { id: "archion", name: "Archion", about: "Evangelische Kirchenbücher, kostenpflichtig", link: () => "https://www.archion.de/" },
  { id: "matricula", name: "Matricula", about: "Katholische Kirchenbücher", link: () => "https://data.matricula-online.eu/" },
  { id: "gedbas", name: "GEDBAS", about: "Stammbäume anderer Forschender", link: () => "https://gedbas.genealogy.net/" },
  { id: "anno", name: "ANNO", about: "Zeitungen der Österreichischen Nationalbibliothek", link: (p) => "https://anno.onb.ac.at/anno-suche#searchMode=simple&query=" + e('"' + fullName(p) + '"'), filled: true }
];

const personLines = (p) => [
  "Name: " + (fullName(p) || "[Vorname Nachname]"), "Geburtsname: " + (p.birthName || "[falls abweichend]"), "Weitere Schreibweisen: " + ((p.variants || []).join(", ") || "[falls bekannt]"),
  "Geburtsdatum: " + (p.birthDate ? p.birthDate.split("-").reverse().join(".") : p.birthYear ? "ca. " + p.birthYear : "[TT.MM.JJJJ oder Jahr]"),
  "Geburtsort: " + (p.birthPlace || "[Ort]"), "Letzter bekannter Wohnort: " + (p.residence || "[Ort, ggf. Adresse]")
].join("\n");
const regards = "\n\nMit freundlichen Grüßen\n[Ihr Name]\n[Anschrift]\n[E-Mail]";
const bund = "https://www.bundesarchiv.de/im-archiv-recherchieren/archivgut-recherchieren/personen-und-familienforschung/";

/** Briefvorlagen aus archive-tracer, ergänzt um den Antrag auf Schutzfristverkürzung. */
export const requestLetters = [
  { id: "arolsen", title: "Arolsen Archives", url: "https://arolsen-archives.org/en/search-explore", body: (p, q) => "Sehr geehrte Damen und Herren,\n\nich suche Informationen über folgende Person, die während der Zeit des Nationalsozialismus verfolgt wurde:\n\n" + personLines(p) + "\n\nBekannt ist mir bisher: [z. B. Deportation, Lager, Zwangsarbeit, Emigration].\n\n" + purpose(q) + " Ich bitte um Auskunft und, falls vorhanden, um Kopien der Dokumente." + regards },
  { id: "bundesarchiv", title: "Bundesarchiv", url: bund, body: (p, q) => "Sehr geehrte Damen und Herren,\n\n" + purpose(q) + " Ich bitte um Auskunft, ob im Bundesarchiv Unterlagen zu folgender Person vorhanden sind:\n\n" + personLines(p) + "\n\nBereits gefundene Hinweise: [Signaturen aus invenio oder Archivportal-D].\n\nDen unterschriebenen Benutzungsantrag füge ich bei." + regards },
  { id: "wast", title: "Bundesarchiv, ehem. WASt (Wehrmacht)", url: bund, body: (p, q) => "Sehr geehrte Damen und Herren,\n\nich bitte um Auskunft aus den Unterlagen der ehemaligen Deutschen Dienststelle (WASt) zu folgender Person:\n\n" + personLines(p) + "\n\nBekannte Angaben zum Militärdienst: [Einheit, Feldpostnummer, Dienstgrad, Ort und Datum von Tod oder Vermisstsein].\n\n" + purpose(q) + regards },
  { id: "schutzfrist", title: "Schutzfristverkürzung", url: "", body: (p, q) => "Sehr geehrte Damen und Herren,\n\nhiermit beantrage ich die Verkürzung der Schutzfrist für folgende Archivalien:\n\n[Archiv, Bestand, Signatur, Titel, Laufzeit]\n\nBetroffene Person:\n" + personLines(p) + "\n\n" + purpose(q) + " Die Unterlagen sind dafür notwendig, weil [Begründung]. Schutzwürdige Belange wahre ich durch [z. B. Anonymisierung Dritter].\n\nBetreuung der Arbeit: [Name, Einrichtung]" + regards },
  { id: "yadvashem", title: "Yad Vashem, Gedenkblatt", url: "https://collections.yadvashem.org/en/names", body: (p) => "Angaben für das Gedenkblatt (Page of Testimony):\n\n" + personLines(p) + "\nBeruf: [falls bekannt]\nEhepartner/in: [falls bekannt]\nWohnorte vor und während des Krieges: [Orte]\nUmstände und Ort des Todes: [soweit bekannt, mit Quelle]\n\nAusfüllende Person: [Name, Anschrift, Beziehung zur Person]" }
];
function purpose(question) {
  return question ? "Die Anfrage gehört zu einer wissenschaftlichen Arbeit mit der Frage: „" + clean(question) + "“" : "Die Anfrage gehört zu einer [wissenschaftlichen / familiengeschichtlichen] Recherche.";
}
