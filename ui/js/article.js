// Artikel über eine Person, zusammengesetzt aus Metadaten. Jeder Satz nennt seine
// Quelle, nichts wird ergänzt oder gedeutet.
import { esc, href } from "./ui.js";
import { clean, fold } from "./names.js";
import { formatFull } from "./cite.js";
import { columns } from "./charts.js";
import { impossible, personKey } from "./people.js";

const MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
export function germanDate(value) {
  const m = /^(-?\d{1,4})(?:-(\d{2}))?(?:-(\d{2}))?$/.exec(clean(value)); if (!m) return clean(value);
  return (m[3] && +m[3] ? Number(m[3]) + ". " : "") + (m[2] && +m[2] ? MONTHS[m[2] - 1] + " " : "") + Number(m[1]);
}
const when = (value) => { const t = germanDate(value); return /^\d+\. /.test(t) ? "am " + t : /^[A-Z]/.test(t) ? "im " + t : t; };
const all = (list) => (list.length < 2 ? list.join("") : list.slice(0, -1).join(", ") + " und " + list[list.length - 1]);
const count = (n, one, many) => (n === 1 ? "ein " + one : n.toLocaleString("de-DE") + " " + many);
export const lifeLine = (p) => { const y = (v) => (/\d{3,4}/.exec(v || "") || [""])[0], b = y(p.born?.date), d = y(p.died?.date); return b || d ? (b ? (d ? b + "–" + d : "geb. " + b) : "gest. " + d) : ""; };

/** Lebenslauf aus dem Bemerkungsfeld der GND: Teile, die mit einer Jahreszahl beginnen. */
export function lifeEvents(info) {
  const events = [], rest = [];
  for (const text of info || []) for (const part of text.split(/;\s*/).flatMap((s) => s.split(/,\s*(?=(?:seit |ab |um )?\d{4}\b)/))) {
    const m = /^((?:seit |ab |bis |um |ca\. )?\d{4}(?:\s*[-–/]\s*\d{2,4})?)\s*:?\s+(.{3,})$/i.exec(clean(part));
    if (m) events.push([m[1].replace(/\s*-\s*/, "–"), m[2]]); else if (clean(part) && !/^Buchbesitz/.test(part)) rest.push(clean(part));
  }
  events.sort((a, b) => Number(/\d{4}/.exec(a[0])[0]) - Number(/\d{4}/.exec(b[0])[0]));
  return { events, rest };
}

