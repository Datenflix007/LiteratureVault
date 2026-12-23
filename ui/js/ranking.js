// Rangfolge und Facetten der Literatursuche. Gerechnet wird über alle geladenen
// Treffer, damit Titel aus verschiedenen Katalogen vergleichbar sind.
import { clean, fold, splitName } from "./names.js";

const STOP = new Set("der die das den dem des ein eine einer eines einem und oder in im an am auf aus bei mit nach von vom vor zu zum zur zwischen ueber uber fur fuer als the a an of and or on for to by la le les et de du".split(" "));
export const tokens = (value) => fold(value).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** Suchwörter ohne Füllwörter und Operatoren; -Wort schließt aus und zählt nicht mit. */
export const queryTerms = (request = {}) => [...new Set(tokens([request.query, request.title, request.author, request.keywords].filter(Boolean).join(" ").replace(/(^|\s)-\S+/g, " ").replace(/\b(AND|OR|NOT|UND|ODER)\b/g, " ")).filter((t) => t.length > 1 && !STOP.has(t)))];

const FIELDS = [["title", 3, 0.6], ["authors", 2, 0.3], ["keywords", 1.5, 0.5], ["publicationTitle", 0.6, 0.5], ["abstract", 0.8, 0.75]];
const K1 = 1.2;
// „Heimatschutzbewegung“ soll bei „Heimatschutz“ mitzählen, aber weniger als das Wort selbst.
const hitWeight = (term, token) => (token === term ? 1 : term.length > 3 && token.startsWith(term) ? 0.7 : term.length > 4 && token.includes(term) ? 0.45 : 0);

/** BM25F über Titel, Personen, Schlagwörter, Reihe und Zusammenfassung. Setzt `match` = { score 0–100, found, missing }. */
export function rankHits(results, request) {
  const terms = queryTerms(request);
  if (!terms.length || !results.length) { results.forEach((x) => { x.match = null; }); return results; }
  const phrase = terms.join(" "), docs = results.map((x) => FIELDS.map(([f]) => tokens([].concat(x[f] || []).join(" "))));
  const average = FIELDS.map((_, i) => docs.reduce((n, d) => n + d[i].length, 0) / docs.length || 1);
  const frequency = docs.map((d) => terms.map((t) => d.map((field) => field.reduce((n, token) => n + hitWeight(t, token), 0))));
  const idf = terms.map((_, t) => { const n = frequency.filter((d) => d[t].some(Boolean)).length; return Math.max(0.25, Math.log(1 + (docs.length - n + 0.5) / (n + 0.5))); });
  const raw = docs.map((d, i) => {
    let score = 0, found = 0;
    terms.forEach((_, t) => {
      const tf = FIELDS.reduce((sum, [, weight, b], f) => sum + (weight * frequency[i][t][f]) / (1 - b + (b * d[f].length) / average[f]), 0);
      if (tf) { found += 1; score += (idf[t] * tf * (K1 + 1)) / (K1 + tf); }
    });
    if (terms.length > 1 && d[0].join(" ").includes(phrase)) score *= 1.25;
    return score * (0.4 + (0.6 * found) / terms.length) * (1 + 0.04 * Math.min(4, (results[i].providers?.length || 1) - 1));
  });
  const top = Math.max(...raw) || 1;
  results.forEach((x, i) => { const has = terms.filter((_, t) => frequency[i][t].some(Boolean)); x.match = { score: Math.round((100 * raw[i]) / top), found: has, missing: terms.filter((t) => !has.includes(t)) }; });
  return results;
}

/** Wörter der Suche in einem Text finden: Liste aus [Text, getroffen]. */
export function highlight(value, terms) {
  return String(value ?? "").split(/([\p{L}\p{N}\p{M}]+)/u).filter(Boolean).map((part) => [part, terms.length > 0 && tokens(part).some((token) => terms.some((t) => hitWeight(t, token)))]);
}
/** Ausschnitt der Zusammenfassung um die erste Fundstelle. */
export function excerpt(abstract, terms, length = 230) {
  const text = clean(String(abstract || "").replace(/<[^>]+>/g, " ")); if (!text) return "";
  let at = 0; for (const [part, hit] of highlight(text, terms)) { if (hit) break; at += part.length; }
  if (at >= text.length || at < length / 2) at = 0; else { at -= 70; const space = text.indexOf(" ", at); at = space < 0 ? at : space + 1; }
  const cut = text.slice(at, at + length), end = at + length >= text.length ? cut : cut.replace(/\s+\S*$/, "");
  return (at ? "… " : "") + end + (at + length < text.length ? " …" : "");
}

