// Entdeckungen: Auffälliges im Personenbestand. Reine Auswertung vorhandener
// Angaben; jede Aussage nennt, worauf sie beruht, und bleibt eine Spur zum Prüfen.
import { fold } from "./names.js";
import { impossible, personKey } from "./people.js";
import { knownPlace, placeEvents, placeKey } from "./places.js";

const all = (l) => (l.length < 2 ? l.join("") : l.slice(0, -1).join(", ") + " und " + l[l.length - 1]);
const yearOf = (v) => Number((/\d{4}/.exec(v || "") || [])[0]) || 0;
const spanOf = (label) => { const m = /(\d{4})?(–)?(\d{4})?$/.exec(label || ""); return m && (m[1] || m[3]) ? [Number(m[1]) || 0, m[2] ? Number(m[3]) || 9999 : Number(m[1]) || 0] : null; };
export const insightKinds = { bridge: "Gemeinsame Kontakte", place: "Gleicher Ort, gleiche Zeit", org: "Gemeinsame Institutionen", gap: "Lücken und Häufungen", doubt: "Unstimmigkeiten" };

export function discover(people) {
  const out = [], byKey = new Map(people.map((p) => [personKey(p), p])), names = new Map(people.map((p) => [fold(p.name), p]));
  const isCore = (r) => byKey.has(personKey(r)) || names.has(fold(r.name));
  const push = (kind, weight, title, text, extra = {}) => out.push({ kind, weight, title, text, ...extra });

  // Wer taucht bei mehreren auf, ohne selbst aufgenommen zu sein?
  const shared = new Map();
  for (const p of people) for (const r of p.relations || []) {
    if (impossible(r, p)) continue;
    const key = r.gnd ? "g" + r.gnd : fold(r.name), e = shared.get(key) || { r, ties: new Map() };
    e.ties.set(p.id, [...(e.ties.get(p.id) || []), { p, r }]); shared.set(key, e);
  }
  for (const { r, ties } of shared.values()) {
    if (ties.size < 2) continue;
    const list = [...ties.values()], who = list.map((l) => l[0].p.name);
    if (r.kind === "org") {
      const spans = list.map((l) => ({ p: l[0].p, s: l.map((x) => spanOf(x.r.label)).find(Boolean) })), dated = spans.filter((x) => x.s), clash = dated.length > 1 && dated.slice(1).every((x) => x.s[0] <= dated[0].s[1] && x.s[1] >= dated[0].s[0]);
      push("org", ties.size * 3 + (clash ? 4 : 0), r.name, all(list.map((l) => l[0].p.name + " (" + l[0].r.label.replace(/^Institution$/, "verbunden") + ")")) + "." + (clash ? " Die Zeiträume überschneiden sich." : ""), { people: list.map((l) => l[0].p.id), source: [...new Set(list.flatMap((l) => l.map((x) => x.r.source)))].join(", ") });
    } else if (!isCore(r)) {
      const n = list.reduce((s, l) => s + l.reduce((q, x) => q + (x.r.count || 1), 0), 0);
      push("bridge", ties.size * 10 + Math.min(9, n / 3), r.name + " verbindet " + all(who), all(list.map((l) => l[0].p.name + ": " + l.map((x) => (x.r.kind === "letters" ? x.r.count + (x.r.count === 1 ? " Brief" : " Briefe") + (x.r.years?.length ? " (" + [...new Set(x.r.years)].join("–") + ")" : "") : x.r.label)).join(", "))) + ".", { people: list.map((l) => l[0].p.id), add: { name: r.name, gnd: r.gnd || "" }, source: [...new Set(list.flatMap((l) => l.map((x) => x.r.source)))].join(", ") });
    }
  }

  // Zwei Personen im selben Jahr am selben Ort, aus Briefen und Lebensläufen.
  const spots = new Map();
  for (const p of people) for (const e of placeEvents(p)) { if (!e.year) continue; const place = knownPlace(e.place, p).replace(/\s*\(.*$/, ""), k = placeKey(place), s = spots.get(k) || { place, years: new Map() }; const y = s.years.get(e.year) || new Map(); y.set(p.id, [...(y.get(p.id) || []), e]); s.years.set(e.year, y); spots.set(k, s); }
  const pairs = new Map();
  for (const { place, years } of spots.values()) for (const [year, who] of years) { const ids = [...who.keys()]; for (let i = 0; i < ids.length; i += 1) for (let j = i + 1; j < ids.length; j += 1) { const k = placeKey(place) + "|" + [ids[i], ids[j]].sort().join("|"), e = pairs.get(k) || { place, ids: [ids[i], ids[j]], years: [], first: null }; e.years.push(year); e.first ||= [who.get(ids[i])[0], who.get(ids[j])[0]]; pairs.set(k, e); } }
  for (const e of pairs.values()) { const [a, b] = e.ids.map((id) => people.find((p) => p.id === id)), ys = [...new Set(e.years)].sort((x, y) => x - y); push("place", 6 + ys.length, a.name + " und " + b.name + " in " + e.place, "Beide sind " + (ys.length === 1 ? ys[0] : "in den Jahren " + (ys.length > 6 ? ys.slice(0, 5).join(", ") + " und " + (ys.length - 5) + " weiteren" : all(ys.map(String)))) + " dort belegt: " + a.name + " " + e.first[0].text + ", " + b.name + " " + e.first[1].text + ". Ob sie sich begegnet sind, sagt das nicht.", { people: e.ids, source: "Kalliope, GND" }); }

  for (const p of people) {
    const born = yearOf(p.born?.date), died = yearOf(p.died?.date), letters = (p.letters?.years || []).filter(([y]) => y > 1000);
    // Briefe außerhalb der Lebenszeit: meist falsche Zuordnung oder Datierung.
    const odd = letters.filter(([y]) => (born && y < born + 6) || (died && y > died));
    if (odd.length) push("doubt", 12, "Briefe außerhalb der Lebenszeit von " + p.name, (odd.reduce((s, [, n]) => s + n, 0) === 1 ? "Ein Schriftstück trägt ein Jahr vor oder nach " : odd.reduce((s, [, n]) => s + n, 0) + " Schriftstücke tragen Jahre vor oder nach ") + [born, died].filter(Boolean).join("–") + " (" + odd.map(([y]) => y).slice(0, 6).join(", ") + "). Oft steckt eine Namensgleichheit, eine Abschrift oder ein Tippfehler dahinter.", { people: [p.id], source: "Kalliope" });
    const inLife = letters.filter((x) => !odd.includes(x)), total = inLife.reduce((s, [, n]) => s + n, 0);
    if (total >= 15) {
      const gaps = inLife.slice(1).map(([y], i) => [inLife[i][0], y]).filter(([a, b]) => b - a > 3).sort((a, b) => b[1] - b[0] - (a[1] - a[0]))[0], peak = inLife.reduce((a, b) => (b[1] > a[1] ? b : a));
      if (gaps) push("gap", 3 + (gaps[1] - gaps[0]), "Kein Brief von oder an " + p.name + " zwischen " + gaps[0] + " und " + gaps[1], "Das kann an der Überlieferung liegen oder an nicht erschlossenen Beständen. Eine Anfrage bei den besitzenden Archiven lohnt sich.", { people: [p.id], source: "Kalliope" });
      if (peak[1] >= 6 && peak[1] > (3 * total) / inLife.length) push("gap", 4 + peak[1] / 4, peak[0] + " häufen sich die Briefe bei " + p.name, peak[1] + " von " + total + " datierten Schriftstücken stammen aus diesem Jahr, sonst sind es im Mittel " + Math.round(total / inLife.length) + ".", { people: [p.id], source: "Kalliope" });
    }
    for (const r of p.relations || []) { const why = impossible(r, p); if (why) push("doubt", 14, r.name + " passt nicht zu " + p.name, "Als „" + r.label + "“ geführt, aber " + why + ". Vermutlich eine Verwechslung im Datensatz.", { people: [p.id], source: r.source }); }
    const wed = (p.relations || []).filter((r) => r.kind === "family" && /Ehe/.test(r.label)).map((r) => [r, spanOf(r.label)]).filter(([, s]) => s && s[1] !== s[0]);
    for (let i = 0; i < wed.length; i += 1) for (let j = i + 1; j < wed.length; j += 1) { const [a, b] = [wed[i][1], wed[j][1]]; if (a[0] < b[1] && b[0] < a[1]) push("doubt", 9, "Zwei Ehen von " + p.name + " überschneiden sich", wed[i][0].name + " (" + wed[i][0].label + ") und " + wed[j][0].name + " (" + wed[j][0].label + ").", { people: [p.id], source: wed[i][0].source }); }
  }
  // Je Art höchstens zwölf, die stärksten zuerst.
  return Object.keys(insightKinds).map((kind) => ({ kind, title: insightKinds[kind], list: out.filter((x) => x.kind === kind).sort((a, b) => b.weight - a.weight).slice(0, 12) })).filter((g) => g.list.length);
}
