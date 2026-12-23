// Autorenregister historischer Zeitschriften (UB Heidelberg, ThULB).
// Portiert aus UBHeidelbergAuthorTracker.
import { vaultFetch, vaultJson, VaultError } from "./net.js";
import { clean, fold } from "./names.js";

const HEIDELBERG = "https://digi.ub.uni-heidelberg.de/diglit/";
const THULB = "https://zs.thulb.uni-jena.de";
export const knownJournals = [
  { id: "kunstwart", title: "Der Kunstwart", library: "heidelberg" },
  { id: "jportal_jpjournal_00000546", title: "Zeitschrift des Vereins für Thüringische Geschichte und Altertumskunde", library: "thulb" }
];

const entities = (s) => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&nbsp;/g, " ").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&auml;/g, "ä").replace(/&ouml;/g, "ö").replace(/&uuml;/g, "ü").replace(/&Auml;/g, "Ä").replace(/&Ouml;/g, "Ö").replace(/&Uuml;/g, "Ü").replace(/&szlig;/g, "ß").replace(/&amp;/g, "&");
const text = (html) => clean(entities(html.replace(/<[^>]+>/g, " "))).replace(/^[>•\s]+|[>•\s]+$/g, "");
const links = (html) => [...html.replace(/<!--[\s\S]*?-->|<script[\s\S]*?<\/script>/g, "").matchAll(/<a\b[^>]*?href\s*=\s*["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi)].map(([, href, inner]) => ({ href: entities(href), label: text(inner) }));
export const natural = (a, b) => a.localeCompare(b, "de", { numeric: true });

const PAGES = /^((?:[IVXLCDM]+|\d+)(?:\s*[-–—]\s*(?:[IVXLCDM]+|\d+))?)\s+(.+)$/i;
const NOT_AUTHORS = new Set(["doi article", "doi issue", "page", "seite", "heft", "ausgabe", "band", "inhalt", "content", "download", "metadata", "metadaten", "ocr fulltext"]);

export function splitEntry(label) {
  const paged = PAGES.exec(clean(label));
  const body = paged ? paged[2] : clean(label);
  const cut = body.indexOf(":");
  if (cut < 1) return null;
  const authorPart = clean(body.slice(0, cut)), title = clean(body.slice(cut + 1)).replace(/\s+DOI$/i, "");
  if (!title || NOT_AUTHORS.has(authorPart.toLowerCase()) || /^(Heft|Ausgabe)\b/i.test(authorPart) || authorPart.length > 160 || /\d/.test(authorPart)) return null;
  const authors = authorPart.split(";").map(clean).filter((n) => n && n.length <= 100);
  return authors.length ? { authors, title, pages: paged ? clean(paged[1]).replace("—", "–") : "" } : null;
}

const path = (href) => { try { return new URL(href, HEIDELBERG).pathname; } catch { return ""; } };

export function parseVolumes(html, id) {
  const found = new Map();
  for (const link of links(html)) {
    const match = /^\/diglit\/([A-Za-z0-9_-]+)\/?$/.exec(path(link.href));
    if (match && match[1] !== id && match[1].startsWith(id) && !found.has(match[1])) found.set(match[1], { id: match[1], label: link.label || match[1] });
  }
  return [...found.values()].sort((a, b) => natural(a.label, b.label));
}

export const pageTitle = (html, fallback) => text((/<meta\s+name="DC\.title"\s+content="([^"]*)"/i.exec(html) || /<title>([\s\S]*?)(?:\[|<\/title>)/i.exec(html) || [])[1] || "") || fallback;

export function parseVolume(html, volume) {
  const articles = [], seen = new Set();
  let issue = "";
  for (const { href, label } of links(html)) {
    if (/^(Heft|Ausgabe)\b/i.test(label)) { issue = label; continue; }
    const target = /^\/diglit\/([A-Za-z0-9_-]+)\/([A-Za-z0-9_-]+)\/?$/.exec(path(href));
    const entry = target && target[1] === volume.id && splitEntry(label);
    if (!entry) continue;
    const key = target[2] + entry.title.toLowerCase() + entry.authors.join();
    if (seen.has(key)) continue;
    seen.add(key);
    articles.push({ ...entry, issue, volume: volume.label, url: HEIDELBERG + target[1] + "/" + target[2] });
  }
  return articles;
}

export function parseThulbHits(hits) {
  return hits.filter((h) => h.type === "jparticle").flatMap((h) => {
    const authors = (h.fields?.["participant.author"] || []).map((v) => clean(String(v).split("#").slice(-1)[0])).filter(Boolean);
    const title = clean(h.title || "");
    if (!authors.length || !title) return [];
    const crumbs = (h.breadcrumb || []).filter((b) => !String(b.id).includes("_jpjournal_"));
    const volume = crumbs.find((b) => String(b.id).includes("_jpvolume_"));
    return [{ authors, title, pages: clean(h.fields?.size || ""), volume: clean(volume?.label || ""), issue: crumbs.filter((b) => b !== volume).map((b) => clean(b.label)).filter(Boolean).join(", "), url: THULB + "/receive/" + h.id }];
  });
}

export function register(articles) {
  const people = new Map();
  for (const article of articles) for (const name of article.authors) {
    const key = fold(name);
    if (!people.has(key)) people.set(key, { name, articles: [] });
    people.get(key).articles.push(article);
  }
  return [...people.values()].sort((a, b) => b.articles.length - a.articles.length || natural(a.name, b.name));
}

export function readJournalInput(value) {
  const input = clean(value);
  const thulb = /jportal_jpjournal_\d+/.exec(input);
  if (thulb) return { id: thulb[0], title: thulb[0], library: "thulb" };
  const slug = /^(?:https?:\/\/digi\.ub\.uni-heidelberg\.de\/diglit\/)?([A-Za-z0-9_-]{3,80})\/?$/.exec(input);
  return slug ? { id: slug[1].toLowerCase(), title: slug[1], library: "heidelberg" } : null;
}

const solr = (v) => v.replace(/([+\-!(){}[\]^"~*?:\\/&|])/g, "\\$1");
export async function searchThulbJournals(query, options) {
  const params = new URLSearchParams({ wt: "json", sort: "maintitle_sort asc", rows: "20", q: "+objectType:jpjournal", fl: "id,maintitle,date.published" });
  clean(query).toLowerCase().split(" ").filter(Boolean).forEach((t) => params.append("fq", "(maintitle_sort:*" + solr(t) + "* OR titles:*" + solr(t) + "* OR participants:*" + solr(t) + "*)"));
  const data = await vaultJson(THULB + "/servlets/solr/select?" + params, options);
  return (data.response?.docs || []).filter((d) => d.id && d.maintitle).map((d) => ({ id: d.id, title: clean(d.maintitle), library: "thulb", about: clean(d["date.published"] || "") }));
}

export async function collectJournal(journal, { progress, ...options } = {}) {
  if (journal.library === "thulb") {
    const page = (n) => vaultJson(THULB + "/rsc/search?" + new URLSearchParams({ journalID: journal.id, type: "jparticle", size: "100", page: String(n), sort: "published_asc" }), { gap: 350, ...options });
    const first = await page(1);
    const total = Number(first.total) || 0, pages = Math.max(1, Math.ceil(total / 100));
    const articles = parseThulbHits(first.hits || []);
    for (let n = 2; n <= pages; n += 1) { progress?.("Seite " + n + " von " + pages, n / pages); articles.push(...parseThulbHits((await page(n)).hits || [])); }
    return { ...journal, url: THULB + "/receive/" + journal.id, articles };
  }
  const html = await vaultFetch(HEIDELBERG + journal.id, options);
  const volumes = parseVolumes(html, journal.id);
  if (!volumes.length) throw new VaultError("Unter „" + journal.id + "“ gibt es bei der UB Heidelberg keine Bände.");
  const articles = [];
  for (const [i, volume] of volumes.entries()) {
    progress?.("Band " + (i + 1) + " von " + volumes.length + ": " + volume.label, (i + 1) / volumes.length);
    articles.push(...parseVolume(await vaultFetch(HEIDELBERG + volume.id, { gap: 350, ...options }), volume));
  }
  return { ...journal, title: pageTitle(html, journal.title), url: HEIDELBERG + journal.id, volumes: volumes.length, articles };
}

/** Ausweg bei Browserprüfung: Bandseiten selbst öffnen, speichern und hier einlesen. */
export function journalFromFiles(files) {
  const articles = [], titles = [];
  for (const { html } of files) {
    const id = (/diglit\/([A-Za-z0-9_-]+)(?:\/|")/.exec((/<link rel="canonical" href="([^"]+)"/.exec(html) || [])[0] || "") || [])[1];
    if (!id) continue;
    titles.push(pageTitle(html, id));
    const span = /<title>[^<]*\(([^()<]*\d{4}[^()<]*)\)\s*<\/title>/i.exec(html);
    articles.push(...parseVolume(html, { id, label: span ? clean(span[1]) : id }));
  }
  if (!articles.length) throw new Error("In den Dateien steht kein Inhaltsverzeichnis der UB Heidelberg.");
  return { id: "dateien", title: titles[0].replace(/\s*\([^)]*\)\s*$/, ""), library: "heidelberg", url: "", volumes: titles.length, articles };
}
