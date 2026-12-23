// Zeitleiste: Lebenslinien untereinander, darauf Briefe, Schriften und Stationen.
import { esc } from "./ui.js";
import { clean, fold } from "./names.js";
import { lifeEvents } from "./article.js";
import { personKey } from "./people.js";
import { titlesBy } from "./network.js";

const yearOf = (v) => Number((/\d{3,4}/.exec(v || "") || [])[0]) || 0;
/** Orientierung für deutsche Geschichte seit 1700. */
export const eras = [[1700, 1806, "Altes Reich"], [1806, 1815, "Napoleonische Zeit"], [1815, 1866, "Deutscher Bund"], [1866, 1871, "Norddeutscher Bund"], [1871, 1918, "Kaiserreich"], [1918, 1933, "Weimarer Republik"], [1933, 1945, "NS-Zeit"], [1945, 1949, "Besatzung"], [1949, 1990, "BRD und DDR"], [1990, 2100, "seit 1990"]];

/** Zahlen für eine Zeile. Fehlt ein Lebensdatum, reicht die Linie bis zum letzten Beleg. */
export function lifeRow(p, material = []) {
  const born = yearOf(p.born?.date), died = yearOf(p.died?.date), letters = (p.letters?.years || []).filter(([y]) => y > 1000 && y >= born && (!died || y <= died + 3));
  const works = titlesBy(p, material).filter((i) => yearOf(String(i.year)) > 1000).map((i) => ({ year: yearOf(String(i.year)), id: i.id, title: i.title, kind: i.kind }));
  const events = lifeEvents(p.info).events.map(([y, t]) => ({ year: yearOf(y), when: y, text: t }));
  const lived = [...letters.map(([y]) => y), ...events.map((e) => e.year), ...works.map((w) => w.year)].filter((y) => (!born || y >= born) && (!died || y <= died));
  const from = born || Math.min(...lived), to = died || Math.max(...lived);
  return { id: p.id, key: personKey(p), name: p.name, born, died, from: Number.isFinite(from) ? from : 0, to: Number.isFinite(to) ? to : 0, letters, works, events };
}
/** Was galt in diesem Jahr? Grundlage für den Text am Fadenkreuz. */
export function inYear(rows, year) {
  return rows.filter((r) => r.from && year >= r.from && year <= r.to).map((r) => {
    const n = r.letters.find(([y]) => y === year)?.[1], e = r.events.filter((x) => x.year === year).map((x) => x.text), w = r.works.filter((x) => x.year === year).length;
    return { name: r.name, age: r.born ? year - r.born : null, notes: [n && (n === 1 ? "ein Brief" : n + " Briefe"), w && (w === 1 ? "eine Schrift" : w + " Schriften"), ...e].filter(Boolean) };
  });
}