/** Liefert { lead, facts, sections, notes } als HTML-Teile. `ctx.link` baut Verweise auf andere Personen. */
export function buildArticle(p, { material = [], by = [], about = [], works = null, literature = null, press = null, link, base = "" } = {}) {
  const notes = [], ref = (text, url = "") => { const key = text + url; let i = notes.findIndex((n) => n.key === key); if (i < 0) i = notes.push({ key, text, url }) - 1; return '<sup class="ref"><a href="#beleg-' + (i + 1) + '" data-ref="' + (i + 1) + '">[' + (i + 1) + "]</a></sup>"; };
  const gnd = () => (p.gnd ? ref("Gemeinsame Normdatei, Deutsche Nationalbibliothek, GND " + p.gnd + ", Stand " + new Date(p.at || Date.now()).toLocaleDateString("de-DE") + ".", "https://d-nb.info/gnd/" + p.gnd) : ref("Eigene Angabe im Projekt."));
  const wd = () => ref("Wikidata" + (p.qid ? ", " + p.qid : "") + ".", p.qid ? "https://www.wikidata.org/wiki/" + p.qid : "https://www.wikidata.org/");
  const source = (r) => (r.source || "").split(", ").map((s) => (s === "GND" ? gnd() : s === "Wikidata" ? wd() : s === "Kalliope" ? kalliope() : s === "correspSearch" ? corresp() : ref(s || "Eigene Angabe im Projekt."))).filter((x, i, a) => a.indexOf(x) === i).join("");
  const kalliope = () => ref("Kalliope-Verbundkatalog für Archiv- und archivähnliche Bestände.", "https://kalliope-verbund.info/gnd/" + p.gnd);
  const corresp = () => ref("correspSearch, Verzeichnisse edierter Briefe, CC BY 4.0.", "https://correspsearch.net/de/suche.html?s=http://d-nb.info/gnd/" + p.gnd);
  const rel = (kind) => (p.relations || []).filter((r) => r.kind === kind), sections = [];
  const section = (id, title, html) => html && sections.push({ id, title, html });

  // Einleitung
  const born = p.born?.date || p.born?.place, died = p.died?.date || p.died?.place;
  const life = [born && "geboren" + (p.born.date ? " " + when(p.born.date) : "") + (p.born.place ? " in " + p.born.place : ""), died && "gestorben" + (p.died.date ? " " + when(p.died.date) : "") + (p.died.place ? " in " + p.died.place : "")].filter(Boolean).join(", ");
  const jobs = (p.jobs || []).slice(0, 5);
  let lead = "<p><strong>" + esc(p.name) + "</strong>" + (life ? " (" + esc(life) + ")" : "") + (jobs.length ? (died ? " war " : " ist verzeichnet als ") + esc(all(jobs)) + "." : life ? " ist im Projekt erfasst." : " ist im Projekt erfasst. Lebensdaten sind bisher nicht eingetragen.") + (life || jobs.length ? gnd() : "");
  const places = (p.places || []).filter((x) => x !== p.born?.place);
  if (places.length) lead += (places.length === 1 ? " Als Wirkungsort ist " : " Als Wirkungsorte sind ") + esc(all(places)) + " überliefert." + gnd();
  lead += "</p>";

  // Leben
  const { events, rest } = lifeEvents(p.info);
  section("leben", "Leben", (rest.length ? "<p>" + esc(rest.map((r) => r.replace(/[.;,]$/, "")).join(". ")) + "." + gnd() + "</p>" : "") + (events.length ? '<ol class="life">' + events.map(([y, t]) => "<li><span>" + esc(y) + "</span><p>" + esc(t.replace(/[;.]$/, "")) + "</p></li>").join("") + "</ol>" + (rest.length ? "" : '<p class="soft">Zeitangaben nach der GND.' + gnd() + "</p>") : ""));

  // Familie
  const family = rel("family");
  section("familie", "Familie", family.length ? '<ul class="kin">' + family.map((r) => "<li><span>" + esc(r.label) + "</span> " + link(r) + source(r) + "</li>").join("") + "</ul>" : "");

  // Ausbildung, Lehrer, Mitgliedschaften
  const work = rel("work"), orgs = rel("org"), of = (re) => orgs.filter((r) => re.test(r.label)), sentences = [];
  const named = (r) => link(r) + (/\d{4}/.test(r.label) ? " (" + esc((/\d{4}(?:–\d{4})?/.exec(r.label) || [""])[0]) + ")" : "") + source(r) + (impossible(r, p) ? ' <em class="doubt">(' + esc(impossible(r, p)) + ", vermutlich eine Verwechslung)</em>" : "");
  const school = of(/^Ausbildung/), jobsAt = of(/^(tätig|zugehörig)/), member = of(/^Mitglied/), party = of(/^Partei/), other = orgs.filter((r) => ![...school, ...jobsAt, ...member, ...party].includes(r));
  if (school.length) sentences.push("<p>Ausbildung: " + all(school.map(named)) + ".</p>");
  const teachers = work.filter((r) => /^(Schüler von|promoviert)/.test(r.label)), pupils = work.filter((r) => /^(Lehrer von|betreute)/.test(r.label)), mates = work.filter((r) => ![...teachers, ...pupils].includes(r));
  if (teachers.length) sentences.push("<p>Als " + (teachers.length === 1 ? "Lehrer ist " : "Lehrer sind ") + all(teachers.map(named)) + " genannt.</p>");
  if (jobsAt.length) sentences.push("<p>Tätig bei " + all(jobsAt.map(named)) + ".</p>");
  if (member.length) sentences.push("<p>Mitglied: " + all(member.map(named)) + ".</p>");
  if (party.length) sentences.push("<p>Partei: " + all(party.map(named)) + ".</p>");
  if (other.length) sentences.push("<p>In der GND verbunden mit " + all(other.map(named)) + ".</p>");
  if (pupils.length) sentences.push("<p>Als " + (pupils.length === 1 ? "Schüler ist " : "Schüler sind ") + all(pupils.map(named)) + " genannt.</p>");
  if (mates.length) sentences.push("<p>Weitere Beziehungen: " + all(mates.map((r) => link(r) + (/^Zusammenarbeit$/.test(r.label) ? "" : " (" + esc(r.label) + ")") + source(r))) + ".</p>");
  section("wirken", "Ausbildung und Wirken", sentences.join(""));

  // Briefe
  const L = p.letters, partners = rel("letters");
  if (L && (L.sent || L.got || L.edited || partners.length)) {
    const total = L.sent + L.got; let html = "";
    if (total) html += "<p>Kalliope verzeichnet " + esc([L.sent && count(L.sent, "Schriftstück", "Schriftstücke") + " von " + p.name, L.got && count(L.got, "Schriftstück", "Schriftstücke") + " an " + (L.sent ? (p.gender === "w" ? "sie" : p.gender === "m" ? "ihn" : "diese Person") : p.name)].filter(Boolean).join(" und ")) + "." + kalliope() + (L.read < total ? " Ausgewertet sind davon " + L.read.toLocaleString("de-DE") + "." : "") + "</p>";
    if (L.edited) html += "<p>In digitalen Editionen sind " + L.edited.toLocaleString("de-DE") + " Briefe nachgewiesen." + corresp() + (L.editedRead < L.edited ? " Ausgewertet sind davon " + L.editedRead + "." : "") + "</p>";
    const years = (L.years || []).filter(([y]) => y > 1000);
    if (years.length > 2) { const from = years[0][0], to = years[years.length - 1][0], step = to - from > 60 ? 5 : 1, groups = []; for (let y = Math.floor(from / step) * step; y <= to; y += step) groups.push(y); html += '<figure class="chart plain"><figcaption><p>Datierte Briefe je ' + (step === 1 ? "Jahr" : "Jahrfünft") + "</p></figcaption>" + columns(groups.map(String), [{ name: "Briefe", cls: "c-main", values: groups.map((g) => years.filter(([y]) => y >= g && y < g + step).reduce((s, [, n]) => s + n, 0)) }], { height: 130 }) + "</figure>"; }
    if (partners.length) html += '<div class="table-scroll"><table class="partners"><thead><tr><th>Häufigste Briefpartner</th><th>von</th><th>an</th><th>Zeitraum</th></tr></thead><tbody>' + partners.slice(0, 15).map((r) => "<tr><th scope=\"row\">" + link(r) + "</th><td>" + (r.sent || "") + "</td><td>" + (r.got || "") + "</td><td>" + esc(r.years?.length ? (r.years[0] === r.years[1] ? r.years[0] : r.years.join("–")) : "undatiert") + "</td></tr>").join("") + "</tbody></table></div>" + (partners.length > 15 ? '<p class="soft">Dazu kommen ' + (partners.length - 15) + " weitere Namen im Netz.</p>" : "");
    section("briefe", "Briefwechsel", html);
    if (L.holdings?.length) section("nachlass", "Wo die Handschriften liegen", '<ul class="holdings">' + L.holdings.map((h) => "<li><strong>" + esc(h.institution) + "</strong> <small>" + count(h.n, "Stück", "Stücke") + "</small><br>" + h.names.map(([n, u]) => (href(u) ? '<a target="_blank" rel="noreferrer" href="' + href(u.replace(/^http:/, "https:")) + '">' + esc(n) + "</a>" : esc(n))).join("; ") + "</li>").join("") + "</ul>");
  }

  // Presse
  if (press?.total) {
    const years = press.years.filter(([, n]) => n), from = years[0]?.[0], to = years[years.length - 1]?.[0], step = to - from > 60 ? 5 : 1, groups = []; if (years.length) for (let y = Math.floor(from / step) * step; y <= to; y += step) groups.push(y);
    const top = years.length ? years.reduce((a, b) => (b[1] > a[1] ? b : a)) : null;
    section("presse", "In der Presse", "<p>Im Deutschen Zeitungsportal steht „" + esc(press.phrase) + "“ auf " + press.total.toLocaleString("de-DE") + " Zeitungsseiten" + (top ? ", am häufigsten " + top[0] : "") + "." + ref("Deutsches Zeitungsportal, Volltextsuche nach „" + press.phrase + "“. Texterkennung und Bestand sind lückenhaft, Namensgleiche sind nicht ausgeschlossen.", "https://www.deutsche-digitale-bibliothek.de/newspaper") + "</p>" + (groups.length > 2 ? '<figure class="chart"><figcaption><h3>Zeitungsseiten je ' + (step === 1 ? "Jahr" : step + " Jahre") + "</h3></figcaption>" + columns(groups.map(String), [{ name: "Seiten", cls: "c-main", values: groups.map((g) => years.filter(([y]) => y >= g && y < g + step).reduce((s, [, n]) => s + n, 0)) }], { height: 150, key: "presse" + step }) + "</figure>" : "") + '<p><button type="button" class="btn plain" data-press>Zeitungsseiten lesen</button></p>');
  }

  // Werke, Literatur und Projektbezug
  const entry = (i) => '<li><button type="button" class="link quiet" data-item="' + esc(i.id) + '">' + esc(formatFull(i)) + ".</button></li>";
  if (by.length) section("werke", "Schriften im Projekt", '<ul class="titles">' + [...by].sort((a, b) => (a.year || 9999) - (b.year || 9999)).slice(0, 40).map(entry).join("") + "</ul>" + (works ? '<p class="soft">Das Werkverzeichnis des Projekts nennt ' + works + " Werke.</p>" : ""));
  const archival = material.filter((i) => i.archive?.institution && i.status !== "verworfen" && fold(i.person || "") === fold(p.name));
  if (archival.length) section("quellen", "Archivalien im Projekt", '<ul class="titles">' + archival.map(entry).join("") + "</ul>");
  const plain = about.filter((i) => !archival.includes(i) && !by.includes(i));
  if (plain.length || literature?.length) section("literatur", "Literatur", (plain.length ? '<ul class="titles">' + plain.map(entry).join("") + "</ul>" : "") + (literature?.length ? "<h3>Weitere Titel aus der Deutschen Nationalbibliothek</h3>" + '<ul class="titles">' + literature.slice(0, 20).map((i) => '<li><a target="_blank" rel="noreferrer" href="' + href(i.url) + '">' + esc(formatFull(i)) + '</a>. <button type="button" class="link" data-add="' + esc(i.id) + '">Übernehmen</button></li>').join("") + "</ul>" + (literature.length > 20 ? '<p class="soft">Gezeigt sind die 20 jüngsten von ' + literature.length + ".</p>" : "") : ""));

  // Infokasten
  const box = [["Geboren", [germanDate(p.born?.date), p.born?.place]], ["Gestorben", [germanDate(p.died?.date), p.died?.place]], ["Berufe", p.jobs], ["Orte", p.places], ["Titel", p.degree], ["Auch genannt", (p.variants || []).filter((v) => fold(v) !== fold(p.name)).slice(0, 4)], ["Partei", party.map((r) => r.name)], ["Briefe", L && L.sent + L.got ? [(L.sent + L.got).toLocaleString("de-DE") + " in Kalliope"] : []], ["GND", p.gnd ? [p.gnd] : []]].map(([k, v]) => [k, (v || []).filter(Boolean).join(", ")]).filter(([, v]) => v);
  return { lead, box, sections, notes };
}

