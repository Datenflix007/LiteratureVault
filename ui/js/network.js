// Personennetz: Knoten und Kanten aus Personen und Material, Lage durch Kräfte,
// Darstellung als SVG zum Ziehen, Zoomen und Exportieren.
import { esc } from "./ui.js";
import { clean, fold, splitName } from "./names.js";
import { kinds, personKey, plainName } from "./people.js";

const CAP = 160;

/** Wer kommt im Material vor? Verfasser, gesuchte Personen und im Titel Genannte. */
export function materialPeople(material) {
  const map = new Map();
  const add = (name, gnd, role, item) => {
    const n = plainName(name); if (!n || !n.includes(" ") || /\d|^\W/.test(n)) return;
    const key = fold(n), e = map.get(key) || { key, name: n, gnd: "", wrote: [], about: [] };
    e.gnd ||= gnd || ""; if (!e[role].includes(item)) e[role].push(item); map.set(key, e);
  };
  for (const item of material.filter((i) => i.status !== "verworfen")) {
    (item.authors || []).forEach((a) => add(a, "", "wrote", item));
    (item.people || []).forEach((p) => add(p.name, p.gnd, p.role === "aut" ? "wrote" : "about", item));
    // „person“ trägt bei Werkverzeichnissen den Verfasser, bei Archivfunden den Gesuchten.
    if (item.person && !(item.authors || []).some((a) => fold(plainName(a)) === fold(item.person))) add(item.person, "", "about", item);
  }
  return [...map.values()].sort((a, b) => b.wrote.length + b.about.length - (a.wrote.length + a.about.length));
}

/** Titel, die eine Person im Namen führen, ohne von ihr zu sein. */
export function titlesAbout(person, material) {
  const { firstName, lastName } = splitName(person.name), last = fold(lastName), first = fold(firstName).split(" ")[0];
  if (last.length < 4) return [];
  return material.filter((i) => { const t = " " + fold(i.title) + " "; return i.status !== "verworfen" && t.includes(" " + last + " ") && (last.includes(" ") || last.length > 9 || t.includes(" " + first + " ")) && !(i.authors || []).some((a) => fold(plainName(a)) === fold(person.name)); });
}
export const titlesBy = (person, material) => material.filter((i) => i.status !== "verworfen" && (i.authors || []).some((a) => fold(plainName(a)) === fold(person.name)));

