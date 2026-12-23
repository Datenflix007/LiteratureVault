// Archivalien, Handschriften und Bilder zu einem Thema oder Ort.
import { $, count, esc, fail, href, icon } from "./ui.js";
import { vaultFetch, vaultJson } from "./net.js";
import { clean, emptyPerson } from "./names.js";
import { archiveSources, find, kalliopeHits, parseDdb, parseEhri, parseMuseum, parseOpenArch, parseThulb } from "./archives.js";
import { kalliopeUrl, parseKalliope } from "./people.js";
import { terms } from "./papers.js";
import { loadMaterial } from "./store.js";
import { indexMaterial } from "./smart.js";
import { originLine, take } from "./material.js";

const E = encodeURIComponent, list = (v) => (v === undefined || v === null ? [] : [].concat(v)), topic = (q) => ({ ...emptyPerson(), lastName: q });
const text = (v) => clean(String(v ?? "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&nbsp;/g, " "));
/** Alle Wörter müssen vorkommen, für Solr geschrieben. */
export const solrWords = (q) => terms(q).map((t) => (t.not ? "-" : "+") + (/^[\p{L}\d]+\*?$/u.test(t.text) ? t.text : '"' + t.text.replace(/\*/g, "") + '"')).join(" ");
const plain = (q) => terms(q).filter((t) => !t.not).map((t) => t.text).join(" ");
const drop = (items) => items.map((h) => ({ ...h, person: "", pro: [], contra: [] }));

const ddb = (id, name, about, filter, link, rows = 40) => ({ id, name, about, link: (q) => link + E(q), more: true, async search(q, { start = 0, ...options } = {}) {
  const d = parseDdb(await vaultJson("https://api.deutsche-digitale-bibliothek.de/2/search/index/search/select?" + new URLSearchParams({ q: solrWords(q), fq: filter, rows: String(rows), start: String(start), fl: "id,label,provider,apd_reference_number,apd_context,apd_document_type,begin_time,end_time,description" }), options), topic(q), this); return { total: d.total, hits: d.hits };
} });

export function parseRiksarkivet(d, source, now = new Date()) {
  return { total: d.totalHits || 0, hits: list(d.items || d.records).map((x) => { const m = x.metadata || {}; return find(source, topic(""), now, { id: x.id, title: text(x.caption), date: m.date || "", details: [list(m.hierarchy).map((h) => h.caption).join(", "), text(m.note).slice(0, 240)], institution: list(m.archivalInstitution)[0]?.caption || "Riksarkivet", reference: m.referenceCode || "", url: x._links?.html || "https://sok.riksarkivet.se/" }); }) };
}
export function parseCommons(d, source, now = new Date()) {
  const pages = Object.values(d.query?.pages || {}).sort((a, b) => a.index - b.index);
  return { total: pages.length, hits: pages.map((p) => { const i = p.imageinfo?.[0] || {}, x = i.extmetadata || {}, get = (k) => text(x[k]?.value); return find(source, topic(""), now, { id: String(p.pageid), type: "object", title: clean(p.title.replace(/^File:/, "").replace(/\.\w{3,4}$/, "").replace(/_/g, " ")), date: (/\d{4}(?:-\d\d-\d\d)?/.exec(get("DateTimeOriginal")) || [""])[0], details: [get("ImageDescription").slice(0, 220), [get("Artist").slice(0, 80), get("LicenseShortName")].filter(Boolean).join(", ")], institution: "Wikimedia Commons", reference: p.title, url: i.descriptionurl, thumb: i.thumburl }); }) };
}
export function parseArachne(d, source, now = new Date()) {
  return { total: d.size || 0, hits: list(d.entities).map((x) => find(source, topic(""), now, { id: String(x.entityId), type: "object", title: text(x.title), details: [text(x.subtitle), x.type], institution: "iDAI.objects Arachne", reference: String(x.entityId), url: "https://arachne.dainst.org/entity/" + x.entityId })) };
}
export function parseVam(d, source, now = new Date()) {
  return { total: d.info?.record_count || 0, hits: list(d.records).map((x) => find(source, topic(""), now, { id: x.systemNumber, type: "object", title: x._primaryTitle || x.objectType, date: x._primaryDate || "", details: [[x.objectType, x._primaryMaker?.name, x._primaryPlace].filter(Boolean).join(", ")], institution: "Victoria and Albert Museum", reference: x.accessionNumber, url: "https://collections.vam.ac.uk/item/" + x.systemNumber + "/", thumb: x._images?._primary_thumbnail })) };
}

export const topicSources = [
  ddb("archivportal", "Archivportal-D", "Akten, Karten und Urkunden deutscher Archive", "sector_fct:sec_01", "https://www.archivportal-d.de/objekte?query="),
  { id: "kalliope", name: "Kalliope", about: "Briefe und Nachlässe", link: (q) => "https://kalliope-verbund.info/de/query?q=" + E(q), more: true, async search(q, { start = 0, ...options } = {}) { const words = plain(q).split(" "), d = parseKalliope(await vaultFetch(kalliopeUrl(words.length > 1 && !/["-]/.test(q) ? words.join(" and ") : '"' + plain(q) + '"', 40, start + 1), options)); return { total: d.total, hits: kalliopeHits(d, topic(""), this) }; } },
  { id: "thulbsammlungen", name: "Collections@UrMEL", about: "ThULB Jena: Handschriften, Nachlässe, Flurkarten, alte Drucke", link: (q) => "https://collections.thulb.uni-jena.de/servlets/solr/select?q=" + E(q), more: true, async search(q, { start = 0, ...options } = {}) { return parseThulb(await vaultJson("https://collections.thulb.uni-jena.de/servlets/solr/select?" + new URLSearchParams({ q: solrWords(q), wt: "json", rows: "40", start: String(start) }), options), topic(""), this); } },
  { id: "museumdigital", name: "museum-digital", about: "Objekte aus Museen, auch Naumburg und Neuenburg", link: (q) => "https://global.museum-digital.org/objects?s=" + E(q), async search(q, options) {
    const hosts = ["st.museum-digital.de", "global.museum-digital.org"], parts = await Promise.all(hosts.map(async (h) => { const d = await vaultJson("https://" + h + "/json/objects?s=" + E(plain(q)), options).catch((error) => { if (/HTTP 404/.test(error.message)) return []; throw error; }); return [Number(d?.[0]?.total) || 0, parseMuseum(d, topic(""), this, h)]; })), seen = new Set();
    const hits = parts.flatMap((p) => p[1]).filter((h) => { const k = h.title + h.archive.reference; return !seen.has(k) && seen.add(k); }); return { total: Math.max(hits.length, parts[0][0], parts[1][0]), hits };
  } },
  ddb("ddb", "Deutsche Digitale Bibliothek", "Bilder, Denkmäler, Museumsstücke", "-sector_fct:sec_01", "https://www.deutsche-digitale-bibliothek.de/searchresults?query="),
  { id: "commons", name: "Wikimedia Commons", about: "Fotos, Pläne und Porträts mit Lizenz", link: (q) => "https://commons.wikimedia.org/w/index.php?ns6=1&search=" + E(q), async search(q, options) { const d = await vaultJson("https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=" + E(q) + "&gsrlimit=24&prop=imageinfo&iiprop=url%7Cextmetadata&iiurlwidth=240&iiextmetadatafilter=ImageDescription%7CArtist%7CDateTimeOriginal%7CLicenseShortName&format=json", options); if (d.error) throw new Error(/busy/.test(d.error.code) ? "Die Suche von Commons ist gerade überlastet. Später noch einmal versuchen." : d.error.info); return parseCommons(d, this); } },
  { id: "ehri", name: "EHRI-Portal", about: "Archivbestände zur Verfolgung im Nationalsozialismus", link: (q) => "https://portal.ehri-project.eu/search?q=" + E(q), async search(q, options) { return parseEhri(await vaultJson("https://portal.ehri-project.eu/api/v1/search?type=DocumentaryUnit&q=" + E(plain(q)), options), topic("")); } },
  { id: "openarch", name: "Personen am Ort", about: "Open Archives nach Ortsnamen, viel aus der NSDAP-Kartei", link: (q) => "https://www.openarchieven.nl/search.php?lang=de&name=*&eventplace=" + E(q), more: true, async search(q, { start = 0, ...options } = {}) { const place = plain(q); if (/\s/.test(place.replace(/\s*\(.*$/, "")) && !/^Bad /.test(place)) return { total: 0, hits: [] }; return parseOpenArch(await vaultJson("https://api.openarch.nl/1.0/records/search.json?name=*&eventplace=" + E(place) + "&number_show=50&start=" + start, options), topic(""), this); } },
  { id: "riksarkivet", name: "Schwedisches Reichsarchiv", about: "Kriegsarchiv mit deutschen Stadt- und Festungsplänen", link: (q) => "https://sok.riksarkivet.se/?Sokord=" + E(q), more: true, async search(q, { start = 0, ...options } = {}) { return parseRiksarkivet(await vaultJson("https://data.riksarkivet.se/api/records?text=" + E(plain(q)) + "&max=40&offset=" + start, options), this); } },
  { id: "arachne", name: "Arachne", about: "Archäologische Objekte, Bauwerke und Fotos", link: (q) => "https://arachne.dainst.org/search?q=" + E(q), more: true, async search(q, { start = 0, ...options } = {}) { return parseArachne(await vaultJson("https://arachne.dainst.org/data/search?limit=30&offset=" + start + "&q=" + E(plain(q)), options), this); } },
  { id: "vam", name: "Victoria and Albert Museum", about: "Kunstgewerbe, Fotos und Entwürfe", link: (q) => "https://collections.vam.ac.uk/search/?q=" + E(q), async search(q, options) { return parseVam(await vaultJson("https://api.vam.ac.uk/v2/objects/search?page_size=30&q=" + E('"' + plain(q) + '"'), options), this); } },
  ...archiveSources.filter((a) => ["nara", "europeana"].includes(a.id)).map((a) => ({ ...a, link: (q) => a.link(topic(q)), search: (q, options) => a.search(topic(plain(q)), options) }))
];

const memory = new Map();
export function topicView(root, context, preset) {
  const { projectId } = context, key = projectId || "-";
  if (!memory.has(key)) memory.set(key, { q: "", runs: null, abort: null });
  const s = memory.get(key); if (preset) Object.assign(s, { q: preset, runs: null });
  root.innerHTML = '<form class="search-form"><div class="search-line">' + icon("search") + '<input name="q" type="search" value="' + esc(s.q) + '" placeholder="Ort, Thema oder Bauwerk" aria-label="Archivalien und Bilder suchen" autocomplete="off" required><button class="btn" type="submit">Suchen</button></div></form><div class="results" aria-live="polite"></div>';
  const form = $("form", root), out = $(".results", root);
  const draw = context.redraw = () => {
    if (!s.runs) { out.innerHTML = '<p class="soft">Fragt ' + topicSources.length + " Archive, Sammlungen und Museen zugleich, von Akten und Briefen über Flurkarten bis zu Fotos. Mehrere Wörter müssen zusammen vorkommen.</p>"; return; }
    const shown = s.runs.filter((r) => r.hits.length || r.state === "läuft" || r.state === "fehler"), empty = s.runs.filter((r) => r.state === "fertig" && !r.hits.length), locked = s.runs.filter((r) => r.state === "schlüssel");
    out.innerHTML = shown.map((r) => {
      const n = r.open ? r.hits : r.hits.slice(0, r.hits.some((h) => h.thumb) ? 8 : 5), pictures = n.some((h) => h.thumb);
      return '<section class="source" data-source="' + r.source.id + '"><header><h2>' + esc(r.source.name) + "</h2><span>" + (r.state === "läuft" ? "" : r.state === "fehler" ? "nicht erreicht" : r.total > r.hits.length ? r.hits.length + " von " + r.total.toLocaleString("de-DE") : count(r.hits.length, "Treffer", "Treffer")) + '</span><a class="link" target="_blank" rel="noreferrer" href="' + href(r.source.link(s.q)) + '">Dort öffnen</a></header>' +
        (r.state === "läuft" ? '<p class="working" role="status"><span></span>' + esc(r.source.about) + "</p>" : r.state === "fehler" ? '<p class="soft">' + esc(r.message) + "</p>" : "") + '<div class="' + (pictures ? "picture-grid" : "") + '">' +
        n.map((h) => { const known = context.known(h), more = known ? '<span class="flag used">liegt bereit</span>' : '<button type="button" class="btn small" data-take>Übernehmen</button>'; return pictures ? '<article class="picture" data-id="' + esc(h.id) + '"><a target="_blank" rel="noreferrer" href="' + href(h.url) + '">' + (h.thumb ? '<img loading="lazy" referrerpolicy="no-referrer" src="' + href(h.thumb) + '" alt="">' : '<span class="no-image">ohne Bild</span>') + "<strong>" + esc(h.title) + "</strong></a><small>" + esc([h.type === "object" && h.archive.institution, h.date].filter(Boolean).join(", ")) + "</small>" + more + "</article>" : '<article class="hit source" data-id="' + esc(h.id) + '"><div class="hit-main"><a class="work-link" target="_blank" rel="noreferrer" href="' + href(h.url) + '">' + esc(h.title) + "</a><p>" + esc([originLine(h), h.date].filter(Boolean).join(", ")) + "</p>" + h.details.map((d) => '<p class="hit-detail">' + esc(d) + "</p>").join("") + '</div><div class="hit-actions">' + more + "</div></article>"; }).join("") + "</div>" +
        (r.hits.length > n.length ? '<button type="button" class="link" data-all>Alle ' + r.hits.length + " zeigen</button>" : r.source.more && r.state === "fertig" && r.total > r.hits.length && (r.open || r.hits.length <= n.length) ? '<button type="button" class="link" data-more>Weitere laden</button>' : "") + "</section>";
    }).join("") + (empty.length ? '<p class="soft">Ohne Treffer: ' + esc(empty.map((r) => r.source.name).join(", ")) + ".</p>" : "") + (locked.length ? '<p class="note-line">' + esc(locked.map((r) => r.source.name).join(" und ")) + (locked.length === 1 ? " braucht" : " brauchen") + ' einen kostenlosen API-Schlüssel. <button type="button" class="link" data-settings>Schlüssel eintragen</button></p>' : "");
  };
  const run = async () => {
    s.abort?.abort(); const abort = s.abort = new AbortController(); s.runs = topicSources.map((source) => ({ source, state: "läuft", hits: [], total: 0, message: "", open: false })); draw();
    const queue = [...s.runs];
    await Promise.all([0, 1, 2, 3].map(async () => { while (queue.length && !abort.signal.aborted) { const r = queue.shift(); try { const x = await r.source.search(s.q, { signal: abort.signal }); Object.assign(r, { state: "fertig", hits: drop(x.hits), total: x.total }); } catch (error) { if (abort.signal.aborted) return; Object.assign(r, { state: error.code === "missing-key" ? "schlüssel" : "fehler", message: error.message }); } if (!abort.signal.aborted && s.view === context) context.redraw(); else if (!abort.signal.aborted) s.view.redraw(); } }));
  };
  s.view = context; draw();
  form.onsubmit = (e) => { e.preventDefault(); s.q = clean(form.elements.q.value); if (s.q) run().catch(fail); };
  out.onclick = (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.matches("[data-settings]")) return document.dispatchEvent(new CustomEvent("vault:settings", { detail: "schluessel" }));
    const r = s.runs.find((x) => x.source.id === b.closest("[data-source]")?.dataset.source);
    if (b.matches("[data-all]")) { r.open = true; return draw(); }
    if (b.matches("[data-more]")) { b.disabled = true; b.textContent = "Lädt"; r.source.search(s.q, { start: r.hits.length }).then((x) => { const seen = new Set(r.hits.map((h) => h.id)), fresh = drop(x.hits).filter((h) => !seen.has(h.id)); r.hits.push(...fresh); if (!fresh.length) r.total = r.hits.length; r.open = true; draw(); }).catch((error) => { fail(error); draw(); }); return; }
    if (b.matches("[data-take]")) take(projectId, [r.hits.find((h) => h.id === b.closest("[data-id]").dataset.id)]).then(async () => { context.known = indexMaterial(await loadMaterial(projectId)); draw(); }).catch(fail);
  };
  if (preset) run().catch(fail);
}