/* --- Facetten ------------------------------------------------------------- */
const languages = { de: "Deutsch", ger: "Deutsch", deu: "Deutsch", german: "Deutsch", deutsch: "Deutsch", en: "Englisch", eng: "Englisch", english: "Englisch", fr: "Französisch", fre: "Französisch", fra: "Französisch", it: "Italienisch", ita: "Italienisch", es: "Spanisch", spa: "Spanisch", la: "Latein", lat: "Latein", nl: "Niederländisch", dut: "Niederländisch", nld: "Niederländisch", pl: "Polnisch", pol: "Polnisch", ru: "Russisch", rus: "Russisch", cs: "Tschechisch", cze: "Tschechisch", ces: "Tschechisch", no: "Norwegisch", nor: "Norwegisch", nob: "Norwegisch", da: "Dänisch", dan: "Dänisch", sv: "Schwedisch", swe: "Schwedisch", ca: "Katalanisch", cat: "Katalanisch", ja: "Japanisch", jpn: "Japanisch", pt: "Portugiesisch", por: "Portugiesisch", hu: "Ungarisch", hun: "Ungarisch", fi: "Finnisch", fin: "Finnisch", gmh: "Mittelhochdeutsch", mul: "", und: "", zxx: "" };
export const languageName = (code) => { const k = clean(code).toLowerCase().split(/[-_;,\s]/)[0]; return k in languages ? languages[k] : ""; };
export const yearNumber = (x) => { const y = Number((/\d{4}/.exec(String(x.publicationYear || "")) || [])[0]); return y > 1400 && y < 2100 ? y : 0; };
const personOf = (name) => { const { lastName, firstName } = splitName(String(name).replace(/[,;.]+$/, "")); if (!lastName || /\d|^\(/.test(lastName) || !firstName) return null; const label = lastName + ", " + firstName.replace(/\s*\(.*$/, ""); return [fold(lastName) + "|" + fold(firstName).charAt(0), label]; };

const readers = {
  katalog: (x) => (x.providers || [x.provider]).map((p) => [p, p]),
  einordnung: (x) => { const c = x.classification?.category || "unclear"; return [[c, c]]; },
  art: (x, tools) => { const t = tools.typeOf(x.publicationType); return [[t, tools.typeNames[t] || t]]; },
  sprache: (x) => { const l = languageName(x.language); return l ? [[l, l]] : []; },
  person: (x) => (x.authors || []).slice(0, 12).map(personOf).filter(Boolean),
  schlagwort: (x) => (x.keywords || []).map(clean).filter((k) => k.length > 2 && k.length < 60).map((k) => [fold(k), k]),
  zugang: (x) => (x.openAccessStatus === "open" ? [["frei", "Frei zugänglich"]] : [])
};
export const facetNames = Object.keys(readers);

const passes = (x, chosen, tools, except) => {
  for (const f of facetNames) if (f !== except && chosen[f]?.length && !readers[f](x, tools).some(([k]) => chosen[f].includes(k))) return false;
  if (except !== "jahr" && chosen.jahr) { const y = yearNumber(x); if (!y || y < chosen.jahr[0] || y > chosen.jahr[1]) return false; }
  return true;
};
export const filterHits = (results, chosen, tools) => results.filter((x) => passes(x, chosen, tools));

/** Anzahl je Wert. Die eigene Facette zählt beim Filtern nicht mit, sonst verschwänden die Alternativen. */
export function facet(results, name, chosen, tools) {
  const values = new Map();
  for (const x of results) {
    if (!passes(x, chosen, tools, name)) continue;
    for (const [key, label] of new Map(readers[name](x, tools))) { const v = values.get(key) || { key, n: 0, labels: new Map() }; v.n += 1; v.labels.set(label, (v.labels.get(label) || 0) + 1); values.set(key, v); }
  }
  for (const key of chosen[name] || []) if (!values.has(key)) values.set(key, { key, n: 0, labels: new Map([[key, 1]]) });
  // Häufigste Schreibweise zeigen, bei Gleichstand die ausführlichere.
  return [...values.values()].map(({ key, n, labels }) => ({ key, n, label: [...labels].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)[0][0] })).sort((a, b) => b.n - a.n || a.label.localeCompare(b.label, "de"));
}

/** Balken für Erscheinungsjahre: Jahrzehnte, bei langen Zeiträumen gröber. */
export function yearBars(results, chosen, tools, most = 24) {
  const years = results.filter((x) => passes(x, chosen, tools, "jahr")).map(yearNumber).filter(Boolean);
  if (!years.length) return { bars: [], step: 10, unknown: 0 };
  // Einzelne sehr alte Titel würden alle Balken zusammendrücken: Sie kommen in den ersten.
  years.sort((a, b) => a - b);
  const from = years[Math.floor(years.length * 0.03)], to = years.at(-1), step = [1, 5, 10, 20, 25, 50, 100].find((s) => Math.floor(to / s) - Math.floor(from / s) < most) || 100, start = Math.floor(from / step) * step;
  const bars = []; for (let y = start; y <= to; y += step) bars.push({ from: y, to: Math.min(y + step - 1, Math.max(to, y)), n: 0 });
  years.forEach((y) => { bars[Math.max(0, Math.floor((y - start) / step))].n += 1; });
  if (years[0] < start) Object.assign(bars[0], { from: years[0], early: start + step });
  return { bars, step };
}

/* --- Trefferzahlen der Kataloge ------------------------------------------- */
// Diese Kataloge verknüpfen Suchwörter mit ODER und melden deshalb sehr viel.
const LOOSE = new Set(["crossref", "harvard", "lobid", "sbn", "zenodo"]);
/** `counts`: Map id → { total, n, error }. Meldet ein Katalog nur die volle Seite, ist die Zahl eine Untergrenze. */
export function catalogTotals(counts, page = 25) {
  const rows = [...counts].filter(([, c]) => !c.error).map(([id, c]) => ({ id, total: Math.max(c.total || 0, c.n || 0), loaded: c.n || 0, loose: LOOSE.has(id), atLeast: c.n >= page && (c.total || 0) <= c.n }));
  const strict = rows.filter((r) => !r.loose);
  return { rows: rows.sort((a, b) => a.loose - b.loose || b.total - a.total), sum: strict.reduce((n, r) => n + r.total, 0), atLeast: strict.some((r) => r.atLeast), answered: rows.length, withHits: rows.filter((r) => r.total).length, failed: counts.size - rows.length };
}