/** Artikel als Markdown, damit er in eigenen Notizen weiterlebt. */
export function toMarkdown(p, article, own = "") {
  const text = (html) => html.replace(/<sup class="ref"><a [^>]*>\[(\d+)\]<\/a><\/sup>/g, "[^$1]").replace(/<figure[\s\S]*?<\/figure>/g, "").replace(/<strong>([\s\S]*?)<\/strong>/g, "**$1**").replace(/<h3>([\s\S]*?)<\/h3>/g, "\n### $1\n").replace(/<a [^>]*href="(https?:[^"]+)"[^>]*>([\s\S]*?)<\/a>/g, "[$2]($1)")
    .replace(/<button[^>]*data-add[^>]*>[\s\S]*?<\/button>/g, "").replace(/<li>/g, "\n- ").replace(/<\/th>|<\/td>/g, " | ").replace(/<tr>/g, "\n| ").replace(/<\/thead>/g, "\n| --- | --- | --- | --- |").replace(/<\/p>/g, "\n\n").replace(/<br>/g, " ").replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  return "# " + p.name + "\n\n" + text(article.lead) + "\n\n" + (own ? own.trim() + "\n\n" : "") + article.sections.map((s) => "## " + s.title + "\n\n" + text(s.html)).join("\n\n") + "\n\n" + article.notes.map((n, i) => "[^" + (i + 1) + "]: " + n.text + (n.url ? " " + n.url : "")).join("\n") + "\n";
}