/** Netz aufbauen. `show` schaltet Beziehungsarten, `min` blendet seltene Briefpartner aus. */
export function buildGraph(people, material, { show = kinds, min = 1 } = {}) {
  const nodes = new Map(), edges = new Map(), alias = new Map();
  const keyOf = (p) => { const byName = "n" + fold(p.name).replace(/ /g, "-"), k = p.gnd ? "g" + p.gnd : byName; return nodes.has(k) ? k : alias.get(byName) || alias.get(k) || k; };
  const node = (p, extra = {}) => { const k = keyOf(p); if (!nodes.has(k)) { nodes.set(k, { id: k, name: p.name, gnd: p.gnd || "", qid: p.qid || "", degree: 0, ...extra }); alias.set("n" + fold(p.name).replace(/ /g, "-"), k); } return nodes.get(k); };
  const link = (a, b, kind, label, weight = 1, source = "", byYear = null) => {
    if (a === b) return;
    const [x, y] = a.id < b.id ? [a, b] : [b, a], k = x.id + "|" + y.id + "|" + kind, e = edges.get(k);
    if (!e) edges.set(k, { a: x.id, b: y.id, kind, labels: [label], weight, source, byYear });
    else { if (!e.labels.includes(label)) e.labels.push(label); e.weight = Math.max(e.weight, weight); if (byYear) e.byYear = { ...byYear, ...e.byYear }; }
  };
  for (const p of people) node(p, { person: p, core: true, org: p.kind === "org" });
  for (const p of people) {
    const me = node(p);
    for (const r of p.relations || []) {
      if (!show[r.kind] || (r.kind === "letters" && r.count < min && !people.some((q) => personKey(q) === personKey(r) || fold(q.name) === fold(r.name)))) continue;
      const label = r.kind === "letters" ? r.count + (r.count === 1 ? " Brief" : " Briefe") + (r.years?.length ? ", " + (r.years[0] === r.years[1] ? r.years[0] : r.years.join("–")) : "") : r.label;
      link(me, node(r, { org: r.kind === "org" || (r.kind === "letters" && !r.gnd && /\)$/.test(r.name)) }), r.kind, label, r.count || 1, r.source, r.byYear && Object.keys(r.byYear).length ? r.byYear : null);
    }
  }
  if (show.title) {
    const cores = [...nodes.values()].filter((n) => n.person);
    for (const n of cores) for (const i of titlesAbout(n.person, material)) for (const a of (i.authors || []).slice(0, 4)) { const name = plainName(a); if (name.includes(" ")) link(node({ name }), n, "title", "schrieb über: " + i.title, 1, "Projekt", i.year ? { [i.year]: 1 } : null); }
    for (const i of material.filter((m) => m.status !== "verworfen")) {
      const names = [...new Set((i.authors || []).map(plainName).filter((n) => n.includes(" ")))].slice(0, 5);
      for (let x = 0; x < names.length; x += 1) for (let y = x + 1; y < names.length; y += 1) { const a = keyOf({ name: names[x] }), b = keyOf({ name: names[y] }); if (nodes.has(a) || nodes.has(b)) link(node({ name: names[x] }), node({ name: names[y] }), "title", "gemeinsam: " + i.title, 1, "Projekt", i.year ? { [i.year]: 1 } : null); }
    }
  }
  let list = [...edges.values()];
  list.forEach((e) => { nodes.get(e.a).degree += 1; nodes.get(e.b).degree += 1; });
  // Zu dichte Netze kürzen: Verbindende Knoten und starke Kanten bleiben.
  let kept = [...nodes.values()], hidden = 0;
  if (kept.length > CAP) {
    const strength = (n) => (n.core ? 1e6 : 0) + n.degree * 100 + Math.max(0, ...list.filter((e) => e.a === n.id || e.b === n.id).map((e) => (e.kind === "family" ? 80 : Math.min(60, e.weight))));
    const rank = new Map(kept.map((n) => [n, strength(n)])); kept.sort((a, b) => rank.get(b) - rank.get(a));
    hidden = kept.length - CAP; kept = kept.slice(0, CAP); const ids = new Set(kept.map((n) => n.id)); list = list.filter((e) => ids.has(e.a) && ids.has(e.b));
  }
  return { nodes: kept, edges: list, hidden };
}

