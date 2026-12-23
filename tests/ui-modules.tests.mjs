// Prüft Suche, Werkverzeichnis, Zeitschriftenregister und Zitate an aufgezeichneten
// Antworten der Archive. Aufruf: node tests/ui-modules.tests.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (name) => readFileSync(new URL("fixtures/" + name, import.meta.url), "utf8");
const ui = (name) => import(new URL("../ui/js/" + name, import.meta.url));
const [names, nsdap, archives, works, journals, cite, smart, docx, store] = await Promise.all(["names.js", "nsdap.js", "archives.js", "works.js", "journals.js", "cite.js", "smart.js", "docx.js", "store.js"].map(ui));
const [catalogs, people, network, article, stats, research] = await Promise.all(["catalogs.js", "people.js", "network.js", "article.js", "stats.js", "research.js"].map(ui));
const [press, places, lifetimes, insights, atlas] = await Promise.all(["press.js", "places.js", "lifetimes.js", "insights.js", "atlas.js"].map(ui));
const [papers, topics, choose] = await Promise.all(["papers.js", "topics.js", "chooser.js"].map(ui));
const [ranking, ki] = await Promise.all(["ranking.js", "ki.js"].map(ui));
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
  "Zeitungssuche: Abfrage, Fundstelle und Zitat"() {
    assert.equal(press.pressQuery('"Paul Schultze-Naumburg" Heimatschutz -Brauerei', { place: "Halle (Saale)" }), 'plainpagefulltext:"Paul Schultze-Naumburg" AND plainpagefulltext:Heimatschutz AND place_of_distribution:"Halle (Saale)" AND NOT plainpagefulltext:Brauerei');
    assert.equal(press.pressQuery('x) OR (y:* AND'), 'plainpagefulltext:"x)" AND plainpagefulltext:"OR" AND plainpagefulltext:"(y:*" AND plainpagefulltext:"AND"');
    const id = "2QQU3RB7VWGZPGEMEFORVGTCT3M5ARPC-FILE_0005_DDB_FULLTEXT", r = press.parsePress({ response: { numFound: 3100, docs: [{ id, paper_title: "Hamburger Echo ; [...] ; Abend-Ausgabe", publication_date: "1929-06-07T12:00:00Z", place_of_distribution: ["Hamburg"] }] }, highlighting: { [id]: { plainpagefulltext: ["gewann <em>Schultze-Naumburg</em> Beachtung"] } } });
    assert.deepEqual(r.pages[0].snippets, ["gewann <em>Schultze-Naumburg</em> Beachtung"]);
    assert.equal(r.pages[0].url, "https://www.deutsche-digitale-bibliothek.de/newspaper/item/2QQU3RB7VWGZPGEMEFORVGTCT3M5ARPC?issuepage=5");
    assert.match(press.pageLink("6VB5OGVLUCYBS3YYE6LXBMLDPX6IYLGD-DDB_FULLTEXT_00000006"), /issuepage=6$/);
    const item = press.pressItem(r.pages[0], "x");
    assert.equal(cite.formatFull(item, { ...cite.citeDefaults, archiveUrls: false }), "Hamburger Echo, 07.06.1929, S. 5");
    assert.equal(cite.formatFull({ ...item, title: "Kunst und Rasse", authors: ["Meier, Hans"] }, { ...cite.citeDefaults, archiveUrls: false }), "Meier, Hans: Kunst und Rasse, in: Hamburger Echo, 07.06.1929, S. 5");
    assert.equal(cite.formatFull({ ...item, container: "Süddeutsche Zeitung", title: "Süddeutsche Zeitung vom 10.6.1929", place: "Stuttgart" }, { ...cite.citeDefaults, archiveUrls: false }), "Süddeutsche Zeitung (Stuttgart), 07.06.1929, S. 5");
    assert.match(press.excerpt("x ".repeat(200) + "der <em>Name</em> steht hier " + "y ".repeat(300)), /^… x .*<em>Name<\/em>.* …$/);
    assert.equal(cite.missingFields(item).length, 0);
    // Zwei Ausgaben derselben Zeitung sind zwei Quellen, auch wenn die Titel fast gleich lauten.
    assert.equal(smart.indexMaterial([item])({ ...item, title: "Hamburger Echo vom 8.6.1929", url: item.url + "0" }), null);
    assert.equal(press.pressPhrase("Paul Schultze-Naumburg"), "Schultze-Naumburg"); assert.equal(press.pressPhrase("Hans Franck"), "Hans Franck");
  },
  "Volltexte: Abfragesprachen und Fundstellen aus fünf Beständen"() {
    assert.equal(papers.andQuery('"Schultze-Naumburg" Heimat* -Bier'), '"Schultze-Naumburg" AND Heimat* AND NOT Bier');
    assert.equal(papers.ddcQuery('Heimatschutz "Naumburger Dom" -Bier', 1900, 1910), 'Heimatschutz && "Naumburger Dom" && !Bier #within file #asc_date[1900,1910]');
    assert.equal(papers.ddcQuery("a' || b) #x"), "a && b && x #within file");
    const lu = papers.parseLux({ data: { numFound: 36, articles: [{ id: "a", pid: "ark:70795/cqctwv", collection: "luxwort", begin: "DTL54", title: "Adlerschild für Schultze-Naumburg.", date: "1944-06-12", wordCoordinateSnippets: [{ coordinates: [{ word: "Schultze-Naumburg.", page: "ALTO00002", hit: true }, { word: "Der", hit: false }] }] }] } }).pages[0];
    assert.equal(lu.url, "https://viewer.eluxemburgensia.lu/ark:70795/cqctwv/pages/2/articles/DTL54");
    assert.equal(cite.formatFull(press.pressItem(lu, "x", papers.stocks[0]), { ...cite.citeDefaults, archiveUrls: false }), "Adlerschild für Schultze-Naumburg, in: Luxemburger Wort, 12.06.1944, S. 2");
    const cz = papers.parseKramerius({ response: { numFound: 1, docs: [{ PID: "uuid:1", datum_str: "11.10.1902", details: ["1 \n ##TitlePage"], root_title: "Bohemia" }] }, highlighting: { "uuid:1": { text_ocr: ["<em>Schultze</em>-<em>Naumburg</em> sprach"] } } }).pages[0];
    assert.deepEqual([cz.date, cz.page, cz.snippets[0]], ["1902-10-11", 1, "… <em>Schultze-Naumburg</em> sprach …"]);
    const word = (w, hl = 0, ws = "1") => ({ w, hl_: hl, ws }), hit = (page) => ({ meta_: { basename: "PPN1", title: "Lesebuch", bibl: "Muff: Lesebuch. Berlin, 1899.", date_: "1899", editor: "Muff, Christian:Hopf, Jacob", publisher: "Grote", place: "Berlin", unterrichtsfach: "Deutsch" }, matches: [{ page }], ctx_: [[], [word("In"), word("Naumburg", 1), word(".", 0, "0")], []] });
    const gei = papers.parseDdc({ nhits_: 3, hits_: [hit("68"), hit("68"), hit("70")] }, "gei_digital"), book = press.pressItem(gei.pages[0], "Naumburg", papers.stocks.find((x) => x.id === "gei_digital"));
    assert.equal(gei.pages.length, 2); assert.equal(gei.pages[0].snippets[0], "In <em>Naumburg</em>."); assert.deepEqual(book.authors, ["Muff, Christian", "Hopf, Jacob"]); assert.equal(book.type, "book"); assert.match(book.url, /PPN1\/68\/$/);
  },
  "Rangfolge: Titel schlägt Zusammenfassung, Komposita zählen schwächer"() {
    const hit = (resultId, title, more = {}) => ({ resultId, title, authors: [], keywords: [], providers: ["dnb"], ...more });
    const list = [hit("a", "Kochen für Anfänger", { abstract: "Heimatschutz kommt hier einmal vor." }), hit("b", "Heimatschutz in Thüringen"), hit("c", "Die Heimatschutzbewegung in Thüringen"), hit("d", "Gartenbau")];
    ranking.rankHits(list, { query: "Heimatschutz Thüringen" });
    const score = Object.fromEntries(list.map((x) => [x.resultId, x.match.score]));
    assert.equal(score.b, 100); assert.ok(score.b > score.c && score.c > score.a && score.a > score.d); assert.equal(score.d, 0);
    assert.deepEqual(list[0].match.missing, ["thueringen"].map((t) => ranking.tokens("Thüringen")[0] || t));
    assert.deepEqual(ranking.queryTerms({ query: "Schultze-Naumburg und die Kunst -Musik" }), ["schultze", "naumburg", "kunst"]);
    assert.deepEqual(ranking.highlight("Der Heimatschutz", ["heimatschutz"]).filter(([, h]) => h).map(([t]) => t), ["Heimatschutz"]);
    assert.match(ranking.excerpt("Wort ".repeat(80) + "Naumburg am Ende", ["naumburg"]), /^… .*Naumburg/);
  },
  "Facetten zählen richtig und behalten ihre Alternativen"() {
    const hit = (y, language, author, providers) => ({ title: "T", publicationYear: y, language, authors: [author], providers, publicationType: "book" }), tools = { typeOf: () => "book", typeNames: { book: "Buch" } };
    const list = [hit("1904", "ger", "Schultze-Naumburg, Paul", ["dnb", "haab"]), hit("1906", "de", "Paul Schultze-Naumburg", ["dnb"]), hit("2014", "en", "Day, Lara", ["penn"])];
    assert.deepEqual(ranking.facet(list, "sprache", {}, tools).map((v) => [v.label, v.n]), [["Deutsch", 2], ["Englisch", 1]]);
    assert.deepEqual(ranking.facet(list, "person", {}, tools).map((v) => v.n), [2, 1]);
    const chosen = { sprache: ["Deutsch"] };
    assert.equal(ranking.filterHits(list, chosen, tools).length, 2);
    assert.equal(ranking.facet(list, "sprache", chosen, tools).length, 2);
    assert.deepEqual(ranking.facet(list, "katalog", chosen, tools).map((v) => [v.key, v.n]), [["dnb", 2], ["haab", 1]]);
    assert.equal(ranking.filterHits(list, { jahr: [1900, 1909] }, tools).length, 2);
    const { bars, step } = ranking.yearBars(list, {}, tools); assert.equal(step, 5); assert.equal(bars.reduce((n, b) => n + b.n, 0), 3);
    const old = ranking.yearBars([hit("1480"), ...Array.from({ length: 60 }, (_, i) => hit(String(1900 + i)))], {}, tools); assert.deepEqual([old.bars[0].from, old.bars[0].early, old.step], [1480, 1905, 5]);
    const t = ranking.catalogTotals(new Map([["dnb", { total: 86, n: 24 }], ["crossref", { total: 9707, n: 25 }], ["slub", { total: 25, n: 25 }], ["zdb", { total: 0, n: 0 }], ["ndl", { error: "429" }]]));
    assert.deepEqual([t.sum, t.atLeast, t.withHits, t.failed, t.rows[0].id, t.rows.at(-1).id], [111, true, 3, 1, "dnb", "crossref"]);
  },
  "KI-Antworten: Belege verweisen, erfundene Nummern fallen auf, kein HTML kommt durch"() {
    const text = "## Stand\nViel **Material** [1, 2] und [2-3], dazu [9].\n<img src=x onerror=alert(1)>\n\n## Nächste Schritte\n- Findbuch lesen [1]\n\n## Suchwörter\n- `Heimatschutz Saaleck`\n1. Dürerbund";
    const html = ki.answerHtml(text, 3, { tasks: true });
    assert.equal((html.match(/data-ref=/g) || []).length, 5);
    assert.match(html, /ref wrong[^>]*>9\?/); assert.ok(!html.includes("<img")); assert.match(html, /data-task="Findbuch lesen"/);
    assert.deepEqual(ki.suggestedQueries(text), ["Heimatschutz Saaleck", "Dürerbund"]);
    const prompt = ki.resultPrompt("ueberblick", { project: { researchQuestion: "Warum?", notes: "GEHEIM" }, request: { query: "Saaleck" }, items: [{ title: "T", authors: ["A"], publicationYear: "1904", abstract: "x".repeat(5000) }], total: 7 });
    assert.ok(prompt.includes("Warum?") && prompt.includes("[1] A. T. 1904") && !prompt.includes("GEHEIM") && prompt.length < 2500);
    assert.ok(!ki.projectPrompt({ project: { name: "P", notes: "GEHEIM" }, items: [{ id: "a", title: "T", note: "PRIVAT", kind: "source" }] }).match(/GEHEIM|PRIVAT/));
  },
  "Suchräume: jeder findet Quellen, eigene Auswahl hat Vorrang"() {
    const all = catalogs.catalogs.map((c) => ({ ...c, group: catalogs.groupOf(c) })), ids = (r) => r.list.map((c) => c.id);
    assert.ok(all.every((c) => catalogs.groups.includes(c.group)));
    for (const s of catalogs.spaces) assert.ok(all.filter(s.has).length > 2, s.id);
    assert.equal(choose.pickSources(all, catalogs.spaces).preset, "empfohlen");
    assert.deepEqual(ids(choose.pickSources(all, catalogs.spaces, { preset: "eigene", own: ["haab", "gibt-es-nicht"] })), ["haab"]);
    assert.equal(choose.pickSources(all, catalogs.spaces, { preset: "eigene", own: [] }).preset, "empfohlen");
    assert.ok(!ids(choose.pickSources(all.map((c) => ({ ...c, enabled: c.id !== "haab" })), catalogs.spaces, { preset: "region" })).includes("haab"));
  },
  "Internationale Quellen"() {
    const it = catalogs.parseSbn({ numFound: 1, briefRecords: [{ codiceIdentificativo: "IT\\ICCU\\PMI\\0038698", titolo: "Bruno Giacometti, architekt / Herausgeber: X", autorePrincipale: "Rossi, Aldo <1931-1997>", pubblicazione: "Chur : Verlag Bündner Monatsblatt, 2008", livello: "Monografia" }] }).items[0];
    assert.deepEqual([it.title, it.authors[0], String(it.year), it.place, it.publisher], ["Bruno Giacometti, architekt", "Rossi, Aldo", "2008", "Chur", "Verlag Bündner Monatsblatt"]);
    const jp = catalogs.parseJstage("<feed><opensearch:totalResults>60</opensearch:totalResults><entry><article_title><en><![CDATA[Hannes Meyer]]></en><ja><![CDATA[X]]></ja></article_title><article_link><en>https://a</en></article_link><author><en><name><![CDATA[Hideo Tomita]]></name></en><ja><name>Y</name></ja></author><material_title><en><![CDATA[Journal]]></en></material_title><prism:startingPage>49</prism:startingPage><prism:endingPage>56</prism:endingPage><pubyear>2014</pubyear></entry></feed>");
    assert.deepEqual([jp.total, jp.items[0].title, jp.items[0].authors, jp.items[0].pages], [60, "Hannes Meyer", ["Hideo Tomita"], "49–56"]);
    const ia = papers.parseArchiveText({ response: { body: { hits: { total: 5644, hits: [{ fields: { identifier: "x", title: "Reformarchitektur", creator: ["Hofer, Sigrid"], year: 2005, __href__: "/details/x?q=a" }, highlight: { text: ["den {{{Schultze-Naumburg}}} in"] } }] } } } }).pages[0];
    assert.deepEqual([ia.snippets[0], ia.url], ["… den <em>Schultze-Naumburg</em> in …", "https://archive.org/details/x?q=a"]);
    const ob = papers.parseOldBailey({ hits: { total: 1, hits: [{ _source: { idkey: "t17270705-18", title: "Henry Bayley. Theft. 5th July 1727.", text: "Henry Bayley , of St. George's Hanover-Square" } }] } }, "Hanover").pages[0];
    assert.equal(ob.date, "1727-07-05"); assert.match(ob.snippets[0], /<em>Hanover<\/em>/);
    const sw = topics.parseKsamsok('<totalHits>18</totalHits><pres:item xmlns:pres="x"><pres:entityUri>http://kulturarvsdata.se/APS/item/57124</pres:entityUri><pres:type>Litteratur</pres:type><pres:id>57124</pres:id><pres:itemLabel>Die Löwenapotheke In Naumburg</pres:itemLabel><pres:timeLabel>1935</pres:timeLabel><pres:representation format="HTML">http://kulturarvsdata.se/APS/item/html/57124</pres:representation></pres:item>', { id: "k", name: "K" });
    assert.deepEqual([sw.total, sw.hits[0].title, sw.hits[0].date, sw.hits[0].url], [18, "Die Löwenapotheke In Naumburg", "1935", "https://kulturarvsdata.se/APS/item/html/57124"]);
  },
  "Archivalien zum Thema und weitere Personenbestände"() {
    assert.equal(topics.solrWords('Naumburg "Dom" -Bier Schultze-Naumburg'), '+Naumburg +Dom -Bier +"Schultze-Naumburg"');
    const th = archives.parseThulb({ response: { numFound: 16, docs: [{ id: "HisBest_imgitem_00000324", title: ["Diederichs-Graphik 0095", "Titelzeichnung"], date: ["1899", "2013-01-01T00:00:00.000Z"], shelfmark: ["Diederichs-Graphik 0095"], facetObjectType: "Bild" }] } }, names.emptyPerson(), { id: "t", name: "T" });
    assert.deepEqual([th.hits[0].title, th.hits[0].date, th.hits[0].archive.reference], ["Titelzeichnung", "1899", "Diederichs-Graphik 0095"]);
    const db = archives.parseBiographie({ response: { numFound: 1, docs: [{ id: "sfz1644", defgnd: "118651218", defnam: "Avenarius, Ferdinand", r_flr: "\n 1856-12-20\n – \n 1923-09-22\n", f_pids: ["NDB/ADB/Index", "Kalliope-Verbund"] }] } }, { ...names.emptyPerson(), birthYear: "1856" }, { id: "d", name: "D" }).hits[0];
    assert.equal(db.date, "1856-12-20–1923-09-22"); assert.equal(db.pro.length, 1); assert.match(db.details[0], /^Verzeichnet in: Kalliope-Verbund$/);
    const oa = archives.parseOpenArch({ response: { number_found: 5, docs: [{ identifier: "x", archive_code: "nar", archive_org: "NARA", personname: "Artur Schultze-Naumburg", eventtype: "Lidmaatschap NSDAP", eventplace: ["Berlin-Grunewald"], sourcetype: "NSDAP-ledenkartotheek", relationtype: "Geregistreerde", eventdate: { year: 1930, month: 7, day: 1 }, url: "https://x" }] } }, names.emptyPerson(), { id: "o", name: "O" }).hits[0];
    assert.deepEqual([oa.date, oa.details[0], oa.archive.collection], ["1930-07-01", "Mitgliedschaft in der NSDAP, Berlin-Grunewald", "NSDAP-Mitgliederkartei"]);
  },
  "Weitere Kataloge: Dublin Core, UNIMARC und JSON"() {
    const kb = catalogs.parseKb('<srw:numberOfRecords>143</srw:numberOfRecords><srw:recordData><dc:date>Sun Jan 01 00:00:00 CET 1939</dc:date><dc:publisher>Euskirchen : Volksblatt Verlag</dc:publisher><dc:title>Voorloper: X</dc:title><dc:title>Rheinischer Heimatbund</dc:title><dc:language>duits</dc:language><dc:language>ger</dc:language><dcx:recordIdentifier>https://opc-kb.oclc.org/DB=1/PPN?PPN=050663569</dcx:recordIdentifier></srw:recordData>');
    assert.deepEqual([kb.total, kb.items[0].title, kb.items[0].year, kb.items[0].place, kb.items[0].publisher], [143, "Rheinischer Heimatbund", "1939", "Euskirchen", "Volksblatt Verlag"]);
    const su = catalogs.parseSudoc('<srw:numberOfRecords>7</srw:numberOfRecords><record><controlfield tag="001">17855569X</controlfield><datafield tag="200"><subfield code="a">Heimatschutz</subfield><subfield code="e">Mitteilungen</subfield></datafield><datafield tag="210"><subfield code="a">Berlin</subfield><subfield code="d">1904</subfield></datafield><datafield tag="700"><subfield code="a">Rudorff</subfield><subfield code="b">Ernst</subfield></datafield></record>');
    assert.deepEqual([su.items[0].title, su.items[0].authors[0], String(su.items[0].year)], ["Heimatschutz. Mitteilungen", "Rudorff, Ernst", "1904"]);
    const li = catalogs.parseLibris({ xsearch: { records: 100, list: [{ identifier: "http://libris.kb.se/bib/6600350", title: "Heimatschutz", creator: "Rudorff, Ernst", isbn: "3876671396", type: "book", publisher: "St. Goar : Reichl", date: "1994" }] } }).items[0];
    assert.deepEqual([li.place, li.publisher, li.authors[0]], ["St. Goar", "Reichl", "Rudorff, Ernst"]);
    const ha = catalogs.parseHarvard({ pagination: { numFound: 1 }, items: { mods: { titleInfo: { title: "Heimatschutz =", subTitle: "Patrimoine" }, name: { namePart: "Schweizer Heimatschutz,", role: { roleTerm: { "#text": "author" } } }, originInfo: [{ dateIssued: "1906." }] } } }).items[0];
    assert.deepEqual([String(ha.year), ha.authors[0]], ["1906", "Schweizer Heimatschutz"]);
    assert.equal(new Set(catalogs.catalogs.map((c) => c.id)).size, catalogs.catalogs.length);
  },
  "Namen in der GND: zwei Dienste, Namensgleiche bleiben getrennt"() {
    const found = works.parseLobidPersons({ member: [{ gndIdentifier: "118585983", preferredName: "Muthesius, Hermann", type: ["Person"], dateOfBirth: ["1861-04-20"], dateOfDeath: ["1927-10-26"], professionOrOccupation: [{ label: "Architekt" }] }, { gndIdentifier: "125736851", preferredName: "Muthesius, Klaus", type: ["Person"] }, { gndIdentifier: "1", preferredName: "Muthesius, Hermann", type: ["UndifferentiatedPerson"] }] }, { name: "Hermann Muthesius" });
    assert.equal(found.length, 2); assert.equal(found[0].score, 1); assert.equal(found[0].life, "1861-1927"); assert.ok(found[1].score < 0.9);
  },
  "Orte: richtige Wahl unter Gleichnamigen, Stationen aus Lebenslauf und Briefen"() {
    const place = (preferredName, lon, lat) => ({ preferredName, type: ["PlaceOrGeographicName", "TerritorialCorporateBodyOrAdministrativeUnit"], geo: { lon, lat } });
    assert.equal(places.choosePlace("Naumburg (Saale)", [place("Naumburg (Kassel)", 9, 51), place("Naumburg (Saale)", 11.8, 51.1)]).geo.lon, 11.8);
    assert.equal(places.ambiguous("Haag", [place("Haag (Oberbayern)", 12.1, 48.1), place("Haag (Niederlande)", 4.3, 52)]), true); assert.equal(places.ambiguous("Weimar", [place("Weimar", 11.3, 50.9), place("Weimar (Lahn)", 8.7, 50.7)]), false);
    assert.equal(places.choosePlace("Jena", [{ preferredName: "Jena" }]), null);
    assert.deepEqual(places.pointOf({ hasGeometry: [{ asWKT: ["Point ( +011.329029 +050.980299 )"] }] }), [11.329029, 50.980299]);
    assert.equal(places.wider("Altenburg (Naumburg (Saale))"), "Naumburg (Saale)");
    const p = { id: "a", name: "A B", born: { date: "1869", place: "Naumburg" }, died: { date: "1949", place: "Jena" }, places: ["Saaleck (Bad Kösen)"], info: ["1901 nach Saaleck; 1904 Mitgründer"], letters: { places: [{ year: 1910, place: "Saaleck", n: 2, to: ["C D"] }] } };
    assert.deepEqual(places.placeEvents(p).map((e) => [e.year, e.kind]), [[1869, "geboren"], [1901, "Lebenslauf"], [1910, "Brief"], [1949, "gestorben"]]);
    const at = { naumburg: { lon: 11.8, lat: 51.1 }, [places.placeKey("Saaleck (Bad Kösen)")]: { lon: 11.7, lat: 51.1 }, jena: { none: true } }, g = atlas.gather([p], at);
    assert.equal(g.spots.length, 2); assert.equal(g.routes[0].legs.length, 1); assert.deepEqual(g.missing, ["Jena"]);
    assert.deepEqual(people.letterPlaces([{ year: 1904, place: "[Weimar]", people: [{ gnd: "1", role: "aut" }, { name: "X", role: "rcp" }] }, { year: 1904, place: "o. O.", people: [{ gnd: "1", role: "aut" }] }], "1"), [{ year: 1904, place: "Weimar", n: 1, to: ["X"] }]);
  },
  "Zeitleiste und Netz im Zeitverlauf"() {
    const row = lifetimes.lifeRow({ id: "a", name: "A B", born: { date: "1869-06-10" }, died: {}, info: ["1901 nach Saaleck"], letters: { years: [[1930, 2]] } });
    assert.deepEqual([row.from, row.to], [1869, 1930]);
    assert.deepEqual(lifetimes.inYear([row], 1901), [{ name: "A B", age: 32, notes: ["nach Saaleck"] }]);
    assert.equal(network.activeIn({ kind: "family", labels: ["Ehe 1922–1934"] }, 1930), true); assert.equal(network.activeIn({ kind: "family", labels: ["Ehe 1922–1934"] }, 1940), false);
    assert.equal(network.activeIn({ kind: "work", labels: ["Schüler von"] }, 1900), null); assert.equal(network.activeIn({ kind: "letters", labels: ["2 Briefe"], byYear: { 1904: 2 } }, 1910), false);
  },
  "Entdeckungen melden nur, was in den Daten steht"() {
    const make = (id, name, relations, extra = {}) => ({ id, name, gnd: id, born: { date: "1869" }, died: { date: "1949" }, places: [], info: [], relations, letters: { years: [], places: [] }, ...extra });
    const letter = { name: "Eugen Diederichs", gnd: "9", kind: "letters", label: "Briefe", count: 3, years: [1903, 1908], source: "Kalliope" };
    const groups = insights.discover([make("1", "Paul A", [letter, { name: "J. G. Schadow", gnd: "8", kind: "work", label: "Schüler von", source: "Wikidata", lived: [1764, 1850] }], { letters: { years: [[1952, 1]], places: [{ year: 1899, place: "Berlin", n: 1, to: [] }] } }), make("2", "Ernst B", [letter], { letters: { years: [], places: [{ year: 1899, place: "Berlin", n: 1, to: [] }] } })]);
    const of = (k) => groups.find((g) => g.kind === k)?.list || [];
    assert.equal(of("bridge")[0].add.name, "Eugen Diederichs"); assert.match(of("place")[0].title, /Berlin/); assert.equal(of("doubt").length, 2);
    assert.deepEqual(insights.discover([make("1", "Paul A", []), make("2", "Ernst B", [])]), []);
  },
  "Statistik zählt Jahrzehnte, Belege und Lücken"() {
    const e = stats.evaluate({ now: Date.UTC(2026, 11, 23), material: [{ id: "a", kind: "source", type: "book", title: "Heimatschutz", authors: ["Rudorff, Ernst"], year: "1901", place: "Berlin", status: "geprueft", addedAt: "2026-12-01T10:00:00Z" }, { id: "b", kind: "literature", type: "book", title: "Heimatschutz heute", authors: [], year: "1998", status: "offen" }, { id: "c", kind: "literature", type: "book", title: "Weg", year: "1990", status: "verworfen" }], paper: { content: '<h1>Einleitung</h1><p>Zehn Zchn.<sup class="fn" data-fn="f1">1</sup></p>', footnotes: [{ id: "f1", refId: "a" }, { id: "alt", refId: "b" }] } });
    assert.deepEqual([e.total, e.sources, e.checked, e.cited.length, e.chars, e.notes], [2, 1, 1, 1, 10, 1]);
    assert.deepEqual([e.groups[0], e.byGroup("source")[0], e.words[0][1]], [1900, 1, 2]);
    assert.ok(e.missing.some(([n]) => n === "Autor:in"));
  }
};
for (const [name, run] of Object.entries(checks)) { run(); console.log("[OK] " + name); }
