// Personen eines Projekts: Netz, Verzeichnis und Artikel.
import { $, $$, area, choice, confirmDialog, count, dialog, download, esc, fail, field, fileName, href, icon, menu, toast } from "./ui.js";
import { loadMaterial, projectById, vaultDocument } from "./store.js";
import { clean, fold } from "./names.js";
import { findAuthors } from "./works.js";
import { atlasView } from "./atlas.js";
import { drawLives, inYear, lifeRow } from "./lifetimes.js";
import { discover } from "./insights.js";
import { pressFor } from "./press.js";
import { fetchPerson, kinds, literatureAbout, mergeRelations, personKey, plainName } from "./people.js";
import { activeIn, buildGraph, drawGraph, layout, materialPeople, path, titlesAbout, titlesBy, toEdgeCsv, toGraphml, yearSpan } from "./network.js";
import { buildArticle, germanDate, lifeLine, toMarkdown } from "./article.js";
import { openItem, take } from "./material.js";
import { tips } from "./charts.js";

const views = new Map();
const spinner = (text) => '<p class="working" role="status"><span></span><b>' + esc(text) + "</b></p>";

export async function personsView(root, projectId, open = "") {
  const doc = await vaultDocument(projectId, "personen").load(), project = projectById(projectId), base = "#/p/" + projectId + "/personen";
  let material = await loadMaterial(projectId), alive = true, cleanup = [];
  const s = views.get(projectId) || { show: Object.fromEntries(Object.keys(kinds).map((k) => [k, true])), min: 2, selected: "", spots: new Map(), zoom: null, from: "", to: "", trail: null, year: 0 }; views.set(projectId, s);
  const people = () => doc.data.people, byId = (id) => people().find((p) => p.id === id);
  const knownAs = (r) => people().find((p) => (r.gnd && p.gnd === r.gnd) || fold(p.name) === fold(r.name));
  const save = (p) => { p.changedAt = new Date().toISOString(); const i = people().findIndex((x) => x.id === p.id); if (i < 0) people().push(p); else people()[i] = p; doc.data.removed = (doc.data.removed || []).filter((id) => id !== p.id); doc.touch(300); };

  /* --- Aufnehmen --------------------------------------------------------- */
  const busy = (text) => { const b = $("[data-busy]", root); if (b) b.innerHTML = text ? spinner(text) : ""; };
  const collect = async (gnd, old = {}) => {
    const p = await fetchPerson(gnd, { progress: (m) => busy(m) });
    // Eigene Angaben und Beziehungen überstehen das Auffrischen.
    const own = (old.relations || []).filter((r) => r.own);
    const person = { ...p, id: old.id || "g" + gnd, note: old.note || "", own: old.own || "", relations: [...p.relations, ...own], addedAt: old.addedAt || new Date().toISOString() };
    save(person); busy("");
    if (p.issues.length) toast("Unvollständig: " + p.issues[0], { error: true });
    return person;
  };
  const manual = (name = "", p = null) => dialog({
    title: p ? "Angaben zu " + p.name : "Person von Hand anlegen", intro: p ? "" : "Für Menschen, die in keiner Normdatei stehen.", actions: [["Speichern", "ok"]],
    body: field("Name", "name", p?.name || name, "required autofocus") + '<div class="grid-2">' + field("Geboren", "born", p?.born?.date || "", 'placeholder="1869 oder 1869-06-10"') + field("in", "bornPlace", p?.born?.place || "") + field("Gestorben", "died", p?.died?.date || "") + field("in", "diedPlace", p?.died?.place || "") + "</div>" + field("Berufe, mit Komma", "jobs", (p?.jobs || []).join(", ")) + field("Orte, mit Komma", "places", (p?.places || []).join(", ")) + area("Lebenslauf", "info", (p?.info || []).join("; "), 3, 'placeholder="1894 Gründer einer Malschule; 1901 nach Saaleck"'),
    submit: (d) => { const split = (v) => v.split(",").map(clean).filter(Boolean), person = { ...(p || { id: "n" + fold(d.name).replace(/ /g, "-"), gnd: "", kind: "person", relations: [], variants: [], links: [], addedAt: new Date().toISOString() }), name: clean(d.name), born: { date: clean(d.born), place: clean(d.bornPlace) }, died: { date: clean(d.died), place: clean(d.diedPlace) }, jobs: split(d.jobs), places: split(d.places), info: clean(d.info) ? [clean(d.info)] : [] }; if (!p && byId(person.id)) { toast("Diese Person gibt es schon."); } else save(person); go(person.id); }
  });
  /** Name zu einer Person machen: eindeutige Treffer sofort, sonst nachfragen. */
  const add = async (name, gnd = "") => {
    const known = knownAs({ name, gnd }); if (known) return go(known.id);
    if (gnd) return go((await collect(gnd)).id);
    busy("„" + name + "“ wird in der GND gesucht");
    let found = []; try { found = await findAuthors({ name }); } finally { busy(""); }
    const sure = found.filter((c) => c.score > 0.97);
    if (sure.length === 1 && found.filter((c) => c.score > 0.8).length === 1) return go((await collect(sure[0].gnd)).id);
    const works = materialPeople(material).find((m) => m.key === fold(name));
    dialog({
      title: "Wer ist „" + name + "“?", wide: true, actions: [["Abbrechen", ""]], intro: works ? "Im Projekt steht der Name bei „" + (works.wrote[0] || works.about[0]).title + "“." : "",
      body: (found.length ? found.map((c) => '<button type="button" class="candidate" data-gnd="' + esc(c.gnd) + '"><strong class="work">' + esc(plainName(c.name)) + "</strong><span>" + esc([c.life, c.about].filter(Boolean).join(", ") || "ohne nähere Angaben") + "</span><small>GND " + esc(c.gnd) + "</small></button>").join("") : "<p>Die GND kennt niemanden mit diesem Namen.</p>") + '<button type="button" class="link" data-manual>Von Hand anlegen</button>',
      ready: (form, close) => { form.addEventListener("click", (e) => { const b = e.target.closest("[data-gnd],[data-manual]"); if (!b) return; close(); if (b.dataset.gnd) collect(b.dataset.gnd).then((p) => go(p.id)).catch((x) => { busy(""); fail(x); }); else manual(name); }); }
    });
  };
  const go = (id = "") => { const target = base + (id ? "/" + encodeURIComponent(id) : ""); if (location.hash === target) draw(); else location.hash = target; };
  const relate = (p) => {
    const others = people().filter((x) => x.id !== p.id);
    dialog({
      title: "Beziehung von " + p.name + " eintragen", actions: [["Eintragen", "ok"]],
      body: '<label class="field"><span>Zu wem?</span><input name="name" list="people-names" required autofocus></label><datalist id="people-names">' + others.map((x) => "<option>" + esc(x.name) + "</option>").join("") + '</datalist><div class="grid-2">' + choice("Art", "kind", { family: kinds.family, work: kinds.work, org: "Institution", letters: "Brief" }, "work") + field("Genauer", "label", "", 'placeholder="Patenonkel, Auftraggeber, 1904"') + "</div>" + field("Beleg", "source", "", 'placeholder="Stadtarchiv Naumburg, Sign. …"'),
      submit: (d) => { const other = knownAs({ name: clean(d.name) }); p.relations = mergeRelations([...(p.relations || []), { name: clean(d.name), gnd: other?.gnd || "", kind: d.kind, label: clean(d.label) || (d.kind === "letters" ? "Briefe" : kinds[d.kind]), source: clean(d.source) || "Eigene Angabe", own: true, ...(d.kind === "letters" ? { count: 1, sent: 1, got: 0, years: [] } : {}) }]); save(p); draw(); }
    });
  };

  /* --- Kopf -------------------------------------------------------------- */
  const suggestions = () => materialPeople(material).filter((m) => !knownAs(m)).slice(0, 10);
  const tabs = [["", "netz", "Netz"], ["/zeit", "zeit", "Zeit"], ["/karte", "karte", "Karte"], ["/funde", "funde", "Entdeckungen"], ["/alle", "alle", "Verzeichnis"]];
  const head = (active) => '<div class="people-head"><nav class="mode-tabs" aria-label="Ansicht">' + tabs.map(([to, id, name]) => '<a href="' + base + to + '"' + (active === id ? ' aria-current="page"' : "") + ">" + name + "</a>").join("") + "</nav>" + '<form class="add-person"><input name="name" placeholder="Name oder GND-Nummer" aria-label="Person hinzufügen" autocomplete="off" required><button class="btn" type="submit">' + icon("plus") + "Person</button></form></div><div data-busy></div>";
  const chips = (list, label) => (list.length ? '<div class="suggest"><span>' + label + '</span><div class="chips">' + list.map((m) => '<button type="button" class="chip" data-add-name="' + esc(m.name) + '" data-add-gnd="' + esc(m.gnd) + '" title="' + esc([m.wrote.length && count(m.wrote.length, "Titel verfasst", "Titel verfasst"), m.about.length && count(m.about.length, "Fund", "Funde")].filter(Boolean).join(", ")) + '">+ ' + esc(m.name) + " <small>" + (m.wrote.length + m.about.length) + "</small></button>").join("") + "</div></div>" : "");
  const wire = () => {
    $(".add-person", root).onsubmit = (e) => { e.preventDefault(); const v = clean(e.target.elements.name.value), gnd = /^(?:.*gnd\/)?([0-9]{6,}-?[0-9X])$/i.exec(v)?.[1]; if (v) add(gnd ? "" : v, gnd).catch((x) => { busy(""); fail(x); }); };
    root.onclick = (e) => {
      const b = e.target.closest("[data-add-name],[data-goto],[data-item]"); if (!b) return;
      if (b.dataset.addName !== undefined) { e.preventDefault(); add(b.dataset.addName, b.dataset.addGnd).catch((x) => { busy(""); fail(x); }); }
      else if (b.dataset.goto) go(b.dataset.goto);
      else { const i = material.find((m) => m.id === b.dataset.item); if (i) openItem(projectId, i); }
    };
  };

  /* --- Verzeichnis ------------------------------------------------------- */
  const portrait = (p, cls = "") => (p.image?.thumb ? '<img class="' + cls + '" src="' + href(p.image.thumb) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : '<span class="' + cls + ' blank-face">' + esc(p.name.split(" ").map((w) => w[0]).filter((c) => /\p{Lu}/u.test(c)).slice(0, 2).join("")) + "</span>");
  const drawIndex = () => {
    const list = [...people()].sort((a, b) => a.name.split(" ").pop().localeCompare(b.name.split(" ").pop(), "de"));
    root.innerHTML = head("alle") + (list.length ? '<ul class="people-list">' + list.map((p) => '<li><a href="' + base + "/" + encodeURIComponent(p.id) + '">' + portrait(p, "face") + '<span><strong class="work">' + esc(p.name) + "</strong><small>" + esc([lifeLine(p), (p.jobs || []).slice(0, 3).join(", ")].filter(Boolean).join(", ")) + "</small><small>" + esc(count((p.relations || []).length, "Beziehung", "Beziehungen")) + "</small></span></a></li>").join("") + "</ul>" : '<p class="soft">Noch niemand aufgenommen.</p>') + chips(suggestions(), "Kommen im Material vor");
    wire();
  };

  /* --- Netz -------------------------------------------------------------- */
  const drawNet = () => {
    cleanup.splice(0).forEach((f) => f());
    if (!people().length) {
      root.innerHTML = head("netz") + '<div class="empty"><h2>Wer gehört zu Ihrer Frage?</h2><p>Nehmen Sie eine Person auf. Familie, Lehrer, Mitgliedschaften und Briefpartner kommen aus GND, Wikidata, Kalliope und correspSearch dazu, und jede Person bekommt einen Artikel mit Belegen.</p></div>' + chips(suggestions(), "Kommen im Material vor");
      return wire();
    }
    const graph = layout(buildGraph(people(), material, { show: s.show, min: s.min }), { fixed: s.spots }); graph.nodes.forEach((v) => s.spots.set(v.id, [v.x, v.y]));
    const names = [...graph.nodes].sort((a, b) => a.name.localeCompare(b.name, "de")), pick = (name, value, label) => '<select data-end="' + name + '" aria-label="' + label + '"><option value="">' + label + "</option>" + names.map((v) => '<option value="' + esc(v.id) + '"' + (v.id === value ? " selected" : "") + ">" + esc(v.name) + "</option>").join("") + "</select>";
    if (!graph.nodes.some((v) => v.id === s.selected)) s.selected = "";
    s.trail = s.from && s.to && s.from !== s.to ? path(graph, s.from, s.to) : null;
    const n = (k) => graph.edges.filter((e) => e.kind === k).length;
    const span = yearSpan(graph); if (!span) s.year = 0; else if (s.year) s.year = Math.min(span[1], Math.max(span[0], s.year));
    const yearBar = span ? '<div class="years"><button type="button" class="btn small" data-play>Abspielen</button><input type="range" min="' + span[0] + '" max="' + span[1] + '" value="' + (s.year || span[1]) + '" aria-label="Verbindungen im Jahr"><output></output><button type="button" class="link" data-all-years>Ganze Zeit</button></div>' : "";
    root.innerHTML = head("netz") + '<div class="net-tools"><div class="kinds" role="group" aria-label="Beziehungen zeigen">' + Object.entries(kinds).map(([k, v]) => '<label class="k-' + k + '"><input type="checkbox" data-kind="' + k + '"' + (s.show[k] ? " checked" : "") + '><svg width="26" height="8" aria-hidden="true"><path d="M1 4H25"/></svg>' + esc(v) + (s.show[k] ? " <small>" + n(k) + "</small>" : "") + "</label>").join("") + '</div><label class="inline">Briefpartner ab <input type="range" min="1" max="20" value="' + s.min + '" data-min><output>' + s.min + '</output> Briefen</label><div class="trail">' + pick("from", s.from, "Verbindung von") + pick("to", s.to, "zu") + "</div>" + '<button type="button" class="btn plain" data-export>Ausgeben</button></div>' +
      yearBar +
      (s.from && s.to && !s.trail && s.from !== s.to ? '<p class="note-line">Zwischen beiden gibt es in diesem Netz keine Verbindung.</p>' : "") +
      '<div class="net"><div class="canvas"><svg tabindex="0" role="group" aria-label="Personennetz mit ' + graph.nodes.length + ' Knoten"></svg><div class="zoom"><button type="button" class="icon-btn" data-z="in" aria-label="Vergrößern">' + icon("plus") + '</button><button type="button" class="icon-btn" data-z="out" aria-label="Verkleinern"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/></svg></button><button type="button" class="link" data-z="fit">Alles zeigen</button></div></div><aside class="net-card" aria-live="polite"></aside></div>' +
      (graph.hidden ? '<p class="soft">' + graph.hidden + " schwächer verbundene Knoten sind ausgeblendet. Weniger Beziehungsarten oder eine höhere Zahl an Briefen machen Platz.</p>" : "") + chips(suggestions(), "Kommen im Material vor") +
      '<details class="net-table"><summary>Alle Verbindungen als Liste</summary><div class="table-scroll"><table><thead><tr><th>Von</th><th>Zu</th><th>Beziehung</th><th>Quelle</th></tr></thead><tbody>' + graph.edges.map((e) => { const at = (id) => graph.nodes.find((v) => v.id === id)?.name; return "<tr><th scope=\"row\">" + esc(at(e.a)) + "</th><td>" + esc(at(e.b)) + "</td><td>" + esc(e.labels.slice(0, 3).join("; ")) + "</td><td>" + esc(e.source) + "</td></tr>"; }).join("") + "</tbody></table></div></details>";
    wire(); tips(root);
    const svg = $(".canvas svg", root), card = $(".net-card", root);
    const paint = () => { const d = drawGraph(graph, { selected: s.selected, trail: s.trail, year: s.year }); svg.innerHTML = d.svg; $$(".edge", svg).forEach((g) => { const e = graph.edges[g.dataset.e], at = (id) => graph.nodes.find((v) => v.id === id).name; g.dataset.tip = at(e.a) + " und " + at(e.b) + "\n" + e.labels.slice(0, 5).join("\n") + (e.source ? "\nQuelle: " + e.source : ""); }); return d.box; };
    const box = paint(); let view = s.zoom || box; const frame = () => { svg.setAttribute("viewBox", view.map((v) => v.toFixed(1)).join(" ")); s.zoom = view; }; frame();
    const describe = () => {
      if (s.trail && !s.selected) { const at = (id) => graph.nodes.find((v) => v.id === id).name; let here = s.from; card.innerHTML = "<h2>Verbindung über " + count(s.trail.length, "Schritt", "Schritte") + '</h2><ol class="route">' + s.trail.map((e) => { const next = e.a === here ? e.b : e.a, html = "<li><strong>" + esc(at(here)) + "</strong><small>" + esc(e.labels[0]) + "</small></li>"; here = next; return html; }).join("") + "<li><strong>" + esc(at(s.to)) + "</strong></li></ol>"; return; }
      const v = graph.nodes.find((x) => x.id === s.selected);
      if (!v) { const top = [...graph.nodes].filter((x) => !x.org).sort((a, b) => b.degree - a.degree).slice(0, 6), bridge = [...graph.nodes].filter((x) => !x.core && x.degree > 1).sort((a, b) => b.degree - a.degree).slice(0, 6); card.innerHTML = "<h2>" + count(graph.nodes.length, "Knoten", "Knoten") + ", " + count(graph.edges.length, "Verbindung", "Verbindungen") + '</h2><p class="soft">Klicken wählt aus, Ziehen verschiebt, das Mausrad vergrößert.</p>' + (people().length > 1 && bridge.length ? "<h3>Verbinden mehrere Personen</h3><ul>" + bridge.map((x) => '<li><button type="button" class="link" data-sel="' + esc(x.id) + '">' + esc(x.name) + "</button> <small>" + x.degree + "</small></li>").join("") + "</ul>" : "") + "<h3>Am stärksten vernetzt</h3><ul>" + top.map((x) => '<li><button type="button" class="link" data-sel="' + esc(x.id) + '">' + esc(x.name) + "</button> <small>" + x.degree + "</small></li>").join("") + "</ul>"; return; }
      const mine = graph.edges.filter((e) => e.a === v.id || e.b === v.id).map((e) => [graph.nodes.find((x) => x.id === (e.a === v.id ? e.b : e.a)), e]).sort((a, b) => b[1].weight - a[1].weight), p = v.person;
      card.innerHTML = (p ? portrait(p, "face big") : "") + '<h2 class="work">' + esc(v.name) + "</h2>" + (p ? "<p>" + esc([lifeLine(p), (p.jobs || []).slice(0, 3).join(", ")].filter(Boolean).join(", ")) + "</p>" : v.org ? "<p>Institution</p>" : "") + '<div class="btn-row">' + (p ? '<button type="button" class="btn" data-goto="' + esc(p.id) + '">Artikel lesen</button>' : v.org ? "" : '<button type="button" class="btn" data-add-name="' + esc(v.name) + '" data-add-gnd="' + esc(v.gnd) + '">Aufnehmen und erweitern</button>') + '</div><ul class="ties">' + mine.slice(0, 40).map(([x, e]) => '<li class="k-' + e.kind + '"><button type="button" class="link quiet" data-sel="' + esc(x.id) + '">' + esc(x.name) + "</button><small>" + esc(e.labels[0]) + (e.labels.length > 1 ? " und " + (e.labels.length - 1) + " weitere" : "") + "</small></li>").join("") + "</ul>";
    };
    describe();
    // Netz im Zeitverlauf: gleiche Lage, aber nur die Verbindungen des gewählten Jahres treten hervor.
    if (span) {
      const slider = $(".years input", root), out = $(".years output", root), play = $("[data-play]", root); let timer = 0;
      const show = () => { const on = s.year ? graph.edges.filter((e) => activeIn(e, s.year)).length : 0; out.textContent = s.year ? s.year + ": " + count(on, "Verbindung", "Verbindungen") : "ganze Zeit"; paint(); };
      const stop = () => { clearInterval(timer); timer = 0; play.textContent = "Abspielen"; }; cleanup.push(stop);
      slider.oninput = () => { stop(); s.year = Number(slider.value); show(); };
      $("[data-all-years]", root).onclick = () => { stop(); s.year = 0; slider.value = slider.max; show(); };
      play.onclick = () => { if (timer) return stop(); play.textContent = "Anhalten"; if (!s.year || s.year >= span[1]) s.year = span[0]; timer = setInterval(() => { if (!root.isConnected || s.year >= span[1]) return stop(); s.year += 1; slider.value = s.year; show(); }, 420); show(); };
      show();
    }
    const select = (id) => { s.selected = s.selected === id ? "" : id; paint(); describe(); };
    card.addEventListener("click", (e) => { const b = e.target.closest("[data-sel]"); if (b) { s.selected = ""; select(b.dataset.sel); } });
    const at = (e) => { const r = svg.getBoundingClientRect(), k = Math.max(view[2] / r.width, view[3] / r.height); return [view[0] + view[2] / 2 + (e.clientX - r.left - r.width / 2) * k, view[1] + view[3] / 2 + (e.clientY - r.top - r.height / 2) * k, k]; };
    const zoom = (f, cx = view[0] + view[2] / 2, cy = view[1] + view[3] / 2) => { const w = Math.min(box[2] * 2.5, Math.max(160, view[2] * f)), k = w / view[2]; view = [cx - (cx - view[0]) * k, cy - (cy - view[1]) * k, view[2] * k, view[3] * k]; frame(); };
    svg.addEventListener("wheel", (e) => { e.preventDefault(); const [x, y] = at(e); zoom(e.deltaY > 0 ? 1.15 : 1 / 1.15, x, y); }, { passive: false });
    let drag = null;
    svg.addEventListener("pointerdown", (e) => { const g = e.target.closest(".node"), [x, y] = at(e); drag = { id: g?.dataset.n, x, y, sx: e.clientX, sy: e.clientY, moved: false, view: [...view] }; svg.setPointerCapture(e.pointerId); });
    svg.addEventListener("pointermove", (e) => {
      if (!drag) return; if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 5) return;
      drag.moved = true; const [x, y, k] = at(e);
      if (drag.id) { const v = graph.nodes.find((n) => n.id === drag.id); v.x = x; v.y = y; s.spots.set(v.id, [x, y]); paint(); }
      else { view = [drag.view[0] - (e.clientX - drag.sx) * k, drag.view[1] - (e.clientY - drag.sy) * k, view[2], view[3]]; frame(); }
    });
    svg.addEventListener("pointerup", () => { const d = drag; drag = null; if (d && !d.moved) { if (d.id) select(d.id); else if (s.selected) select(s.selected); } });
    svg.addEventListener("dblclick", (e) => { const id = e.target.closest(".node")?.dataset.n, v = graph.nodes.find((n) => n.id === id); if (v?.person) go(v.person.id); });
    svg.addEventListener("keydown", (e) => { const id = e.target.closest?.(".node")?.dataset.n; if (id && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); select(id); $$(".node", svg).find((g) => g.dataset.n === id)?.focus(); } if (e.key === "+") zoom(0.8); if (e.key === "-") zoom(1.25); });
    $(".zoom", root).onclick = (e) => { const z = e.target.closest("[data-z]")?.dataset.z; if (z === "in") zoom(0.75); if (z === "out") zoom(1.33); if (z === "fit") { view = paint(); frame(); } };
    $$("[data-kind]", root).forEach((i) => { i.onchange = () => { s.show[i.dataset.kind] = i.checked; s.zoom = null; drawNet(); }; });
    const min = $("[data-min]", root); min.oninput = () => { min.nextElementSibling.textContent = min.value; }; min.onchange = () => { s.min = Number(min.value); s.zoom = null; drawNet(); };
    $$("[data-end]", root).forEach((i) => { i.onchange = () => { s[i.dataset.end] = i.value; s.selected = ""; drawNet(); }; });
    $("[data-export]", root).onclick = (e) => { const name = "Netz-" + fileName(project.name); menu(e.currentTarget, [["Bild (PNG)", () => picture(svg, box, name, true)], ["Bild (SVG)", () => picture(svg, box, name, false)], ["Netz für Gephi (GraphML)", () => download(name + ".graphml", toGraphml(graph), "application/xml")], ["Tabelle (CSV)", () => download(name + ".csv", toEdgeCsv(graph), "text/csv")]]); };
  };

  /* --- Zeit, Karte, Entdeckungen ------------------------------------------ */
  const nobody = (active, title, text) => { root.innerHTML = head(active) + '<div class="empty"><h2>' + title + "</h2><p>" + text + "</p></div>" + chips(suggestions(), "Kommen im Material vor"); wire(); };
  const drawTime = () => {
    if (!people().length) return nobody("zeit", "Wer lebte wann?", "Sobald Personen aufgenommen sind, stehen ihre Lebenslinien hier untereinander, mit Briefen, Schriften und Stationen.");
    const rows = people().filter((p) => p.kind !== "org").map((p) => lifeRow(p, material)), without = rows.filter((r) => !r.from);
    root.innerHTML = head("zeit") + '<div class="legend time-legend"><span><i class="l-mail"></i>Briefe je Jahr</span><span><i class="l-stop"></i>Station im Lebenslauf</span><span><i class="c-source"></i>Quelle</span><span><i class="c-lit"></i>Literatur von der Person im Projekt</span><span><i class="l-thread"></i>Briefe zwischen zwei Personen</span></div><div class="lives" tabindex="0" role="group" aria-label="Zeitleiste, mit den Pfeiltasten durch die Jahre"></div><div class="year-note" aria-live="polite"></div>' + (without.length ? '<p class="soft">Ohne Lebensdaten: ' + esc(without.map((r) => r.name).join(", ")) + ".</p>" : "") + chips(suggestions(), "Kommen im Material vor");
    wire(); const box = $(".lives", root), note = $(".year-note", root); let d = null, held = 0;
    const read = (year) => { s.at = year; const hair = $(".hair", box); if (!d.xOf || year < d.first || year > d.last) return; hair.removeAttribute("hidden"); hair.setAttribute("transform", "translate(" + d.xOf(year).toFixed(1) + " 0)"); $("text", hair).textContent = year; const list = inYear(d.live, year); note.innerHTML = "<h2>" + year + "</h2>" + (list.length ? "<ul>" + list.map((x) => "<li><strong>" + esc(x.name) + "</strong> " + (x.age === null ? "" : "<span>" + x.age + (x.age === 1 ? " Jahr" : " Jahre") + "</span> ") + esc(x.notes.join("; ")) + "</li>").join("") + "</ul>" : '<p class="soft">Niemand aus dem Projekt lebte in diesem Jahr.</p>'); };
    const paint = () => { const w = Math.max(560, Math.floor(box.clientWidth)); if (w === held) return; held = w; d = drawLives(rows, people(), w); box.innerHTML = d.svg; if (d.live.length) read(s.at || d.live[0].from + 30); };
    paint(); tips(box); const watch = new ResizeObserver(paint); watch.observe(box); cleanup.push(() => watch.disconnect());
    const at = (e) => { const svg = $("svg", box); if (svg && d.yearAt) read(Math.min(d.last, Math.max(d.first, d.yearAt(e.clientX - svg.getBoundingClientRect().left)))); };
    box.addEventListener("pointermove", at); box.addEventListener("pointerdown", at);
    box.addEventListener("click", (e) => { if (e.target.closest("[data-goto]")) e.preventDefault(); });
    box.addEventListener("keydown", (e) => { const step = { ArrowLeft: -1, ArrowRight: 1, PageDown: 10, PageUp: -10 }[e.key]; if (step && s.at) { e.preventDefault(); read(Math.min(d.last, Math.max(d.first, s.at + step))); } });
  };
  const drawMap = () => {
    if (!people().length) return nobody("karte", "Wo spielte sich alles ab?", "Geburts-, Wirkungs- und Schreiborte aufgenommener Personen erscheinen hier auf einer Karte, die auch ohne Internet funktioniert.");
    root.innerHTML = head("karte"); wire(); atlasView(root, { people: people().filter((p) => p.kind !== "org"), doc, state: s, go, onLeave: (f) => cleanup.push(f) });
  };
  const drawFinds = () => {
    if (people().length < 2) return nobody("funde", "Hier zeigen sich Querverbindungen", "Ab zwei Personen vergleicht LiteratureVault Briefpartner, Institutionen, Orte und Lebensdaten und meldet, was zusammenfällt oder nicht zusammenpasst.");
    const groups = discover(people());
    root.innerHTML = head("funde") + '<p class="soft finds-intro">Aus den vorhandenen Angaben errechnet. Jede Meldung ist eine Spur zum Nachprüfen, kein Beleg.</p>' + (groups.length ? '<div class="finds">' + groups.map((g) => '<section class="find-group ' + g.kind + '"><h2>' + esc(g.title) + "</h2><ul>" + g.list.map((f) => "<li><h3>" + esc(f.title) + "</h3><p>" + esc(f.text) + '</p><div class="find-foot"><small>' + esc(f.source || "") + "</small>" + (f.add ? '<button type="button" class="link" data-add-name="' + esc(f.add.name) + '" data-add-gnd="' + esc(f.add.gnd) + '">Aufnehmen</button>' : "") + (f.people || []).slice(0, 4).map((id) => '<button type="button" class="link quiet" data-goto="' + esc(id) + '">' + esc(byId(id)?.name || "") + "</button>").join("") + "</div></li>").join("") + "</ul></section>").join("") + "</div>" : '<p class="soft">Zwischen den aufgenommenen Personen fällt nichts zusammen. Mit jeder weiteren Person steigt die Chance.</p>');
    wire();
  };

  /* --- Artikel ----------------------------------------------------------- */
  const drawArticle = async (p) => {
    const key = (doc.data.people.find((x) => x.id === p.id), p), by = titlesBy(p, material), about = titlesAbout(p, material);
    const works = (await vaultDocument(projectId, "werke").load()).data.lists.find((l) => (p.gnd && l.author.gnd === p.gnd) || fold(l.author.name) === fold(p.name))?.works.length || 0;
    const link = (r) => { const k = knownAs(r); return k ? '<a href="' + base + "/" + encodeURIComponent(k.id) + '">' + esc(r.name) + "</a>" : r.kind === "org" ? esc(r.name) : '<a class="missing" href="' + base + '" data-add-name="' + esc(r.name) + '" data-add-gnd="' + esc(r.gnd || "") + '" title="Artikel anlegen">' + esc(r.name) + "</a>"; };
    let literature = s["lit" + p.id] || null, press = s["press" + p.id] || null, wired = null; cleanup.push(() => wired?.abort());
    const paint = () => {
      const a = buildArticle(key, { material, by, about, works, literature, press, link }), toc = a.sections.map((x) => '<li><a href="#" data-jump="' + x.id + '">' + esc(x.title) + "</a></li>").join("");
      root.innerHTML = head("artikel") + '<article class="wiki"><header><h2>' + esc(p.name) + '</h2><button type="button" class="icon-btn" data-more aria-label="Aktionen für diesen Artikel">' + icon("more") + '</button></header><div class="wiki-body"><aside class="infobox">' + (p.image?.thumb ? '<a target="_blank" rel="noreferrer" href="' + href(p.image.page) + '"><img src="' + href(p.image.thumb) + '" alt="Porträt von ' + esc(p.name) + '" referrerpolicy="no-referrer"></a><small>' + esc([p.image.credit, p.image.license].filter(Boolean).join(", ")) + ", Wikimedia Commons</small>" : "") + "<dl>" + a.box.map(([k, v]) => "<div><dt>" + esc(k) + "</dt><dd>" + esc(v) + "</dd></div>").join("") + '</dl><button type="button" class="btn plain" data-net>Im Netz zeigen</button></aside><div class="wiki-text">' + a.lead +
        (a.sections.length > 2 ? '<nav class="toc" aria-label="Inhalt"><strong>Inhalt</strong><ol>' + toc + "</ol></nav>" : "") + '<section class="own"><h3>Eigene Notizen</h3><textarea rows="2" aria-label="Eigene Notizen zum Artikel" placeholder="Was wissen Sie über diese Person, das hier fehlt?">' + esc(p.own || "") + "</textarea></section>" +
        a.sections.map((x) => '<section id="abschnitt-' + x.id + '"><h2>' + esc(x.title) + "</h2>" + x.html + "</section>").join("") + (a.notes.length ? '<section class="refs"><h2>Einzelnachweise</h2><ol>' + a.notes.map((n, i) => '<li id="beleg-' + (i + 1) + '">' + esc(n.text) + (n.url ? ' <a target="_blank" rel="noreferrer" href="' + href(n.url) + '">Öffnen</a>' : "") + "</li>").join("") + "</ol></section>" : "") + (p.links?.length ? '<section><h2>Weblinks</h2><p class="weblinks">' + p.links.filter((l) => !/ISNI|VIAF|NACO|JudaicaLink|English/i.test(l.name)).map((l) => '<a target="_blank" rel="noreferrer" href="' + href(l.url) + '">' + esc(l.name.replace(/ im Katalog der Deutschen Nationalbibliothek/, "")) + "</a>").join("") + "</p></section>" : "") + "</div></div></article>";
      wire(); tips(root); wired?.abort(); wired = new AbortController();
      const own = $(".own textarea", root); const fit = () => { own.style.height = "auto"; own.style.height = own.scrollHeight + 2 + "px"; }; fit(); own.oninput = () => { fit(); p.own = own.value; save(p); };
      $("[data-net]", root).onclick = () => { s.selected = personKey(p); s.zoom = null; s.trail = null; s.from = s.to = ""; go(); };
      root.addEventListener("click", (e) => { const j = e.target.closest("[data-jump]"), r = e.target.closest("[data-ref]"); if (j) { e.preventDefault(); $("#abschnitt-" + j.dataset.jump, root)?.scrollIntoView({ block: "start" }); } if (r) { e.preventDefault(); const n = $("#beleg-" + r.dataset.ref, root); n.scrollIntoView({ block: "center" }); n.classList.add("lit"); setTimeout(() => n.classList.remove("lit"), 1800); } const l = e.target.closest("[data-add]"); if (l) { const i = literature.find((x) => x.id === l.dataset.add); take(projectId, [{ ...i, status: "offen", provenance: { sourceName: "DNB", retrievedAt: new Date().toISOString(), query: "Über " + p.name } }]).then(() => { literature = literature.filter((x) => x !== i); s["lit" + p.id] = literature; }).catch(fail); } const pick = e.target.closest("[data-pick^=presse]"), papers = pick || e.target.closest("[data-press]"); if (papers) { const [step, y] = pick ? pick.dataset.pick.slice(6).split(":").map(Number) : []; location.hash = "#/p/" + projectId + "/recherche/zeitungen/" + encodeURIComponent('"' + press.phrase + '"' + (pick ? "|" + y + "-" + (y + step - 1) : "")); } }, { signal: wired.signal });
      $("[data-more]", root).onclick = (e) => menu(e.currentTarget, [
        ...(p.gnd ? [["Daten auffrischen", async () => { await collect(p.gnd, p); draw(); toast("Aktueller Stand geholt."); }]] : [["Mit der GND verbinden", () => { const old = p; findAuthors({ name: p.name }).then((found) => dialog({ title: "Wer ist „" + p.name + "“?", actions: [["Abbrechen", ""]], body: found.map((c) => '<button type="button" class="candidate" data-gnd="' + esc(c.gnd) + '"><strong class="work">' + esc(plainName(c.name)) + "</strong><span>" + esc([c.life, c.about].filter(Boolean).join(", ")) + "</span></button>").join("") || "<p>Kein Treffer in der GND.</p>", ready: (form, close) => { form.onclick = (x) => { const b = x.target.closest("[data-gnd]"); if (b) { close(); collect(b.dataset.gnd, old).then(() => draw()).catch(fail); } }; } })).catch(fail); }], ["Angaben bearbeiten", () => manual("", p)]]),
        ["Beziehung eintragen", () => relate(p)], ["In Archiven suchen", () => { location.hash = "#/p/" + projectId + "/recherche/personen/" + encodeURIComponent(p.name); }], ["Werkverzeichnis zusammenstellen", () => { location.hash = "#/p/" + projectId + "/recherche/werke/" + encodeURIComponent(p.name); }], ["-"],
        ["Artikel als Markdown", () => download(fileName(p.name) + ".md", toMarkdown(p, a, p.own))], ["-"],
        ["Aus dem Projekt nehmen", async () => { if (!(await confirmDialog(p.name + " aus dem Projekt nehmen?", "Artikel und eigene Notizen zu dieser Person werden entfernt. Titel im Material bleiben.", "Entfernen"))) return; doc.data.people = people().filter((x) => x.id !== p.id); doc.data.removed = [...(doc.data.removed || []), p.id]; doc.touch(50); go(); }, "danger"]
      ]);
    };
    paint();
    const later = () => { if (!alive || document.activeElement?.matches(".own textarea") || !location.hash.endsWith(encodeURIComponent(p.id))) return; const y = scrollY; paint(); scrollTo(0, y); };
    if (!press && p.kind !== "org") pressFor(p).then((r) => { press = s["press" + p.id] = r || { total: 0, years: [] }; if (r?.total) later(); }).catch(() => {});
    if (p.gnd && !literature) literatureAbout(p.gnd).then((list) => { const mine = new Set(material.map((m) => fold(m.title))); literature = s["lit" + p.id] = list.filter((i) => !mine.has(fold(i.title))); later(); }).catch(() => {});
  };

  const draw = () => { cleanup.splice(0).forEach((f) => f()); root.onclick = null; const view = { "": drawNet, alle: drawIndex, zeit: drawTime, karte: drawMap, funde: drawFinds }[open]; if (view) return view(); const p = byId(open); return p ? drawArticle(p).catch(fail) : drawNet(); };
  draw();
  return { reload: async () => { material = await loadMaterial(projectId); if (["", "alle", "zeit", "funde"].includes(open || "")) draw(); }, leave: () => { alive = false; cleanup.splice(0).forEach((f) => f()); doc.flush().catch(() => {}); } };
}