/** Lage der Knoten. Startet immer gleich, damit dasselbe Netz dieselbe Form behält. */
export function layout(graph, { rounds = 320, fixed = new Map() } = {}) {
  const n = graph.nodes, index = new Map(n.map((v, i) => [v.id, i])), links = graph.edges.map((e) => [index.get(e.a), index.get(e.b), e]);
  const x = new Float64Array(n.length), y = new Float64Array(n.length), dx = new Float64Array(n.length), dy = new Float64Array(n.length);
  n.forEach((v, i) => { const old = fixed.get(v.id), a = i * 2.39996, r = 34 * Math.sqrt(i + 0.6); x[i] = old ? old[0] : r * Math.cos(a); y[i] = old ? old[1] : r * Math.sin(a); });
  const mass = n.map((v) => 1 + Math.sqrt(v.degree) * (v.core ? 1.6 : 0.8));
  for (let t = 0; t < rounds; t += 1) {
    const heat = 22 * (1 - t / rounds) + 0.4;
    dx.fill(0); dy.fill(0);
    for (let i = 0; i < n.length; i += 1) {
      for (let j = i + 1; j < n.length; j += 1) {
        let a = x[i] - x[j], b = y[i] - y[j]; const d2 = Math.max(60, a * a + b * b), f = (4200 * mass[i] * mass[j]) / d2; const d = Math.sqrt(d2);
        a *= f / d; b *= f / d; dx[i] += a; dy[i] += b; dx[j] -= a; dy[j] -= b;
      }
      dx[i] -= x[i] * 0.045 * mass[i]; dy[i] -= y[i] * 0.06 * mass[i];
    }
    for (const [i, j, e] of links) { const a = x[j] - x[i], b = y[j] - y[i], d = Math.sqrt(a * a + b * b) || 1, want = e.kind === "family" ? 90 : n[i].core && n[j].core ? 250 : 150, f = (d - want) * 0.09; dx[i] += (a / d) * f; dy[i] += (b / d) * f; dx[j] -= (a / d) * f; dy[j] -= (b / d) * f; }
    for (let i = 0; i < n.length; i += 1) { const d = Math.hypot(dx[i], dy[i]) || 1, s = Math.min(heat, d) / d; x[i] += dx[i] * s; y[i] += dy[i] * s; }
  }
  n.forEach((v, i) => { v.x = x[i]; v.y = y[i]; });
  return graph;
}

/** Bestand eine Verbindung in diesem Jahr? true, false oder null, wenn die Quelle kein Datum nennt. */
export function activeIn(edge, year) {
  if (edge.byYear) return [year - 1, year, year + 1].some((y) => edge.byYear[y]);
  const spans = edge.labels.map((l) => /(\d{4})?(–)?(\d{4})?$/.exec(l)).filter((m) => m && (m[1] || m[3]));
  if (!spans.length) return null;
  return spans.some((m) => { const from = Number(m[1]) || 0, to = m[2] ? Number(m[3]) || 9999 : edge.kind === "letters" ? from : 9999; return year >= from && year <= to; });
}
/** Zeitraum aller datierten Verbindungen. */
export function yearSpan(graph) {
  const ys = graph.edges.flatMap((e) => (e.byYear ? Object.keys(e.byYear).map(Number) : e.labels.flatMap((l) => (l.match(/\b1\d{3}\b|\b20\d\d\b/g) || []).map(Number)))).filter((y) => y > 1000);
  return ys.length > 1 && Math.max(...ys) > Math.min(...ys) ? [Math.min(...ys), Math.max(...ys)] : null;
}

/** Kürzeste Verbindung zweier Knoten als Folge von Kanten. */
export function path(graph, from, to) {
  const back = new Map([[from, null]]), queue = [from];
  while (queue.length) {
    const at = queue.shift(); if (at === to) break;
    for (const e of graph.edges) { const next = e.a === at ? e.b : e.b === at ? e.a : null; if (next && !back.has(next)) { back.set(next, [at, e]); queue.push(next); } }
  }
  if (!back.has(to)) return null;
  const steps = []; for (let at = to; back.get(at); at = back.get(at)[0]) steps.unshift(back.get(at)[1]);
  return steps;
}

const radius = (v) => (v.core ? 17 : 5 + Math.min(7, Math.sqrt(v.degree) * 1.6));
const initials = (name) => { const { firstName, lastName } = splitName(name); return (firstName[0] || "") + (lastName.replace(/^((von|van|de|der|den|zu) )+/i, "")[0] || ""); };
const mid = (v) => { const p = v.person; return p?.image?.thumb; };