export function drawLives(rows, people, width) {
  const live = rows.filter((r) => r.from).sort((a, b) => a.from - b.from), narrow = width < 640, left = narrow ? 8 : 190, right = 14, top = 34, step = narrow ? 82 : 66;
  if (!live.length) return { svg: "", live, height: 0 };
  const first = Math.floor((Math.min(...live.map((r) => r.from)) - 2) / 10) * 10, last = Math.ceil((Math.max(...live.map((r) => Math.max(r.to, ...r.works.map((w) => Math.min(w.year, r.to + 10)), ...r.letters.map(([y]) => y)))) + 2) / 10) * 10;
  const x = (y) => left + ((y - first) / (last - first)) * (width - left - right), height = top + live.length * step + 26, mid = (i) => top + i * step + (narrow ? 52 : 38), span = last - first, tick = [5, 10, 20, 50, 100].find((t) => ((width - left) / span) * t > 46) || 100;
  const most = Math.max(1, ...live.flatMap((r) => r.letters.map(([, n]) => n))), unit = Math.max(1.5, ((width - left - right) / span) * 0.72);
  let svg = '<svg viewBox="0 0 ' + width + " " + height + '" width="' + width + '" height="' + height + '" role="group" aria-label="Zeitleiste mit ' + live.length + ' Lebenslinien">';
  eras.filter(([a, b]) => b > first && a < last).forEach(([a, b, name], i) => { const x1 = x(Math.max(a, first)), x2 = x(Math.min(b, last)); svg += '<g class="era' + (i % 2 ? " odd" : "") + '"><rect x="' + x1.toFixed(1) + '" y="0" width="' + (x2 - x1).toFixed(1) + '" height="' + (height - 24) + '"/>' + (x2 - x1 > name.length * 6.4 ? '<text x="' + (x1 + 6).toFixed(1) + '" y="17">' + name + "</text>" : "") + "</g>"; });
  for (let y = Math.ceil(first / tick) * tick; y <= last; y += tick) svg += '<line class="grid" x1="' + x(y) + '" x2="' + x(y) + '" y1="24" y2="' + (height - 24) + '"/><text class="tick" x="' + x(y) + '" y="' + (height - 8) + '" text-anchor="middle">' + y + "</text>";
  // Briefe zwischen zwei aufgenommenen Personen verbinden deren Zeilen.
  const at = new Map(live.map((r, i) => [r.key, i])), byName = new Map(live.map((r, i) => [fold(r.name), i])), seen = new Set();
  people.forEach((p) => (p.relations || []).filter((r) => r.kind === "letters").forEach((r) => {
    const a = at.get(personKey(p)), b = at.get(personKey(r)) ?? byName.get(fold(r.name)); if (a === undefined || b === undefined || a === b) return;
    Object.entries(r.byYear || {}).forEach(([y, n]) => { const k = [Math.min(a, b), Math.max(a, b), y].join("|"); if (seen.has(k)) return; seen.add(k); svg += '<path class="thread" style="stroke-width:' + Math.min(4, 1 + n * 0.5) + '" d="M' + x(+y).toFixed(1) + " " + mid(Math.min(a, b)) + "V" + mid(Math.max(a, b)) + '" data-tip="' + esc(y + "\n" + live[a].name + " und " + live[b].name + "\n" + n + (n === 1 ? " Brief" : " Briefe")) + '"/>'; });
  }));
  live.forEach((r, i) => {
    const y = mid(i), end = x(r.to), open = !r.died || !r.born;
    svg += '<g class="life-row" data-id="' + esc(r.id) + '">' + (narrow ? '<a href="#" data-goto="' + esc(r.id) + '"><text class="who" x="' + left + '" y="' + (y - 34) + '">' + esc(r.name) + " <tspan>" + (r.born || "?") + "–" + (r.died || "?") + "</tspan></text></a>" : '<a href="#" data-goto="' + esc(r.id) + '"><text class="who" x="0" y="' + (y - 1) + '">' + esc(r.name.length > 25 ? r.name.slice(0, 24) + "…" : r.name) + '</text><text class="dates" x="0" y="' + (y + 15) + '">' + (r.born || "?") + "–" + (r.died || "?") + (r.born && r.died ? ", " + (r.died - r.born) + " Jahre" : "") + "</text></a>");
    r.letters.forEach(([yr, n]) => { const h = 3 + 23 * Math.sqrt(n / most); svg += '<rect class="mail" x="' + (x(yr) - unit / 2).toFixed(1) + '" y="' + (y - 4 - h).toFixed(1) + '" width="' + unit.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="1"/>'; });
    svg += '<line class="span' + (open ? " open" : "") + '" x1="' + x(r.from).toFixed(1) + '" x2="' + end.toFixed(1) + '" y1="' + y + '" y2="' + y + '"/>';
    r.events.forEach((e) => { svg += '<circle class="stop" cx="' + x(e.year).toFixed(1) + '" cy="' + y + '" r="4.5" data-tip="' + esc(e.when + "\n" + r.name + "\n" + e.text) + '"/>'; });
    const stack = new Map();
    // Nachdrucke lange nach dem Tod würden die Achse strecken und bleiben weg.
    r.works.filter((w) => w.year <= last).forEach((w) => { const n = stack.get(w.year) || 0; stack.set(w.year, n + 1); if (n < 3) svg += '<rect class="' + (w.kind === "source" ? "c-source" : "c-lit") + ' piece" x="' + (x(w.year) - 3.5).toFixed(1) + '" y="' + (y + 8 + n * 6) + '" width="7" height="4.5" rx="1" data-item="' + esc(w.id) + '" data-tip="' + esc(w.year + (r.died && w.year > r.died ? ", nach dem Tod erschienen" : "") + "\n" + clean(w.title)) + '"/>'; });
    svg += "</g>";
  });
  return { svg: svg + '<g class="hair" hidden><line y1="24" y2="' + (height - 24) + '"/><text y="' + (height - 8) + '" text-anchor="middle"></text></g></svg>', live, height, yearAt: (px) => Math.round(first + ((px - left) / (width - left - right)) * span), xOf: x, first, last };
}