/** Netz als Bild: Farben werden aus der Ansicht übernommen, damit die Datei allein lesbar ist. */
function picture(svg, box, name, png) {
  const copy = svg.cloneNode(true), from = svg.querySelectorAll("*"), to = copy.querySelectorAll("*");
  from.forEach((node, i) => { const c = getComputedStyle(node); for (const k of ["fill", "stroke", "stroke-width", "stroke-dasharray", "opacity", "font", "text-anchor", "paint-order", "display"]) to[i].style.setProperty(k, c.getPropertyValue(k)); });
  copy.querySelectorAll("image,clipPath").forEach((n) => n.remove());
  copy.setAttribute("xmlns", "http://www.w3.org/2000/svg"); copy.setAttribute("viewBox", box.map(Math.round).join(" ")); copy.setAttribute("width", Math.round(box[2])); copy.setAttribute("height", Math.round(box[3]));
  const ground = document.createElementNS("http://www.w3.org/2000/svg", "rect"); [["x", box[0]], ["y", box[1]], ["width", box[2]], ["height", box[3]], ["fill", getComputedStyle(document.documentElement).getPropertyValue("--sheet").trim()]].forEach(([k, v]) => ground.setAttribute(k, v)); copy.prepend(ground);
  const text = new XMLSerializer().serializeToString(copy);
  if (!png) return download(name + ".svg", text, "image/svg+xml");
  return new Promise((resolve, reject) => { const image = new Image(), url = URL.createObjectURL(new Blob([text], { type: "image/svg+xml" })); image.onload = () => { const c = document.createElement("canvas"); c.width = box[2] * 2; c.height = box[3] * 2; c.getContext("2d").drawImage(image, 0, 0, c.width, c.height); URL.revokeObjectURL(url); c.toBlob((b) => { download(name + ".png", b, "image/png"); resolve(); }, "image/png"); }; image.onerror = () => reject(new Error("Das Bild ließ sich nicht erzeugen.")); image.src = url; });
}