export function drawGraph(graph, { selected = "", trail = null, year = 0 } = {}) {
  const at = new Map(graph.nodes.map((v) => [v.id, v])), near = new Set(), on = trail && new Set(trail);
  if (selected) graph.edges.forEach((e) => { if (e.a === selected) near.add(e.b); if (e.b === selected) near.add(e.a); });
  const state = new Map(year ? graph.edges.map((e) => [e, activeIn(e, year)]) : []), lit = new Set(); state.forEach((v, e) => { if (v) { lit.add(e.a); lit.add(e.b); } });
  const lives = (v) => { const p = v.person, y = (d) => Number((/\d{4}/.exec(d || "") || [])[0]) || 0; return !p || ((!y(p.born?.date) || y(p.born?.date) <= year) && (!y(p.died?.date) || y(p.died?.date) >= year)); };
  const dim = (id) => (year && !(lit.has(id) || (at.get(id).core && lives(at.get(id))))) || base(id), base = (id) => (trail ? !trail.some((e) => e.a === id || e.b === id) : selected && id !== selected && !near.has(id));
  const xs = graph.nodes.map((v) => v.x), ys = graph.nodes.map((v) => v.y), pad = 90;
  // Kleine Netze nicht aufblasen, sonst wird die Schrift riesig.
  const span = [Math.max(680, Math.max(...xs) - Math.min(...xs) + 2 * pad), Math.max(480, Math.max(...ys) - Math.min(...ys) + 2 * pad)];
  const box = [(Math.min(...xs) + Math.max(...xs) - span[0]) / 2, (Math.min(...ys) + Math.max(...ys) - span[1]) / 2, ...span];
  const several = new Map();
  const lines = graph.edges.map((e, i) => {
    const a = at.get(e.a), b = at.get(e.b), k = e.a + e.b, n = several.get(k) || 0; several.set(k, n + 1);
    const bend = n ? (n % 2 ? 1 : -1) * 16 * Math.ceil(n / 2) : 0, mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const now = state.get(e), off = (year && now === false) || (on ? !on.has(e) : selected && e.a !== selected && e.b !== selected);
    const geometry = "M" + a.x.toFixed(1) + " " + a.y.toFixed(1) + (bend ? "Q" + (mx - ((b.y - a.y) / d) * bend * 2).toFixed(1) + " " + (my + ((b.x - a.x) / d) * bend * 2).toFixed(1) + " " : "L") + b.x.toFixed(1) + " " + b.y.toFixed(1);
    return '<g class="edge k-' + e.kind + (off ? " off" : "") + (year && now === null ? " vague" : "") + '" data-e="' + i + '"><path d="' + geometry + '" style="stroke-width:' + (e.kind === "letters" ? Math.min(5.5, 1 + Math.sqrt(e.weight) * 0.6) : e.kind === "family" ? 2.4 : 1.7).toFixed(1) + '"/><path class="grab" d="' + geometry + '"/></g>';
  }).join("");
  // Namen: wichtige zuerst, an die erste freie Stelle; was nicht passt, zeigt der Mauszeiger.
  const taken = graph.nodes.map((v) => { const r = radius(v) + 1; return [v.x - r, v.y - r, v.x + r, v.y + r]; }), labels = new Map();
  const short = (v) => { const n = clean(v.name); return n.length > 30 ? n.slice(0, 28) + "…" : n; };
  for (const v of [...graph.nodes].sort((a, b) => (b.id === selected) - (a.id === selected) || (b.core ? 1 : 0) - (a.core ? 1 : 0) || near.has(b.id) - near.has(a.id) || b.degree - a.degree)) {
    const r = radius(v), size = v.core ? 14 : 11.5, w = short(v).length * size * 0.54, h = size * 1.15;
    const spots = [["middle", 0, r + size], ["middle", 0, -r - 5], ["start", r + 5, size * 0.35], ["end", -r - 5, size * 0.35]];
    const areaOf = ([a, x, y]) => { const left = v.x + x - (a === "middle" ? w / 2 : a === "end" ? w : 0); return [left, v.y + y - h * 0.8, left + w, v.y + y + h * 0.25]; };
    const free = spots.find((s) => { const [a, b, c, d] = areaOf(s); return !taken.some((t) => a < t[2] && c > t[0] && b < t[3] && d > t[1]); }) || (v.core || v.id === selected ? spots[0] : null);
    if (free) { labels.set(v.id, free); taken.push(areaOf(free)); }
  }
  const marks = [...graph.nodes].sort((a, b) => (a.core ? 1 : 0) - (b.core ? 1 : 0)).map((v) => {
    const r = radius(v), spot = labels.get(v.id), name = clean(v.name);
    return '<g class="node' + (v.core ? " core" : "") + (v.org ? " org" : "") + (v.id === selected ? " sel" : "") + (dim(v.id) ? " off" : "") + '" data-n="' + esc(v.id) + '" tabindex="0" role="button" aria-label="' + esc(name) + '" data-tip="' + esc(name + "\n" + v.degree + (v.degree === 1 ? " Verbindung" : " Verbindungen")) + '" transform="translate(' + v.x.toFixed(1) + " " + v.y.toFixed(1) + ')">' +
      '<circle class="hit-area" r="' + Math.max(16, r + 5) + '"/>' + (v.org ? '<rect x="' + -r + '" y="' + -r + '" width="' + 2 * r + '" height="' + 2 * r + '" rx="2"/>' : '<circle r="' + r + '"/>') +
      (v.core && !v.org ? (mid(v) ? '<clipPath id="c' + esc(v.id) + '"><circle r="' + (r - 1.5) + '"/></clipPath><image href="' + esc(mid(v)) + '" x="' + -r + '" y="' + -r + '" width="' + 2 * r + '" height="' + 2.6 * r + '" preserveAspectRatio="xMidYMin slice" clip-path="url(#c' + esc(v.id) + ')"/>' : '<text class="initials" dy=".35em">' + esc(initials(name)) + "</text>") : "") +
      (spot ? '<text class="name" x="' + spot[1] + '" y="' + spot[2].toFixed(1) + '" style="text-anchor:' + spot[0] + '">' + esc(short(v)) + "</text>" : "") + "</g>";
  }).join("");
  return { box, svg: '<g class="edges">' + lines + '</g><g class="nodes">' + marks + "</g>" };
}

