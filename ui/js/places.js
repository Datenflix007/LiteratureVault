// Orte: Koordinaten aus der GND (lobid), Grundkarte aus Natural Earth, ohne fremde Kartenserver.
import { vaultJson } from "./net.js";
import { clean, fold } from "./names.js";
import { gndOf, personKey } from "./people.js";

const list = (v) => (v === undefined || v === null ? [] : [].concat(v));
export const placeKey = (name) => fold(name).replace(/ /g, "-");
const RAD = Math.PI / 180;
/** Mercator in Grad: x ist die Länge, y wächst nach Süden. */
export const project = ([lon, lat]) => [lon, -Math.log(Math.tan(Math.PI / 4 + (Math.max(-80, Math.min(83, lat)) * RAD) / 2)) / RAD];

/** Normdatensatz eines Ortes zu Länge und Breite. */
export function pointOf(d) {
  if (Number.isFinite(d?.geo?.lat)) return [d.geo.lon, d.geo.lat];
  const m = /Point\s*\(\s*([+-]?[\d.]+)\s+([+-]?[\d.]+)/i.exec(list(d?.hasGeometry).flatMap((g) => list(g.asWKT)).join(" "));
  return m ? [Number(m[1]), Number(m[2])] : null;
}
/** Aus gleichnamigen Orten den wählen, der ohne Zusatz so heißt, sonst den ersten mit Zusatz. */
export function choosePlace(name, members) {
  const want = fold(name), usable = list(members).filter((m) => pointOf(m) && list(m.type).some((t) => /Territorial|PlaceOrGeographic/.test(t)));
  const titled = (m) => clean(m.preferredName);
  return usable.find((m) => fold(titled(m)) === want) || usable.find((m) => fold(titled(m).replace(/\s*\(.*$/, "")) === want) || usable.find((m) => list(m.variantName).some((v) => fold(v) === want)) || null;
}
/** Heißen weit voneinander entfernte Orte genauso, ohne dass einer davon den bloßen Namen trägt? */
export function ambiguous(name, members) {
  const want = fold(name), same = list(members).filter((m) => pointOf(m)), bare = (m) => fold(clean(m.preferredName).replace(/\s*\(.*$/, ""));
  if (same.some((m) => fold(m.preferredName) === want)) return false;
  const at = same.filter((m) => bare(m) === want).map(pointOf);
  return at.some((p) => Math.hypot((p[0] - at[0][0]) * 0.64, p[1] - at[0][1]) > 0.35);
}
/** „Altenburg (Naumburg (Saale))“ liegt notfalls dort, wo der Zusatz hinzeigt. */
export const wider = (name) => { const m = /^[^(]+\((.+)\)$/.exec(clean(name)); return m && !/^(Kreis|Landkreis|Provinz)/.test(m[1]) ? m[1] : ""; };

export async function locate(name, gnd = "", options = {}) {
  const found = (d, extra = {}) => { const p = pointOf(d); return p && { name, lon: p[0], lat: p[1], gnd: gndOf(d.id) || gnd, as: clean(d.preferredName), ...extra }; };
  if (gnd) { const hit = found(await vaultJson("https://lobid.org/gnd/" + gnd + ".json", options).catch(() => null)); if (hit) return hit; }
  let unsure = false; const search = async (n, variants = false) => { const m = (await vaultJson("https://lobid.org/gnd/search?q=" + encodeURIComponent((variants ? "variantName" : "preferredName") + ':"' + n.replace(/"/g, "") + '"') + "&filter=type:PlaceOrGeographicName&size=40&format=json", options)).member; unsure = ambiguous(n, m); return choosePlace(n, m); };
  const hit = found((await search(name)) || (await search(name, true)), { guess: !gnd }); if (hit && unsure) hit.unsure = true; if (hit) return hit;
  const outer = wider(name) || (plainPlace(name) === clean(name) ? "" : plainPlace(name)); if (!outer) return { name, none: true };
  const near = await locate(outer, "", options); return near.none ? { name, none: true } : { ...near, name, near: outer };
}

/** Alles, was eine Person an einen Ort bindet. Jahr 0 heißt: ohne Datum überliefert. */
export function placeEvents(p) {
  const out = [], id = personKey(p), year = (v) => Number((/\d{4}/.exec(v || "") || [])[0]) || 0, add = (place, y, kind, text, n = 1) => { if (clean(place)) out.push({ person: id, name: p.name, place: clean(place), year: y, kind, text, n }); };
  add(p.born?.place, year(p.born?.date), "geboren", "geboren");
  const bare = (x) => clean(x.replace(/\s*\(.*$/, "")), dated = new Set();
  // Lebenslauf der GND: „1901 nach Saaleck“ datiert den Wirkungsort Saaleck.
  for (const part of (p.info || []).join("; ").split(/;\s*|,\s*(?=(?:seit |ab |um )?\d{4}\b)/)) {
    const y = Number((/^(?:seit |ab |um |ca\. )?(\d{4})/i.exec(clean(part)) || [])[1]); if (!y) continue;
    for (const place of new Set([...(p.places || []), p.died?.place, p.born?.place].filter(Boolean))) if ((" " + fold(part) + " ").includes(" " + fold(bare(place)) + " ")) { add(place, y, "Lebenslauf", clean(part)); dated.add(placeKey(place)); }
  }
  for (const place of p.places || []) if (!dated.has(placeKey(place)) && place !== p.born?.place) add(place, 0, "wirkte", "Wirkungsort laut GND");
  // Jahre außerhalb der Lebenszeit sind Kopien, Digitalisate oder Tippfehler.
  const from = year(p.born?.date), to = year(p.died?.date) || 9999;
  for (const l of p.letters?.places || []) if (l.year >= from && l.year <= to) add(l.place, l.year, "Brief", (l.n === 1 ? "ein Brief" : l.n + " Briefe") + (l.to.length ? " an " + l.to.slice(0, 3).join(", ") + (l.to.length > 3 ? " und andere" : "") : ""), l.n);
  add(p.died?.place, year(p.died?.date), "gestorben", "gestorben");
  return out.sort((a, b) => (a.year || 9999) - (b.year || 9999));
}
/** „Saaleck b. Kösen“, „Sellin auf Rügen“ und „München u.a.“ auf den Ortsnamen kürzen. */
export const plainPlace = (name) => clean(name).replace(/\s+(?:u\.\s?a\.|b\.|bei|auf|am|an der|a\.\s?d\.|a\.|i\.|in|im|und)(?=\s|$).*$/, "").replace(/\s*[/;,].*$/, "") || clean(name);
/** Schreibweisen desselben Ortes zusammenziehen: „Saaleck“ im Brief ist „Saaleck (Bad Kösen)“ der GND. */
export function knownPlace(name, p) {
  const all = [p.born?.place, p.died?.place, ...(p.places || [])].filter(Boolean);
  const short = fold(plainPlace(name)), bare = (x) => fold(x.replace(/\s*\(.*$/, ""));
  return all.find((x) => fold(x) === fold(name)) || all.find((x) => bare(x) === fold(name)) || all.find((x) => bare(x) === short) || name;
}

/* --- Grundkarte ----------------------------------------------------------- */
let base = null;
export const decodeLine = (text, scale) => { const n = text.match(/-?\d+/g).map(Number), out = []; let x = 0, y = 0; for (let i = 0; i + 1 < n.length; i += 2) { x += n[i]; y += n[i + 1]; out.push([x / scale, y / scale]); } return out; };
export async function baseMap() {
  if (base) return base;
  const d = await (await fetch("assets/karte/europa.json")).json();
  const draw = (lines, scale, close) => lines.map((l) => "M" + decodeLine(l, scale).map((p) => project(p).map((v) => v.toFixed(2)).join(" ")).join("L") + (close ? "Z" : "")).join("");
  // Küste ohne die Schnittkanten am Kartenrand, sonst zieht sich ein Rahmen durchs Bild.
  const edge = ([x, y]) => [Math.abs(x - d.box[0]) < 0.02 && 1, Math.abs(x - d.box[2]) < 0.02 && 2, Math.abs(y - d.box[1]) < 0.02 && 3, Math.abs(y - d.box[3]) < 0.02 && 4].find(Boolean) || 0;
  const coast = d.land.map((l) => { const p = decodeLine(l, 100); return p.map((q, i) => (i && !(edge(q) && edge(q) === edge(p[i - 1])) ? "L" : "M") + project(q).map((v) => v.toFixed(2)).join(" ")).join(""); }).join("");
  const [a, b] = [project([d.box[0], d.box[3]]), project([d.box[2], d.box[1]])];
  return (base = { hole: "M-400-400H400V400H-400ZM" + a + "H" + b[0] + "V" + b[1] + "H" + a[0] + "Z", world: draw(d.world, 10, true), worldBorders: draw(d.worldBorders, 10), land: draw(d.land, 100, true), coast, borders: draw(d.borders, 100), rivers: draw(d.rivers, 100), streams: draw(d.streams, 100), about: d.about });
}
