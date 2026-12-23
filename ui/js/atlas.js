// Karte: wo Personen geboren sind, gewirkt, Briefe geschrieben haben und gestorben sind.
import { $, count, dialog, esc, fail, field, toast } from "./ui.js";
import { personKey } from "./people.js";
import { baseMap, knownPlace, locate, placeEvents, placeKey, project } from "./places.js";
import { tips } from "./charts.js";

const COLORS = 3;
/** Ereignisse je Lage bündeln. `places` hält bekannte Koordinaten, `until` begrenzt das Jahr. */
export function gather(people, places, until = 0) {
  const spots = new Map(), missing = new Map(), routes = [];
  for (const p of people) {
    let last = null; const legs = new Map();
    for (const e of placeEvents(p)) {
      if (until && (!e.year || e.year > until)) continue;
      const name = knownPlace(e.place, p), at = places[placeKey(name)];
      if (!at || at.none) { if (at?.none) missing.set(name, (missing.get(name) || 0) + 1); continue; }
      if (at.hidden) continue;
      const key = at.lon.toFixed(2) + "|" + at.lat.toFixed(2), s = spots.get(key) || { key, lon: at.lon, lat: at.lat, names: new Map(), events: [], n: 0, guess: false };
      s.names.set(name, (s.names.get(name) || 0) + 1); s.events.push({ ...e, label: name }); s.n += e.n; s.guess ||= Boolean(at.guess || at.near); spots.set(key, s);
      if (e.year) { if (last && last !== key) { const k = [last, key].sort().join(">"), l = legs.get(k) || { from: last, to: key, n: 0, first: e.year, last: e.year }; l.n += 1; l.last = e.year; legs.set(k, l); } last = key; }
    }
    routes.push({ person: personKey(p), name: p.name, legs: [...legs.values()], now: last });
  }
  const list = [...spots.values()].map((s) => ({ ...s, name: [...s.names].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0][0], who: [...new Set(s.events.map((e) => e.person))] })).sort((a, b) => b.n - a.n);
  return { spots: list, routes, missing: [...missing.keys()] };
}

/** Namen, zu denen noch Koordinaten fehlen, mit GND-Nummer, wo die Quelle sie nennt. */
export function wanted(people, places) {
  const out = new Map();
  for (const p of people) for (const e of placeEvents(p)) { const name = knownPlace(e.place, p), k = placeKey(name); if (k && !places[k] && !out.has(k)) out.set(k, { name, gnd: p.placeIds?.[name] || "" }); else if (out.has(k) && !out.get(k).gnd) out.get(k).gnd = p.placeIds?.[name] || ""; }
  return [...out].map(([key, v]) => ({ key, ...v }));
}