/** Austauschformat für Gephi, yEd und Cytoscape. */
export function toGraphml(graph) {
  const key = (id, to, type = "string") => '<key id="' + id + '" for="' + to + '" attr.name="' + id + '" attr.type="' + type + '"/>';
  return '<?xml version="1.0" encoding="UTF-8"?>\n<graphml xmlns="http://graphml.graphdrawing.org/xmlns">\n' + key("label", "node") + key("gnd", "node") + key("art", "node") + key("beziehung", "edge") + key("angabe", "edge") + key("quelle", "edge") + key("weight", "edge", "double") + '\n<graph edgedefault="undirected">\n' +
    graph.nodes.map((v) => '<node id="' + esc(v.id) + '"><data key="label">' + esc(v.name) + '</data><data key="gnd">' + esc(v.gnd) + '</data><data key="art">' + (v.org ? "Institution" : "Person") + "</data></node>").join("\n") + "\n" +
    graph.edges.map((e) => '<edge source="' + esc(e.a) + '" target="' + esc(e.b) + '"><data key="beziehung">' + esc(kinds[e.kind]) + '</data><data key="angabe">' + esc(e.labels.join("; ")) + '</data><data key="quelle">' + esc(e.source) + '</data><data key="weight">' + e.weight + "</data></edge>").join("\n") + "\n</graph>\n</graphml>\n";
}
export function toEdgeCsv(graph) {
  const names = new Map(graph.nodes.map((v) => [v.id, v.name])), q = (v) => '"' + String(v ?? "").replace(/^([=+@-])/, "'$1").replace(/"/g, '""') + '"';
  return "\ufeff" + ["Von;Zu;Beziehung;Angabe;Gewicht;Quelle", ...graph.edges.map((e) => [names.get(e.a), names.get(e.b), kinds[e.kind], e.labels.join("; "), e.weight, e.source].map(q).join(";"))].join("\r\n");
}
