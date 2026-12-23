// Kopf und Randspalte der Trefferliste: Zahlen je Katalog, Facetten, aktive Filter.
import { count, esc, icon } from "./ui.js";
import { catalogTotals, facet, yearBars } from "./ranking.js";

const nf = (n) => Number(n).toLocaleString("de-DE");
export const kindLabels = { source: "Quelle", literature: "Literatur", unclear: "Offen" };

/** Trefferzahl und Verteilung auf die Kataloge. */
export function totalsHtml(s, names, chosen) {
  const t = catalogTotals(s.counts), all = s.response.results, twice = all.filter((x) => (x.providers || []).length > 1).length;
  const withHits = t.rows.filter((r) => r.total), none = t.rows.filter((r) => !r.total), loose = withHits.filter((r) => r.loose), top = Math.max(1, ...withHits.filter((r) => !r.loose).map((r) => r.total));
  const shown = s.allCatalogs ? withHits : withHits.slice(0, 9);
  return '<section class="totals" aria-label="Übersicht der Treffer"><p class="totals-line"><strong>' + count(all.length, "Titel", "Titel") + "</strong> geladen, " + nf(t.sum) + (t.atLeast ? " oder mehr" : "") + " Treffer melden die Kataloge insgesamt." + (twice ? " " + count(twice, "Titel steht", "Titel stehen") + " in mehreren Katalogen." : "") + "</p>" +
    '<div class="catalog-bars">' + shown.map((r) => '<button type="button" data-facet="katalog" data-value="' + esc(r.id) + '" aria-pressed="' + Boolean(chosen.katalog?.includes(r.id)) + '" title="' + esc((r.loose ? "Sucht unscharf: meldet auch Titel, in denen nur ein Teil der Wörter vorkommt. " : "") + nf(r.loaded) + " davon geladen") + '"><span>' + esc(names[r.id] || r.id) + "</span><b>" + (r.loose ? "rund " : "") + nf(r.total) + (r.atLeast ? "+" : "") + "</b><i>" + (r.loose ? "" : '<u style="width:' + Math.max(1.5, (100 * r.total) / top) + '%"></u>') + "</i></button>").join("") + "</div>" +
    '<p class="totals-foot">' + (withHits.length > 9 ? '<button type="button" class="link" data-all-catalogs>' + (s.allCatalogs ? "Weniger zeigen" : "Alle " + withHits.length + " Kataloge mit Treffern") + "</button>" : "") + (none.length ? "<span>Ohne Treffer: " + esc(none.slice(0, 6).map((r) => names[r.id] || r.id).join(", ")) + (none.length > 6 ? " und " + (none.length - 6) + " weitere" : "") + "</span>" : "") + (loose.length ? "<span>" + (loose.length === 1 ? "Ein Katalog sucht" : loose.length + " Kataloge suchen") + " unscharf und " + (loose.length === 1 ? "zählt" : "zählen") + " in der Summe nicht mit.</span>" : "") + "</p></section>";
}

const groups = [["einordnung", "Einordnung"], ["art", "Art"], ["sprache", "Sprache"], ["person", "Personen"], ["schlagwort", "Schlagwörter"], ["zugang", "Zugang"]];
const labelOf = (name, v) => (name === "einordnung" ? kindLabels[v.key] || v.key : v.label);

/** Randspalte. `s.more` merkt sich ausgeklappte Facetten. */
export function facetsHtml(s, tools, project) {
  const all = s.response.results, chosen = s.facets, { bars, step } = yearBars(all, chosen, tools), top = Math.max(1, ...bars.map((b) => b.n));
  const years = bars.length > 1 ? '<section><h3>Erscheinungsjahr</h3><div class="year-bars" role="group" aria-label="Nach Erscheinungsjahr eingrenzen">' + bars.map((b) => '<button type="button" data-years="' + b.from + "-" + b.to + '" aria-pressed="' + Boolean(chosen.jahr && chosen.jahr[0] <= b.from && chosen.jahr[1] >= b.to) + '" aria-label="' + b.from + (step > 1 ? " bis " + b.to : "") + ": " + count(b.n, "Titel", "Titel") + '" title="' + b.from + (step > 1 ? "–" + b.to : "") + ": " + nf(b.n) + '"' + (b.n ? "" : " disabled") + '><i style="height:' + (b.n ? Math.max(4, (100 * b.n) / top) : 0) + '%"></i></button>').join("") + '</div><p class="year-axis"><span>' + (bars[0].early ? "vor " + bars[0].early : bars[0].from) + "</span><span>" + bars.at(-1).to + "</span></p></section>" : "";
  return years + groups.filter(([k]) => k !== "einordnung" || project).map(([name, title]) => {
    const values = facet(all, name, chosen, tools), useful = values.filter((v) => (name === "person" || name === "schlagwort" ? v.n > 1 || chosen[name]?.includes(v.key) : true));
    if (!useful.length || (useful.length === 1 && useful[0].n === all.length)) return "";
    const open = s.more.has(name), list = useful.slice(0, open ? 25 : 6);
    return "<section><h3>" + title + "</h3>" + list.map((v) => '<button type="button" class="facet" data-facet="' + name + '" data-value="' + esc(v.key) + '" aria-pressed="' + Boolean(chosen[name]?.includes(v.key)) + '"><span>' + esc(labelOf(name, v)) + "</span><small>" + nf(v.n) + "</small></button>").join("") + (useful.length > 6 ? '<button type="button" class="link" data-more-values="' + name + '">' + (open ? "Weniger" : Math.min(25, useful.length) - 6 + (useful.length === 7 ? " weiterer Wert" : " weitere")) + "</button>" : "") + "</section>";
  }).join("");
}

/** Aktive Filter als Marken, die sich einzeln lösen lassen. */
export function activeHtml(s, tools, names) {
  const chips = Object.entries(s.facets).flatMap(([name, keys]) => (name === "jahr" ? (keys ? [["jahr", "", keys[0] === keys[1] ? String(keys[0]) : keys.join("–")]] : []) : (keys || []).map((k) => [name, k, name === "katalog" ? names[k] || k : labelOf(name, facet(s.response.results, name, s.facets, tools).find((v) => v.key === k) || { key: k, label: k })])));
  return chips.length ? '<div class="active-filters">' + chips.map(([f, v, label]) => '<button type="button" class="chip" data-facet="' + f + '" data-value="' + esc(v) + '" data-drop aria-label="Filter ' + esc(label) + ' entfernen">' + esc(label) + icon("close") + "</button>").join("") + '<button type="button" class="link" data-clear>Alle Filter lösen</button></div>' : "";
}

export function toggleFacet(facets, name, value) {
  if (name === "jahr") { facets.jahr = null; return; }
  const now = new Set(facets[name] || []); now.has(value) ? now.delete(value) : now.add(value); facets[name] = [...now];
}
