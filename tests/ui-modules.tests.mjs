// Prüft Suche, Werkverzeichnis, Zeitschriftenregister und Zitate an aufgezeichneten
// Antworten der Archive. Aufruf: node tests/ui-modules.tests.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (name) => readFileSync(new URL("fixtures/" + name, import.meta.url), "utf8");
const ui = (name) => import(new URL("../ui/js/" + name, import.meta.url));
const [names, nsdap, archives, works, journals, cite, smart, docx, store] = await Promise.all(["names.js", "nsdap.js", "archives.js", "works.js", "journals.js", "cite.js", "smart.js", "docx.js", "store.js"].map(ui));
const [catalogs, people, network, article, stats, research] = await Promise.all(["catalogs.js", "people.js", "network.js", "article.js", "stats.js", "research.js"].map(ui));
const person = () => {
  const sent = people.parseKalliope(read("kalliope-von.xml")), got = people.parseKalliope(read("kalliope-an.xml")), base = people.parseEntityFacts(JSON.parse(read("entityfacts.json")));
  return { ...base, id: "g" + base.gnd, at: "2026-12-23T00:00:00Z", relations: people.mergeRelations([...base.relations, ...people.parseWikidataRelations(JSON.parse(read("wikidata-beziehungen.json"))), ...people.letterRelations([...sent.letters, ...got.letters], base.gnd, "Kalliope")]), letters: { sent: sent.total, got: got.total, read: 7, edited: 0, editedRead: 0, years: [[1902, 1], [1908, 1], [1911, 1]], holdings: [] } };
};
const checks = {
  "Namen werden geteilt und verglichen"() {
    assert.deepEqual(names.splitName("Karl von der Tann"), { firstName: "Karl", lastName: "von der Tann" });
    assert.equal(names.nameSimilarity("Schultze-Naumburg, Paul", "Paul Schultze Naumburg"), 1);
    assert.ok(names.nameSimilarity("Bernhard Schultze-Naumburg", "Paul Schultze-Naumburg") < 0.8);
    assert.ok(names.nameSimilarity("Schultze-Naumburg, J.", "Paul Schultze-Naumburg") < 0.5);
    assert.ok(names.nameSimilarity("Schultze-Naumburg, P.", "Paul Schultze-Naumburg") > 0.7);
    assert.ok(names.nameVariants("Müller").some((v) => v.value === "Mueller"));
  },
  "Die Karte mit passendem Geburtsdatum steht oben, abweichende sind markiert"() {
    const rolls = nsdap.parseManifest(JSON.parse(read("nsdap-manifest.json")));
    assert.ok(nsdap.selectRolls(rolls, "Schultze", "Paul").some((r) => r.box === "R0014"));
    const found = nsdap.searchFrames(nsdap.parseRoll(JSON.parse(read("nsdap-rolle.json")), rolls[0]), { ...names.emptyPerson(), firstName: "Paul", lastName: "Schultze", birthDate: "1879-07-29" });
    assert.equal(found[0].frame.number, 62);
    assert.equal(found[0].card.number, "4366433");
    assert.ok(found.slice(1).some((m) => m.contra.length));
  },
  "Archivportal-D liefert Signaturen"() {
    const r = archives.parseDdb(JSON.parse(read("ddb-archive.json")), { ...names.emptyPerson(), lastName: "Goldberg" }, { id: "archivportal", name: "Archivportal-D" });
    assert.ok(r.hits[0].archive.institution && r.hits[0].archive.reference);
  },
  "DNB-Sätze werden gelesen und Doppelte zusammengeführt"() {
    const author = { name: "Paul Schultze-Naumburg", names: ["Paul Schultze-Naumburg"] };
    const list = works.marcRecords(read("dnb.xml")).map((r) => works.dnbWork(r, author)).filter(Boolean);
    assert.ok(list.length > 8);
    const records = works.marcRecords(read("dnb.xml"));
    assert.ok(records.filter((r) => works.hasGnd(r, "118891987")).length > 5);
    assert.equal(records.filter((r) => works.hasGnd(r, "11889198")).length, 0);
    const twin = { ...list[0], ids: {}, isbn: "", doi: "", sources: ["Test"] };
    assert.equal(works.dedupe([...list, twin]).length, works.dedupe(list).length);
    const a = { ...twin, edition: "2. Aufl." }, b = { ...twin, edition: "5. Aufl." };
    assert.equal(works.dedupe([a, b]).length, 2);
  },
  "Heidelberger Inhaltsverzeichnis wird zum Autorenregister"() {
    const j = journals.journalFromFiles([{ html: read("heidelberg-band.html") }]);
    assert.ok(journals.register(j.articles).some((p) => p.name === "Schultze-Naumburg, Paul"));
    assert.equal(journals.splitEntry("Heft 3: Inhalt"), null);
  },
  "Fußnoten: Erstnennung, Ebenda, Kurztitel, Archivale"() {
    const refs = [
      cite.fromZotero({ kind: "literature", data: { key: "AAAAAAAA", itemType: "journalArticle", title: "Ludwig Bäte", creators: [{ creatorType: "author", lastName: "Quiel", firstName: "Anna" }], date: "2010", publicationTitle: "Osnabrücker Mitteilungen", volume: "115", pages: "59-102" } }),
      cite.fromZotero({ kind: "source", data: { key: "BBBBBBBB", itemType: "document", title: "Mitgliederlisten", archive: "Landesarchiv Sachsen-Anhalt", archiveLocation: "P 501, Nr. 12", date: "1932" } })
    ];
    const text = cite.formatNotes([{ refId: "z:AAAAAAAA", locator: "S. 60" }, { refId: "z:AAAAAAAA", locator: "S. 61", prefix: "Vgl." }, { refId: "z:BBBBBBBB", locator: "Bl. 3" }, { refId: "z:AAAAAAAA", locator: "S. 62" }], refs).map((t) => t.replace(/\u00a0/g, " "));
    assert.deepEqual(text, ["Quiel, Anna: Ludwig Bäte, in: Osnabrücker Mitteilungen 115 (2010), S. 59–102, hier S. 60.", "Vgl. ebenda, S. 61.", "Landesarchiv Sachsen-Anhalt, P 501, Nr. 12, „Mitgliederlisten“, 1932, Bl. 3.", "Quiel, Ludwig Bäte, S. 62."]);
    assert.equal(cite.parseBibtex(cite.toBibtex(refs))[0].title, "Ludwig Bäte");
  },
  "Vorschläge folgen dem Projektstand"() {
    const now = new Date(2026, 11, 23);
    assert.equal(smart.nextSteps({ project: { tasks: [] }, now })[0].go, "ueberblick");
    assert.equal(smart.nextSteps({ project: { researchQuestion: "Welche Rolle?", tasks: [] }, material: [], now })[0].go, "recherche");
    assert.equal(smart.daysUntil("2027-01-02", now), 10);
  },
  "Zwei Stände des Handapparats gehen nicht verloren"() {
    const m = store.mergeMaterial({ items: [{ id: "a", note: "alt", changedAt: "1" }, { id: "b" }], removed: [] }, { items: [{ id: "a", note: "neu", changedAt: "2" }, { id: "c" }], removed: ["b"] });
    assert.deepEqual(m.items.map((i) => i.id + (i.note || "")), ["aneu", "c"]);
  },
  "Der ZIP-Schreiber erzeugt ein gültiges Archiv"() {
    const z = docx.zip({ "a.txt": "Grüße" });
    assert.equal(new DataView(z.buffer).getUint32(0, true), 0x04034b50);
    assert.equal(new DataView(z.buffer).getUint32(z.length - 22, true), 0x06054b50);
  },
  "PICA-Kataloge: Titel, Namen, echte ISBN und Druckjahr alter Drucke"() {
    const [a, b] = catalogs.picaRecords(read("pica.xml"));
    const x = catalogs.picaItem(a), y = catalogs.picaItem(b, true);
    assert.equal(x.title, "Der lange Schatten. eine Tagung");
    assert.deepEqual([x.authors, x.isbn, x.year, x.place], [["Meier, Hans-Rudolf", "Spiegel, Daniela"], ["9783946653899"], 2018, "Heidelberg"]);
    assert.equal(y.year, 1741);
  },
  "Gleiche Titel aus zwei Katalogen werden ein Treffer"() {
    const hit = (id, provider, more = {}) => ({ resultId: id, provider, providers: [provider], title: "Heimatschutz", authors: ["Rudorff, Ernst"], publicationYear: "1926", isbn: [], issn: [], keywords: [], doi: "", relevance: { score: 10 }, ...more });
    const list = research.mergeHits([hit("1", "dnb")], [hit("2", "lobid", { authors: ["Ernst Rudorff"], place: "Berlin" }), hit("3", "vd18", { publicationYear: "1901" })]);
    assert.equal(list.length, 2);
    assert.deepEqual([list[0].providers, list[0].place], [["dnb", "lobid"], "Berlin"]);
  },
  "Beziehungen aus GND, Wikidata und Kalliope werden zusammengelegt"() {
    const p = person(), find = (n) => p.relations.filter((r) => r.name === n);
    assert.equal(p.born.date, "1869-06-10");
    assert.equal(find("Gustav Schultze").length, 1);
    assert.equal(find("Gustav Schultze")[0].source, "GND, Wikidata");
    assert.equal(find("Margarete Frick")[0].label, "3. Ehefrau 1922–1934");
    assert.deepEqual([find("Ferdinand Avenarius")[0].sent, find("Ferdinand Avenarius")[0].got, find("Ferdinand Avenarius")[0].years], [4, 1, [1902, 1908]]);
    assert.ok(!p.relations.some((r) => /^Q\d+$/.test(r.name)));
  },
  "Netz, Verbindung und Austauschformat"() {
    const p = person(), material = [{ id: "a", title: "Paul Schultze-Naumburg. Maler", authors: ["Borrmann, Norbert"], kind: "literature", year: "1989", status: "geprueft" }, { id: "b", title: "Vom Schenken", authors: ["Avenarius, Ferdinand", "Schultze-Naumburg, Paul"], kind: "source", year: "1921", status: "offen" }];
    const g = network.layout(network.buildGraph([p], material, { min: 1 })), id = (n) => g.nodes.find((v) => v.name === n)?.id;
    assert.equal(g.nodes.filter((v) => v.name === "Ferdinand Avenarius").length, 1);
    assert.ok(g.nodes.every((v) => Number.isFinite(v.x) && Number.isFinite(v.y)));
    assert.equal(network.path(g, id("Norbert Borrmann"), id("Jakob Wassermann")).length, 2);
    assert.ok(network.toGraphml(g).includes("Briefe") && !network.drawGraph(g).svg.includes("NaN"));
    assert.ok(!network.buildGraph([p], material, { min: 4 }).nodes.some((v) => v.name === "Jakob Wassermann"));
  },
  "Der Artikel belegt jeden Satz und erfindet nichts"() {
    const a = article.buildArticle(person(), { link: (r) => r.name });
    assert.ok(a.lead.includes("geboren am 10. Juni 1869 in Altenburg (Naumburg (Saale)), gestorben am 19. Mai 1949 in Jena"));
    assert.deepEqual(article.lifeEvents(person().info).events[1], ["1894", "Gründer einer Mal- und Zeichenschule in München"]);
    assert.ok(a.sections.find((x) => x.id === "briefe").html.includes("5 Schriftstücke von Paul Schultze-Naumburg und 2 Schriftstücke an ihn"));
    assert.ok(a.notes.length >= 3 && a.notes.every((n) => n.text));
    const bare = article.buildArticle({ name: "Anna Muster", relations: [] }, { link: (r) => r.name });
    assert.equal(bare.sections.length, 0);
    assert.ok(article.toMarkdown(person(), a).includes("[^1]: Gemeinsame Normdatei"));
  },
  "Statistik zählt Jahrzehnte, Belege und Lücken"() {
    const e = stats.evaluate({ now: Date.UTC(2026, 11, 23), material: [{ id: "a", kind: "source", type: "book", title: "Heimatschutz", authors: ["Rudorff, Ernst"], year: "1901", place: "Berlin", status: "geprueft", addedAt: "2026-12-01T10:00:00Z" }, { id: "b", kind: "literature", type: "book", title: "Heimatschutz heute", authors: [], year: "1998", status: "offen" }, { id: "c", kind: "literature", type: "book", title: "Weg", year: "1990", status: "verworfen" }], paper: { content: '<h1>Einleitung</h1><p>Zehn Zchn.<sup class="fn" data-fn="f1">1</sup></p>', footnotes: [{ id: "f1", refId: "a" }, { id: "alt", refId: "b" }] } });
    assert.deepEqual([e.total, e.sources, e.checked, e.cited.length, e.chars, e.notes], [2, 1, 1, 1, 10, 1]);
    assert.deepEqual([e.groups[0], e.byGroup("source")[0], e.words[0][1]], [1900, 1, 2]);
    assert.ok(e.missing.some(([n]) => n === "Autor:in"));
  }
};
for (const [name, run] of Object.entries(checks)) { run(); console.log("[OK] " + name); }
