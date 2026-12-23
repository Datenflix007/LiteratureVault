// Personensuche in Archiven. Adapter aus archive-tracer, Abruf über den lokalen
// Server statt über einen eigenen Cloudflare-Proxy.
import { vaultFetch, vaultJson } from "./net.js";
import { clean, describePerson, fullName, surnames } from "./names.js";
import { MANIFEST_URL, COLLECTIONS, catalogUrl, parseManifest, parseRoll, rollUrl, searchFrames, selectRolls } from "./nsdap.js";

const NARA = "National Archives and Records Administration (NARA)";
const short = (text, n = 240) => (text && text.length > n ? text.slice(0, n - 1) + "…" : text || "");

/** Einheitlicher Fund: gleiche Form wie ein Eintrag im Handapparat. */
function find(source, person, now, fields) {
  return {
    id: source.id + ":" + fields.id, kind: "source", type: fields.type || "archive", title: fields.title || "(ohne Titel)", authors: [], date: fields.date || "", year: (/\d{4}/.exec(fields.date || "") || [""])[0],
    details: (fields.details || []).filter(Boolean), url: fields.url || "", pro: fields.pro || [], contra: fields.contra || [],
    archive: { institution: fields.institution || "", collection: fields.collection || "", reference: fields.reference || "" },
    provenance: { sourceId: source.id, sourceName: source.name, retrievedAt: now.toISOString(), query: describePerson(person) },
    person: fullName(person), linkOnly: Boolean(fields.linkOnly), following: fields.following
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

export const archiveSources = [
  ddb("archivportal", "Archivportal-D", "Landes-, Staats-, Kommunalarchive, Bundesarchiv", "sector_fct:sec_01", "https://www.archivportal-d.de/objekte?query="),
  a3340, ehri, wikidata,
  ddb("ddb", "Deutsche Digitale Bibliothek", "Bibliotheken, Museen, Mediatheken", "-sector_fct:sec_01", "https://www.deutsche-digitale-bibliothek.de/searchresults?query="),
  europeana, nara
];

const e = encodeURIComponent;
const last = (p) => surnames(p)[0] ?? "";
/** Ohne offene Schnittstelle: nur verlinkt, nichts wird dort ausgelesen. */
export const linkedArchives = [
  { id: "arolsen", name: "Arolsen Archives", about: "NS-Verfolgung, Zwangsarbeit, Displaced Persons", link: (p) => "https://collections.arolsen-archives.org/en/search?s=" + e(fullName(p)), filled: true },
  { id: "yadvashem", name: "Yad Vashem", about: "Namen der Holocaustopfer, Gedenkblätter", link: (p) => "https://collections.yadvashem.org/en/names/search-results?q=" + e(fullName(p)), filled: true },
  { id: "gedenkbuch", name: "Gedenkbuch des Bundesarchivs", about: "Opfer der Judenverfolgung 1933–1945", link: () => "https://apps.bundesarchiv.de/gedenkbuch/directory" },
  { id: "invenio", name: "invenio (Bundesarchiv)", about: "Recherchesystem des Bundesarchivs", link: () => "https://invenio.bundesarchiv.de/invenio/" },
  { id: "volksbund", name: "Volksbund Gräbersuche", about: "Kriegstote beider Weltkriege", link: () => "https://www.volksbund.de/erinnern-gedenken/graebersuche-online" },
  { id: "mapping", name: "Mapping the Lives", about: "Verfolgte in der Volkszählung 1939", link: () => "https://www.mappingthelives.org/" },
  { id: "ushmm", name: "USHMM", about: "Datenbank der Überlebenden und Opfer", link: () => "https://www.ushmm.org/remember/resources-holocaust-survivors-victims/database-of-holocaust-survivor-and-victim-names" },
  { id: "joods", name: "Joods Monument", about: "Verfolgte aus den Niederlanden", link: (p) => "https://www.joodsmonument.nl/en/search?q=" + e(fullName(p)), filled: true },
  { id: "stolperberlin", name: "Stolpersteine Berlin", about: "Biografien", link: (p) => "https://www.stolpersteine-berlin.de/de/stolpersteine-finden?name=" + e(last(p)) + "&street=&district=All", filled: true },
  { id: "stolperhamburg", name: "Stolpersteine Hamburg", about: "Biografien", link: (p) => "https://stolpersteine-hamburg.de/suchergebnisse?search=" + e(last(p)), filled: true }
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
