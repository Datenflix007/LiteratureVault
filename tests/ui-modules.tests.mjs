// Prüft Suche, Werkverzeichnis, Zeitschriftenregister und Zitate an aufgezeichneten
// Antworten der Archive. Aufruf: node tests/ui-modules.tests.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (name) => readFileSync(new URL("fixtures/" + name, import.meta.url), "utf8");
const ui = (name) => import(new URL("../ui/js/" + name, import.meta.url));
const [names, nsdap, archives, works, journals, cite, smart, docx, store] = await Promise.all(["names.js", "nsdap.js", "archives.js", "works.js", "journals.js", "cite.js", "smart.js", "docx.js", "store.js"].map(ui));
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
  }
};
for (const [name, run] of Object.entries(checks)) { run(); console.log("[OK] " + name); }