export function atlasView(root, { people, doc, state: s, go, onLeave }) {
  const places = (doc.data.places ||= {}); s.colors ||= []; s.colors = s.colors.filter((id) => people.some((p) => personKey(p) === id));
  if (!s.colors.length) s.colors = people.filter((p) => placeEvents(p).length).slice(0, COLORS).map(personKey);
  const cls = (id) => { const i = s.colors.indexOf(id); return i < 0 ? "p0" : "p" + (i + 1); };
  const span = () => { const ys = people.flatMap((p) => placeEvents(p).map((e) => e.year)).filter(Boolean); return ys.length ? [Math.min(...ys), Math.max(...ys)] : null; };
  const years = span(); if (s.mapYear && years) s.mapYear = Math.min(years[1], Math.max(years[0], s.mapYear));
  root.insertAdjacentHTML("beforeend", '<div class="net-tools map-tools"><div class="who-colors" role="group" aria-label="Farbig zeigen, höchstens drei">' + people.map((p) => '<button type="button" class="chip" data-color="' + esc(personKey(p)) + '"><i></i>' + esc(p.name) + "</button>").join("") + "</div></div>" + (years ? '<div class="years"><button type="button" class="btn small" data-play>Abspielen</button><input type="range" min="' + years[0] + '" max="' + years[1] + '" value="' + (s.mapYear || years[1]) + '" aria-label="Bis zum Jahr"><output></output><button type="button" class="link" data-all>Ganze Zeit</button></div>' : "") +
    '<div class="net"><div class="canvas map"><svg tabindex="0" role="group" aria-label="Karte der Lebensorte"></svg><div class="zoom"><button type="button" class="icon-btn" data-z="in" aria-label="Vergrößern"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button><button type="button" class="icon-btn" data-z="out" aria-label="Verkleinern"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/></svg></button><button type="button" class="link" data-z="fit">Alles zeigen</button></div><small class="credit">Natural Earth, heutige Grenzen</small></div><aside class="net-card" aria-live="polite"></aside></div><div data-list></div>');
  const box = $(".canvas", root), svg = $(".canvas svg", root), card = $(".net-card", root), listing = $("[data-list]", root), slider = $(".years input", root), out = $(".years output", root);
  let base = null, data = gather(people, places, s.mapYear), view = s.mapView, timer = 0, alive = true, hits = [];
  const size = () => { const r = box.getBoundingClientRect(); return [r.width || 700, r.height || 500]; };
  const fit = () => {
    const [w, h] = size(), all = gather(people, places).spots.map((p) => ({ at: project([p.lon, p.lat]), n: p.n })); if (!all.length) return { x: 11.5, y: project([0, 51])[1], k: 38 };
    // Eine einzelne Reise nach Übersee soll das Bild nicht bestimmen: Es zählt, wo neun von zehn Belegen liegen.
    const total = all.reduce((t, p) => t + p.n, 0), middle = (i) => { let t = 0; return [...all].sort((a, b) => a.at[i] - b.at[i]).find((p) => (t += p.n) >= total / 2).at[i]; }, mx = middle(0), my = middle(1);
    let sum = 0; const pts = [...all].sort((a, b) => Math.hypot(a.at[0] - mx, a.at[1] - my) - Math.hypot(b.at[0] - mx, b.at[1] - my)).filter((p) => { const keep = sum < total * 0.92 || Math.hypot(p.at[0] - mx, p.at[1] - my) < 9; sum += p.n; return keep; }).map((p) => p.at);
    const ends = (i) => [Math.min(...pts.map((p) => p[i])), Math.max(...pts.map((p) => p[i]))], [x0, x1] = ends(0), [y0, y1] = ends(1);
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, k: Math.min(150, Math.max(4, Math.min((w - 130) / Math.max(1.5, x1 - x0), (h - 110) / Math.max(1.5, y1 - y0)))) };
  };
  const radius = (n) => Math.min(24, 4.5 + Math.sqrt(n) * 1.7);
  const frame = () => {
    if (!base || !alive) return; const [w, h] = size(), X = (lon) => w / 2 + (lon - view.x) * view.k, Y = (y) => h / 2 + (y - view.y) * view.k; s.mapView = view;
    const at = new Map(data.spots.map((p) => { const q = project([p.lon, p.lat]); return [p.key, [X(q[0]), Y(q[1])]]; }));
    let marks = "";
    for (const r of data.routes) { const c = cls(r.person); if (c === "p0") continue; for (const l of r.legs) { const a = at.get(l.from), b = at.get(l.to); if (!a || !b) continue; const dx = b[0] - a[0], dy = b[1] - a[1], bend = 0.09 * (s.colors.indexOf(r.person) + 1); marks += '<path class="leg ' + c + '" style="stroke-width:' + Math.min(4.5, 1.2 + Math.sqrt(l.n) * 0.7).toFixed(1) + '" d="M' + a.map((v) => v.toFixed(1)) + "Q" + [(a[0] + b[0]) / 2 - dy * bend, (a[1] + b[1]) / 2 + dx * bend].map((v) => v.toFixed(1)) + " " + b.map((v) => v.toFixed(1)) + '" data-tip="' + esc(r.name + "\n" + (l.first === l.last ? l.first : l.first + " bis " + l.last) + ", " + count(l.n, "Wechsel", "Wechsel")) + '"/>'; } }
    const taken = data.spots.map((p) => { const [x, y] = at.get(p.key), r = radius(p.n); return [x - r, y - r, x + r, y + r]; }); hits = [];
    for (const p of data.spots) {
      const [x, y] = at.get(p.key), r = radius(p.n); if (x < -30 || y < -30 || x > w + 30 || y > h + 30) continue; hits.push(p.key);
      const own = s.colors.filter((id) => p.who.includes(id)), others = p.who.length - own.length, fill = own.length === 1 ? cls(own[0]) : own.length ? "mix" : "p0", name = p.name.replace(/\s*\(.*$/, ""), tw = name.length * 6.7;
      const spot = [["start", r + 5, 4], ["end", -r - 5, 4], ["middle", 0, r + 14], ["middle", 0, -r - 6]].find(([a, sx, sy]) => { const l = x + sx - (a === "end" ? tw : a === "middle" ? tw / 2 : 0), t = y + sy - 11; return !taken.some((b) => l < b[2] && l + tw > b[0] && t < b[3] && t + 14 > b[1]) && l > 2 && l + tw < w - 2; });
      if (spot) { const l = x + spot[1] - (spot[0] === "end" ? tw : spot[0] === "middle" ? tw / 2 : 0); taken.push([l, y + spot[2] - 11, l + tw, y + spot[2] + 3]); }
      const parts = own.length > 1 ? own.map((id, i) => { const a = (2 * Math.PI * i) / own.length - Math.PI / 2, b = (2 * Math.PI * (i + 1)) / own.length - Math.PI / 2, q = r - 1; return '<path class="slice ' + cls(id) + '" d="M0 0L' + (q * Math.cos(a)).toFixed(1) + " " + (q * Math.sin(a)).toFixed(1) + "A" + q + " " + q + " 0 0 1 " + (q * Math.cos(b)).toFixed(1) + " " + (q * Math.sin(b)).toFixed(1) + 'Z"/>'; }).join("") : "";
      const here = s.mapYear && data.routes.some((q) => q.now === p.key && s.colors.includes(q.person));
      marks += '<g class="spot ' + fill + (p.key === s.spot ? " sel" : "") + (here ? " here" : "") + '" data-spot="' + p.key + '" tabindex="0" role="button" aria-label="' + esc(p.name) + '" transform="translate(' + x.toFixed(1) + " " + y.toFixed(1) + ')" data-tip="' + esc(p.name + "\n" + [...new Set(p.events.map((e) => e.name))].slice(0, 6).join("\n")) + '"><circle class="hit-area" r="' + Math.max(15, r + 4) + '"/><circle class="dot" r="' + r.toFixed(1) + '"/>' + parts + (spot ? '<text class="name" x="' + spot[1].toFixed(1) + '" y="' + spot[2].toFixed(1) + '" style="text-anchor:' + spot[0] + '">' + esc(name) + "</text>" : "") + "</g>";
    }
    svg.setAttribute("viewBox", "0 0 " + w + " " + h);
    const g = $(".ground", svg), move = "translate(" + X(0) + " " + Y(0) + ") scale(" + view.k + ")";
    if (g) { g.setAttribute("transform", move); g.classList.toggle("near", view.k > 24); $(".marks", svg).innerHTML = marks; }
    else svg.innerHTML = '<defs><clipPath id="far"><path clip-rule="evenodd" d="' + base.hole + '"/></clipPath></defs><g class="ground' + (view.k > 24 ? " near" : "") + '" transform="' + move + '"><g clip-path="url(#far)"><path class="land" d="' + base.world + '"/><path class="border" d="' + base.worldBorders + '"/></g><path class="land bare" d="' + base.land + '"/><path class="coast" d="' + base.coast + '"/><path class="stream" d="' + base.streams + '"/><path class="river" d="' + base.rivers + '"/><path class="border" d="' + base.borders + '"/></g><g class="marks">' + marks + "</g>";
  };
  const describe = () => {
    const p = data.spots.find((x) => x.key === s.spot);
    if (!p) { const shared = data.spots.filter((x) => x.who.length > 1).sort((a, b) => b.who.length - a.who.length || b.n - a.n).slice(0, 7); card.innerHTML = "<h2>" + (data.spots.length ? count(data.spots.length, "Ort", "Orte") + (s.mapYear ? " bis " + s.mapYear : "") : "Noch keine Orte") + '</h2><p class="soft">Kreise wachsen mit der Zahl der Belege. Linien verbinden datierte Aufenthalte in zeitlicher Folge, nicht den gereisten Weg.</p>' + (shared.length ? "<h3>Orte mehrerer Personen</h3><ul>" + shared.map((x) => '<li><button type="button" class="link" data-to="' + x.key + '">' + esc(x.name) + "</button> <small>" + x.who.length + "</small></li>").join("") + "</ul>" : "") + "<h3>Am häufigsten belegt</h3><ul>" + data.spots.slice(0, 8).map((x) => '<li><button type="button" class="link" data-to="' + x.key + '">' + esc(x.name) + "</button> <small>" + x.n + "</small></li>").join("") + "</ul>"; return; }
    const near = [...p.names.keys()].map((n) => places[placeKey(n)]).filter((x) => x?.near || x?.guess);
    card.innerHTML = '<h2 class="work">' + esc(p.name) + "</h2>" + (p.names.size > 1 ? "<p>" + esc([...p.names.keys()].slice(1, 5).join(", ")) + "</p>" : "") + p.who.map((id) => { const ev = p.events.filter((e) => e.person === id), who = people.find((x) => personKey(x) === id); return '<h3><i class="' + cls(id) + '"></i><button type="button" class="link quiet" data-goto="' + esc(who.id) + '">' + esc(ev[0].name) + '</button></h3><ul class="stay">' + ev.slice(0, 14).map((e) => "<li><span>" + (e.year || "o. J.") + "</span> " + esc(e.text.replace(/^(seit |ab |um )?\d{4}(\s*[-–\/]\s*\d{2,4})?:?\s*/i, "")) + "</li>").join("") + (ev.length > 14 ? "<li>und " + (ev.length - 14) + " weitere</li>" : "") + "</ul>"; }).join("") + (near.length ? '<p class="soft">' + (near[0].near ? "Die Lage ist die von " + esc(near[0].near) + "." : "Die Lage wurde über den Namen gefunden (" + esc(near[0].as || p.name) + ").") + "</p>" : "") + '<button type="button" class="link" data-fix>Lage berichtigen</button>';
  };
  const drawListing = () => {
    const doubt = [...new Set(people.flatMap((p) => placeEvents(p).map((e) => knownPlace(e.place, p))))].filter((n) => places[placeKey(n)]?.unsure && !places[placeKey(n)].hidden);
    listing.innerHTML = (doubt.length ? '<p class="note-line">Mehrere Orte heißen so, bitte prüfen: ' + doubt.map((n) => '<button type="button" class="link" data-set="' + esc(n) + '">' + esc(n) + "</button>").join(", ") + "</p>" : "") + (data.missing.length ? '<p class="soft">Ohne Lage in der GND: ' + data.missing.slice(0, 14).map((n) => '<button type="button" class="link" data-set="' + esc(n) + '">' + esc(n) + "</button>").join(", ") + (data.missing.length > 14 ? " und " + (data.missing.length - 14) + " weitere" : "") + ".</p>" : "") +
      '<details class="net-table"><summary>Alle Orte als Liste</summary><div class="table-scroll"><table><thead><tr><th>Ort</th><th>Personen</th><th>Belege</th><th>Zeitraum</th></tr></thead><tbody>' + data.spots.map((p) => { const ys = p.events.map((e) => e.year).filter(Boolean); return '<tr><th scope="row">' + esc(p.name) + "</th><td>" + esc([...new Set(p.events.map((e) => e.name))].join(", ")) + "</td><td>" + p.n + "</td><td>" + (ys.length ? [...new Set([Math.min(...ys), Math.max(...ys)])].join("–") : "") + "</td></tr>"; }).join("") + "</tbody></table></div></details>";
  };
  const paintColors = () => root.querySelectorAll("[data-color]").forEach((b) => { b.classList.remove("p0", "p1", "p2", "p3"); b.classList.add(cls(b.dataset.color)); b.setAttribute("aria-pressed", String(s.colors.includes(b.dataset.color))); });
  const update = () => { data = gather(people, places, s.mapYear); if (out) { out.textContent = s.mapYear ? "bis " + s.mapYear : "ganze Zeit"; } frame(); describe(); drawListing(); };
  const fix = (name) => { const old = places[placeKey(name)] || {}; dialog({ title: "Lage von " + name, intro: "Breite und Länge in Grad, zum Beispiel aus OpenStreetMap kopiert. Leer lassen blendet den Ort aus.", actions: [["Speichern", "ok"]], body: field("Breite, Länge", "at", old.lat ? old.lat + ", " + old.lon : "", 'placeholder="51.1523, 11.8098"'), submit: (d) => { const m = /(-?\d+[.,]?\d*)[\s,;]+(-?\d+[.,]?\d*)/.exec(d.at.trim()); if (d.at.trim() && !m) { toast("Bitte zwei Zahlen eintragen.", { error: true }); return false; } const n = m && [m[1], m[2]].map((v) => Number(v.replace(",", "."))); if (n && (Math.abs(n[0]) > 85 || Math.abs(n[1]) > 180)) { toast("Diese Koordinaten gibt es nicht.", { error: true }); return false; } places[placeKey(name)] = n ? { name, lat: n[0], lon: n[1], own: true } : { ...old, name, lat: old.lat || 0, lon: old.lon || 0, hidden: true }; doc.touch(200); s.spot = ""; update(); } }); };
  const stop = () => { clearInterval(timer); timer = 0; const b = $("[data-play]", root); if (b) b.textContent = "Abspielen"; };

  const click = (e) => {
    const t = (q) => e.target.closest(q); let b;
    if ((b = t("[data-to]"))) { s.spot = b.dataset.to; const p = data.spots.find((x) => x.key === s.spot), q = project([p.lon, p.lat]); view = { x: q[0], y: q[1], k: Math.max(view.k, 40) }; frame(); describe(); }
    else if (t("[data-fix]")) fix(data.spots.find((x) => x.key === s.spot).name);
    else if ((b = t("[data-set]"))) fix(b.dataset.set);
    else if ((b = t("[data-color]"))) { const id = b.dataset.color; if (s.colors.includes(id)) s.colors = s.colors.filter((x) => x !== id); else s.colors = [...s.colors, id].slice(-COLORS); paintColors(); frame(); describe(); }
    else if (t("[data-all]")) { stop(); s.mapYear = 0; slider.value = slider.max; update(); }
    else if (t("[data-play]")) { if (timer) return stop(); t("[data-play]").textContent = "Anhalten"; if (!s.mapYear || s.mapYear >= years[1]) s.mapYear = years[0]; timer = setInterval(() => { if (!root.isConnected || !alive) return stop(); if (s.mapYear >= years[1]) return stop(); s.mapYear += 1; slider.value = s.mapYear; update(); }, 260); }
    else if ((b = t("[data-z]"))) { if (b.dataset.z === "fit") { view = fit(); s.spot = ""; describe(); } else view = { ...view, k: Math.min(900, Math.max(2, view.k * (b.dataset.z === "in" ? 1.5 : 1 / 1.5))) }; frame(); }
  };
  root.addEventListener("click", click);
  if (slider) slider.oninput = () => { stop(); s.mapYear = Number(slider.value); update(); };
  let drag = null; const spotAt = (e) => e.target.closest?.(".spot")?.dataset.spot;
  const select = (k) => { s.spot = s.spot === k ? "" : k; frame(); describe(); };
  svg.addEventListener("wheel", (e) => { e.preventDefault(); const r = svg.getBoundingClientRect(), px = e.clientX - r.left - r.width / 2, py = e.clientY - r.top - r.height / 2, k = Math.min(900, Math.max(2, view.k * (e.deltaY > 0 ? 1 / 1.2 : 1.2))); view = { x: view.x + px / view.k - px / k, y: view.y + py / view.k - py / k, k }; frame(); }, { passive: false });
  svg.addEventListener("pointerdown", (e) => { drag = { x: e.clientX, y: e.clientY, view: { ...view }, id: spotAt(e), moved: false }; svg.setPointerCapture(e.pointerId); });
  svg.addEventListener("pointermove", (e) => { if (!drag) return; if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return; drag.moved = true; view = { ...view, x: drag.view.x - (e.clientX - drag.x) / view.k, y: drag.view.y - (e.clientY - drag.y) / view.k }; frame(); });
  svg.addEventListener("pointerup", () => { const d = drag; drag = null; if (d && !d.moved) { if (d.id) select(d.id); else if (s.spot) select(s.spot); } });
  svg.addEventListener("keydown", (e) => { const id = spotAt(e); if (id && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); select(id); svg.querySelector('[data-spot="' + id + '"]')?.focus(); } if (e.key === "+") { view.k *= 1.3; frame(); } if (e.key === "-") { view.k /= 1.3; frame(); } });
  const watch = new ResizeObserver(() => frame()); watch.observe(box);
  onLeave(() => { alive = false; stop(); watch.disconnect(); root.removeEventListener("click", click); });
  paintColors(); update(); tips(root);

  (async () => {
    base = await baseMap(); if (!alive) return; const had = data.spots.length; view ||= fit(); update();
    const todo = wanted(people, places); if (!todo.length) return;
    const busy = $("[data-busy]", root); let done = 0, broken = 0; const queue = [...todo], tell = () => { if (busy) busy.innerHTML = '<p class="working" role="status"><span></span><b>Orte werden in der GND nachgeschlagen, ' + done + " von " + todo.length + "</b></p>"; }; tell();
    await Promise.all([...Array(5)].map(async () => { while (queue.length && alive && broken < 6) { const w = queue.shift(); try { places[w.key] = await locate(w.name, w.gnd); } catch { broken += 1; } done += 1; if (alive && done % 6 === 0) { tell(); if (!had) view = fit(); update(); } } }));
    doc.touch(300); if (!alive) return; if (busy) busy.innerHTML = broken ? '<p class="note-line">Einige Orte ließen sich gerade nicht nachschlagen. Beim nächsten Öffnen wird es noch einmal versucht.</p>' : ""; if (!had) view = fit(); update();
  })().catch(fail);
}
