# LiteratureVault

![Projektübersicht mit nächstem Schritt und Verlauf](docs/screenshots/uebersicht.png)

LiteratureVault führt eine Forschungsarbeit von der ersten Suche bis zum
fertigen Text: Literatur und Archivalien finden, im Handapparat sammeln, in
Zotero ablegen, schreiben und dabei direkt zitieren. Texte, Quellen, Aufgaben
und Projektordner bleiben
auf Ihrem Rechner bzw. in Ihrem bereits synchronisierten Cloud-Ordner – nicht
in GitHub und nicht in Git LFS.

> **Beta (Version 0.5.0).** Die Fassung ohne Docker wurde unter Linux
> gestartet und getestet (WebDAV, Oberfläche, Projekte), unter Windows und
> macOS steht ein vollständiger Durchlauf noch aus. Archivsuche und Schreiben
> sind neu und bisher mit aufgezeichneten Archivantworten und einem simulierten
> Zotero geprüft, noch nicht im Alltag.
> Legen Sie vor dem ersten Einsatz eine Sicherung Ihrer Zotero-Bibliothek an
> und melden Sie Fehler unter
> [Issues](https://github.com/Datenflix007/LiteratureVault/issues).

### Was Sie vorher brauchen

- [Zotero 10](https://www.zotero.org/download/)
- Einen **lokalen** Ordner, den OneDrive, Nextcloud Desktop oder Dropbox bereits
  synchronisiert. Ein Freigabelink allein reicht nicht aus.

### 1. Starten

1. Dieses Repository herunterladen oder klonen.
2. Im Projektordner starten:
   - **Windows:** `quickstart.bat` doppelklicken.
   - **macOS / Linux:** im Terminal `./quickstart.sh` ausführen (benötigt
     [PowerShell 7](https://learn.microsoft.com/de-de/powershell/scripting/install/installing-powershell)
     für die Oberfläche; das Skript bietet die Installation an).
3. Beim ersten Start die Fragen beantworten (Cloud-Anbieter und Ordner). Die
   GitHub-Angaben können leer bleiben. Die Antworten stehen danach in der
   lokalen Datei `.env`.
4. Warten, bis `Fertig! Alle Dienste laufen.` erscheint. Danach öffnet sich die
   Oberfläche unter [http://localhost:8765](http://localhost:8765).

Docker wird nicht mehr benötigt. Der WebDAV-Server für Zotero ist
[rclone](https://rclone.org/): Der Quickstart lädt beim ersten Start die
passende Programmdatei für Windows, macOS oder Linux nach `.tools/rclone/`,
prüft ihre SHA-256-Prüfsumme und startet sie nur für diesen Rechner
(`127.0.0.1:8080`, nicht aus dem WLAN erreichbar). Ein bereits installiertes
`rclone` wird mitbenutzt. Beim ersten Start erzeugt der Quickstart außerdem ein
zufälliges WebDAV-Passwort in `.env`.

Wer den bisherigen Docker-Container behalten möchte, setzt in `.env`
`WEBDAV_BACKEND=docker`. Beim Umstieg von Docker auf rclone den alten
Container einmalig mit `docker compose down` entfernen, sonst belegt er
weiterhin Port 8080. Die Daten liegen in beiden Fällen im selben Ordner
(`ZOTERO_STORAGE_PATH`).

### Zugriffsschutz der lokalen Oberfläche

Der lokale Server unter `localhost:8765` beantwortet nur Anfragen der eigenen
Oberfläche und von `https://datenflix007.github.io`. Anfragen anderer
Webseiten werden mit 403 abgewiesen, damit keine fremde Seite Projekte ändern
oder mit dem GitHub-Token Issues anlegen kann. Weitere Origins lassen sich in
`.env` unter `VAULT_ALLOWED_ORIGINS` (kommagetrennt) freigeben.

### Verlauf der Projekte

Der Verlauf auf der Startseite zeigt **nicht** die GitHub- oder
Repository-Historie. Jede aktive Forschungsarbeit erhält eine eigene Farbe und
eine Zeitlinie mit lokal gespeicherten Ereignissen, zum Beispiel Projektanlage,
Aufgabenänderungen und Zotero-Verknüpfungen. Die Datenbank liegt im gewählten,
bereits synchronisierten Arbeitsordner unter
`Projekte/.myliteraturevault-projectgraph.sqlite`; sie wird weder in Git noch
in Git LFS aufgenommen.

Unter Windows lädt `quickstart.bat` beim ersten Start die offizielle SQLite-
Kommandozeile nach `.tools/sqlite/sqlite3.exe` und prüft sie vor dem UI-Start.
Unter macOS und Linux wird das installierte `sqlite3` benutzt (Linux z. B.
`sudo apt install sqlite3`).
Danach arbeitet die Zeitlinie offline und ohne separaten Datenbankserver.

### 2. Zotero einmalig verbinden

1. In Zotero **Bearbeiten → Einstellungen → Sync → Datei-Synchronisation**
   öffnen.
2. Als Methode **WebDAV** wählen.
3. Eintragen:

   ```text
   URL:       http://localhost:8080
   Benutzer:  zotero
   Passwort:  siehe .env
   ```
4. **Server prüfen** wählen.

Kopieren Sie zuerst `.env.example` nach `.env` und tragen Sie die lokalen Werte
nur in `.env` ein. Diese Datei wird nicht in Git committet. Ändern Sie
`ZOTERO_STORAGE_PATH` nur auf einen tatsächlich lokal
verfügbaren und von einem Cloud-Desktop-Client synchronisierten Ordner.
Der Quickstart legt darin auch den benötigten Unterordner `zotero` an: Zotero
schreibt seine Anhangsdateien automatisch nach `…/zotero/<Schlüssel>.zip`.
Die in Zotero eingetragene URL bleibt trotzdem `http://localhost:8080`.

### 3. LiteratureVault-Plugin installieren

Das Plugin ist erforderlich, damit neu angelegte Projekte als Zotero-Sammlungen
erscheinen und Recherchetreffer importiert werden können.

1. Im Projektordner PowerShell öffnen und das Paket bauen:

   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File .\build-zotero-plugin.ps1
   ```
2. In Zotero **Extras → Erweiterungen → Zahnrad → Add-on aus Datei
   installieren…** wählen.
3. `dist\literaturevault-zotero.xpi` auswählen und Zotero neu starten.
4. In Zotero **Ansicht → LiteratureVault-Projekte mit Zotero
   synchronisieren** wählen.

Die Erweiterung ist Version **0.5.0** und für Zotero `10.0.*` vorgesehen. Sie
prüft beim Start und danach etwa alle 30 Sekunden, ob ein Abgleich ansteht.

## So benutzen Sie das Tool

### Projekt anlegen und mit Zotero prüfen

1. In der Übersicht **Neues Projekt** wählen und einen Projektnamen vergeben.
2. Öffnen Sie danach in Zotero **Meine Bibliothek**. Es sollte diese Struktur
   geben:

   ```text
   Meine Bibliothek/
     Ihr Projekt/
       Literatur/
       Quellen/
   ```
3. Fehlt die Sammlung, prüfen Sie, ob das Plugin aktiviert ist, starten Sie
   Zotero neu und führen Sie den Menüpunkt für den Projekt-Abgleich erneut aus.

![Projektordner und passende Zotero-Sammlung](docs/screenshots/03-ordnerstruktur.svg)

### Aufbau

Jedes Projekt hat fünf Reiter: **Überblick**, **Recherche**, **Material**,
**Schreiben** und **Aufgaben**. Neben Recherche und Schreiben liegt der
**Handapparat**, also alles, was Sie für dieses Projekt gesammelt haben. Gold
markiert Quellen, Blau markiert Literatur. Der Überblick nennt den nächsten
sinnvollen Schritt; der Vorschlag folgt festen Regeln aus dem Projektstand.
**Strg+K** springt zu Projekten, Titeln und Befehlen.

### Literatur suchen

1. Unter **Recherche → Literatur** einen Suchbegriff eingeben. Ohne Projekt geht
   das auch auf der Startseite.
2. Oben steht, wie viele Treffer jeder Katalog meldet. Links grenzen Jahr,
   Einordnung, Art, Sprache, Personen, Schlagwörter und Zugang ein.
3. **Übernehmen** legt den Titel in den Handapparat, ein Klick auf den Titel
   zeigt alle Angaben.

Mehrere Kataloge werden gleichzeitig gefragt, die schnellen zuerst, und Treffer
erscheinen laufend. Gleiche
Titel aus mehreren Katalogen werden zusammengelegt.

Geladen werden je Katalog zunächst 25 Titel, die Zahl neben dem Namen nennt alle
Treffer dort. Crossref, Harvard, lobid, SBN und Zenodo verlangen nicht alle
Suchwörter; ihre Zahl ist mit „rund“ markiert und fehlt in der Summe. Mehrere
Werte einer Facette gelten als ODER, verschiedene Facetten als UND. Mit
gedrückter Umschalttaste wird aus zwei Jahresbalken ein Zeitraum.

Unter dem Suchfeld steht, wo gesucht wird: **Empfohlen**, **Region**,
**Deutschsprachig**, **International**, **Aufsätze**, **Alte Drucke** oder
**Alles**. Ein Klick genügt. **Anpassen** öffnet die Liste aller Kataloge mit
Suchfeld; was Sie dort ändern, bleibt als **Eigene Auswahl** gespeichert. Die
Suche nach Archivalien und nach Personen funktioniert genauso.

| Gruppe | Kataloge |
| --- | --- |
| Thüringen, Sachsen-Anhalt, Sachsen | ThULB Jena, Herzogin Anna Amalia Bibliothek, ULB Sachsen-Anhalt, UB Erfurt mit Forschungsbibliothek Gotha, Bauhaus-Universität Weimar, UB Magdeburg, SLUB Dresden |
| Deutschland, Österreich, Schweiz | Deutsche Nationalbibliothek, K10plus/GVK, K10plus Südwest (SWB), ZDB, EZB, SUB Hamburg, UB Kiel, UB Greifswald, UB Rostock, Landesbibliothek Schwerin, Leibniz Bibliothek Hannover, Herzog August Bibliothek, SUB Göttingen, hbz-Verbund, Österreichische Nationalbibliothek, Österreichischer Verbund, swisscovery |
| Europa | Oxford (Bodleian), National Library of Scotland, Norwegischer Verbund (BIBSYS), Nasjonalbiblioteket, LIBRIS, Koninklijke Bibliotheek, Bibliothèque nationale de France, SUDOC, Katalonischer Verbund (CCUC), SBN Italien, Biblioteka Narodowa |
| Weltweit | Harvard Library, Princeton, University of Pennsylvania, Orbis Cascade Alliance, CiNii Japan, National Diet Library, Open Library |
| Aufsätze und Forschung | OpenAlex, Crossref, OpenAIRE, Online Contents, DOAJ, DataCite, Zenodo, HAL, theses.fr, Digitale Bibliothek Thüringen, edoc HU Berlin, KOPS Konstanz, Helda Helsinki, Semantic Scholar |
| Alte Drucke und Digitalisate | VD 17, VD 18, CERL Heritage of the Printed Book, IKAR (Landkarten), Wellcome Collection, Deutsches Textarchiv, Internet Archive, Wikisource |
| Fachdatenbanken | Zenon (Archäologie), EconBiz (Wirtschaft), ERIC (Bildung), arXiv (Informatik), Europe PMC (Medizin), J-STAGE (Japan) |

JSTOR, BASE, DDB und Europeana brauchen einen Zugang. Unter **Auch hier suchen**
öffnen sich Google Scholar, JSTOR, HathiTrust, Gallica und weitere mit Ihren
Suchwörtern im Browser.

![Literatursuche mit Auswahl der Kataloge](docs/screenshots/recherche-auswahl.jpg)

### KI-Unterstützung

Freiwillig und nur auf Klick. **Einrichten** steht über der Trefferliste und
unter **Einstellungen → KI-Unterstützung**.

| Anbieter | Zugang |
| --- | --- |
| Claude, ChatGPT, Mistral | eigener API-Schlüssel, getrennt vom Abo abgerechnet |
| Academic Cloud (GWDG) | für Hochschulen, Schlüssel auf Antrag |
| Ollama, LM Studio | Modell auf diesem Rechner, nichts verlässt ihn |
| andere | jede OpenAI-kompatible Adresse |

Bei den Treffern gibt es einen Überblick, eine Leseempfehlung und bessere
Suchwörter. Grundlage sind die 30 passendsten Titel nach den gesetzten Filtern.
Im Überblick des Projekts nennt die **KI-Einschätzung** Lücken und nächste
Schritte, die sich als Aufgabe übernehmen lassen.

Nummern in der Antwort führen zum Titel; Nummern, die es in der Liste nicht
gibt, sind durchgestrichen. Ob ein Beleg inhaltlich stimmt, prüft das Programm
nicht. Das Modell kennt nur Titelangaben und Zusammenfassungen, keine Volltexte.

Ohne Schlüssel: Das Menü daneben kopiert den fertigen Auftrag zum Einfügen in
Claude, ChatGPT oder Le Chat.

### Archivalien und Bilder zu einem Thema

**Recherche → Archivalien und Bilder** fragt mit einem Ort oder Thema
Archivportal-D, Kalliope, die Sammlungen der ThULB Jena (Collections@UrMEL),
museum-digital, Deutsche Digitale Bibliothek, Wikimedia Commons, EHRI, das
Schwedische Reichsarchiv, das schwedische Kulturerbe (K-samsök), Arachne, das
Victoria and Albert Museum, das Smithsonian, das Cleveland Museum of Art, das
Statens Museum for Kunst in Kopenhagen, Digital Commonwealth und die Bilder,
Karten, Filme und Tonaufnahmen des Internet Archive. Mit
eigenem Schlüssel kommen Europeana und NARA dazu. **Personen am Ort** listet
Einträge von Open Archives zu einem Ortsnamen, für deutsche Orte vor allem aus
der NSDAP-Mitgliederkartei. Orte gleichen Namens stehen dort zusammen, und ein
Eintrag ist nur ein Hinweis auf die Karte.

### In Zeitungen und Volltexten suchen

**Recherche → Zeitungen und Volltexte** durchsucht 15 Bestände. Die Zahl hinter
jedem Namen zeigt, wo es Treffer gibt.

| Bestand | Inhalt |
| --- | --- |
| Deutschland | Deutsches Zeitungsportal, mit Verlauf und Ortsfilter |
| Luxemburg | Luxemburger Wort, Escher Tageblatt und andere, nach Artikeln erschlossen |
| Tschechien | Periodika der Nationalbibliothek Prag, darunter Bohemia |
| Niederlande, Norwegen | Delpher und Nasjonalbiblioteket, auch deutsche Besatzungszeitungen |
| Schulbücher | GEI-Digital, 1648 bis 1921 |
| Börsenblatt, Gartenlaube, Textarchiv, Reichstag, Dingler | Korpora des DWDS |
| Internet Archive | Volltext gescannter Bücher und Zeitschriften; der dortige Dienst fällt zeitweise aus |
| Wikisource, deutsch und englisch | Lexika wie ADB, Pierer, Meyers und Encyclopædia Britannica 1911 |
| Old Bailey | Londoner Strafprozesse, 1674 bis 1913 |

Mehrere Wörter müssen auf derselben Seite oder im selben Text stehen, `"feste
Wendung"` hält Wörter zusammen, `-Wort` schließt aus, `Wort*` steht für jede
Endung. Beim deutschen Bestand zeigt ein Diagramm, wann ein Begriff vorkam, ein
Klick darauf grenzt den Zeitraum ein. Übernommene Seiten werden als Zeitung
zitiert:

> Süddeutsche Zeitung (Stuttgart), 10.06.1929, S. 11

Die Überschrift des Artikels kennt das deutsche Portal nicht. Tragen Sie sie im
Handapparat als Titel ein, dann steht sie auch in der Fußnote. Die
Texterkennung liest Fraktur oft falsch, und wie viele Zeitungen digitalisiert
sind, schwankt stark: Der Verlauf ist ein Hinweis, keine Statistik.

![Volltextsuche in Schulbüchern](docs/screenshots/recherche-volltexte.jpg)

### Eine Person in Archiven suchen

**Recherche → Person in Archiven** fragt mehrere Bestände gleichzeitig ab:
Archivportal-D und Deutsche Digitale Bibliothek, Kalliope (Briefe und
Nachlässe), Deutsches Zeitungsportal, museum-digital, Collections@UrMEL,
Deutsche Biographie (Index von über hundert Projekten), Open Archives, PMB, Germania Sacra (Geistliche, auch Domstift Naumburg), FactGrid, EHRI,
Wikidata mit Stolpersteinen, Wikisource, Europeana, den NARA-Katalog und die
NSDAP-Mitgliederkartei (NARA A3340). Weitere Datenbanken ohne freie
Schnittstelle, etwa Arolsen Archives, invenio, Landesarchiv Sachsen-Anhalt und
Deutsche Inschriften Online, werden als Link angeboten. Für schriftliche Anfragen
entsteht aus denselben Angaben ein Brief.

An jedem Fund steht, was für und was gegen dieselbe Person spricht, etwa ein
abweichendes Geburtsdatum. Das ist eine Lesehilfe: Der Kartentext ist maschinell
gelesen und fehlerhaft. Prüfen Sie jeden Fund am Original. Kein Treffer beweist
nichts.

![Personensuche mit Begründung je Fund](docs/screenshots/recherche-personen.png)

### Werke einer Person und Zeitschriftenregister

- **Werke einer Person** bestimmt zuerst die Person über die GND und stellt dann
  aus DNB, Crossref und OpenAlex ein Werkverzeichnis ohne Dubletten zusammen.
- **Zeitschriften** liest die Inhaltsverzeichnisse digitalisierter Bände der
  UB Heidelberg oder der ThULB und macht daraus ein Register nach Autor:innen.

Beide Bibliotheken lassen zeitweise nur Browser zu. LiteratureVault umgeht
diese Prüfung nicht, sondern meldet sie. Sie können die Bandseiten dann selbst
im Browser speichern und die Dateien einlesen.

![Werkverzeichnis einer Person](docs/screenshots/recherche-werke.png)

### Zugänge für Archive

Die meisten Bestände brauchen keinen Schlüssel. Weitere tragen Sie unter
**Einstellungen → Schlüssel für Archive und Kataloge** ein; sie stehen danach
nur in der lokalen `.env`.

| Dienst       | Woher                                      |
| ------------ | ------------------------------------------ |
| NARA-Katalog | per E-Mail an Catalog_API@nara.gov         |
| Europeana    | https://pro.europeana.eu/page/get-api      |
| OpenAlex     | https://openalex.org/settings/api          |

This product uses the National Archives Catalog API but is not endorsed or
certified by the National Archives and Records Administration.

### Quellen, Literatur und „Unklar“ einordnen

Jedes Projekt hat im **Projektbrief** ein eigenes Grenzjahr (standardmäßig
1945). Die projektbezogene Suche trennt Treffer in **Quellen**,
**Sekundärliteratur** und **Unklar**. Die Zuordnung ist eine nachvollziehbare
Heuristik, keine automatische historische Aussage:

- Ein separat übermitteltes Entstehungsjahr eines Dokuments hat Vorrang vor dem
  Publikationsjahr. Eine 2008 veröffentlichte Edition eines Dokuments von 1939
  kann daher als Primärquelle erscheinen.
- Dokumenttyp, Titel, Abstract und Schlagwörter liefern zusätzliche Signale,
  etwa „Brief“, „Archiv“, „Tagebuch“ oder „Quellenedition“ für mögliche Quellen
  sowie „Studie“, „Analyse“ oder „Dissertation“ für Forschungsliteratur.
- Ein Publikationsjahr vor oder nach dem Grenzjahr ist ausschließlich ein
  schwaches Zusatzsignal. Fehlen belastbare Metadaten, bleibt der Treffer
  **Unklar** und wird als unsicher gekennzeichnet.

Direkt an jeder Trefferkarte können Sie **Quelle** oder **Literatur** wählen.
Diese manuelle Entscheidung wird ausschließlich für das gewählte Projekt
gespeichert und hat immer Vorrang vor der Automatik. Ist der Titel bereits in
Zotero importiert, verschiebt das Plugin beim nächsten Abgleich dieselbe
Zotero-Referenz in die passende Untersammlung. Der Eintrag, seine Metadaten und
seine Anhänge werden dabei nicht kopiert oder gelöscht.

### Relevanzscore: Formel und Grenzen

Die Trefferliste ist nach **Passung zur Suche** sortiert: BM25F über alle
geladenen Titel, gewichtet nach Titel (3), Personen (2), Schlagwörtern (1,5),
Zusammenfassung (0,8) und Reihe (0,6). Der beste Treffer hat 100. Der folgende
Score misst dagegen die **Passung zum Projekt** und ist als Sortierung wählbar.

Der Relevanzscore ist ein deterministischer Wert zwischen 0 und 100 und **keine
statistische Trefferwahrscheinlichkeit**. Er verwendet ausschließlich direkte,
normalisierte Wortübereinstimmungen zwischen dem Projektprofil
(Forschungsfrage, These, Schlagwörter, Begriffe, Fachgebiet und Suchanfrage)
und tatsächlich verfügbaren Metadaten des Treffers.

| Variable           | Bedeutung                                                                       |
| ------------------ | ------------------------------------------------------------------------------- |
| $r$              | betrachteter Treffer                                                            |
| $f$              | Metadatenfeld: Titel, Abstract, Schlagwörter oder Projektkontext               |
| $P$              | normalisierte Tokenfolge aus dem Projektprofil; Wiederholungen bleiben erhalten |
| $D_f(r)$         | Menge der normalisierten Begriffe im Feld $f$ des Treffers $r$              |
| $I$              | Menge der im Projekt als wichtig markierten Begriffe                            |
| $a(t)$           | Gewicht eines Profilbegriffs $t$: $2$ für $t \in I$, sonst $1$         |
| $m_f(r)$         | Übereinstimmung des Feldes $f$ in Prozent                                    |
| $w_f$            | Gewicht des Feldes $f$                                                        |
| $\mathcal{F}(r)$ | Menge der bei $r$ vorhandenen, nicht leeren Metadatenfelder                   |
| $S(r)$           | angezeigter Relevanzscore des Treffers $r$                                    |

Für jedes vorhandene Feld wird zunächst der gewichtete Anteil der
Profilbegriffe berechnet. $\mathbf{1}_{D_f(r)}(t)$ ist dabei $1$, wenn der
Begriff $t$ im jeweiligen Feld vorkommt, andernfalls $0$:

$$
m_f(r) =
\begin{cases}
\mathrm{round}_{0{,}1}\!\left(100 \cdot \dfrac{\sum\limits_{t \in P} a(t) \cdot \mathbf{1}_{D_f(r)}(t)}{\sum\limits_{t \in P} a(t)}\right), & \text{falls } P \ne \varnothing, \\
0, & \text{falls } P = \varnothing.
\end{cases}
$$

Aus diesen Feldwerten ergibt sich der Score. Leere Metadatenfelder gehören
nicht zu $\mathcal{F}(r)$ und werden damit transparent aus dem Nenner entfernt:

$$
S(r) =
\begin{cases}
\mathrm{round}_{0}\!\left(\dfrac{\sum\limits_{f \in \mathcal{F}(r)} w_f \cdot m_f(r)}{\sum\limits_{f \in \mathcal{F}(r)} w_f}\right), & \text{falls } \mathcal{F}(r) \ne \varnothing \text{ und ein Projektprofil vorliegt}, \\
0, & \text{sonst}.
\end{cases}
$$

Die Standardgewichte sind
$w_{\mathrm{Titel}} = 30$, $w_{\mathrm{Abstract}} = 40$,
$w_{\mathrm{Schlagwörter}} = 20$ und $w_{\mathrm{Projektkontext}} = 10$.
Der Projektkontext besteht ausschließlich aus vorhandenem Dokumenttyp und
Verlag; es wird kein zusätzlicher Inhalt hinzuerfunden. Die Schreibweise
$\mathrm{round}_{0{,}1}$ steht für die Rundung auf eine Nachkommastelle,
$\mathrm{round}_{0}$ für die Rundung auf eine ganze Zahl.

**Beispiel.** Für $m_{\mathrm{Titel}}(r) = 50\,\%$,
$m_{\mathrm{Abstract}}(r) = 25\,\%$,
fehlende Schlagwörter und $m_{\mathrm{Projektkontext}}(r) = 0\,\%$ gilt:

$$
S(r) = \mathrm{round}_{0}\!\left(
\dfrac{30 \cdot 50 + 40 \cdot 25 + 10 \cdot 0}{30 + 40 + 10}
\right) = \mathrm{round}_{0}(31{,}25) = 31.
$$

Die aufklappbare Begründung jeder Trefferkarte zeigt die tatsächlich
gefundenen Begriffe, Feldwerte, verwendeten Gewichte und fehlenden Metadaten.

### Handapparat und Zotero

Unter **Material** ergänzen Sie Signaturen und Notizen, setzen den Stand (zu
prüfen, geprüft, verworfen) und lassen fehlende Angaben über DOI oder ISBN
nachschlagen. Von hier legen Sie Titel in Zotero ab, einzeln oder alle auf
einmal. Archivalien behalten dabei Archiv, Signatur und Abrufdatum. Vorhandene
Einträge werden an DOI oder Signatur erkannt und wiederverwendet. Geschützte
PDFs werden nicht heruntergeladen.

Einlesen lassen sich BibTeX und Exporte aus archive-tracer, ausgeben BibTeX, CSV
und GEDCOM.

### Personen: Artikel, Netz, Zeit, Karte und Entdeckungen

Im Reiter **Personen** nehmen Sie jemanden mit Namen oder GND-Nummer auf. Namen
aus dem Material werden vorgeschlagen.

![Artikel über eine Person mit Einzelnachweisen](docs/screenshots/personen-artikel.png)

- **Artikel:** Lebensdaten, Familie, Ausbildung, Mitgliedschaften, Briefwechsel,
  Nennungen in der Presse, Fundorte der Handschriften und Literatur, zusammengesetzt
  aus GND, Wikidata, Kalliope, correspSearch, Zeitungsportal und Ihrem Material. Jede Angabe hat einen
  Einzelnachweis, ergänzt oder gedeutet wird nichts. Rote Namen haben noch keinen
  Artikel, ein Klick legt ihn an.

![Personennetz mit Familie, Briefen und Institutionen](docs/screenshots/personen-netz.png)

Die Briefe in diesen beiden Bildern sind Testdaten.

![Dasselbe Netz im Jahr 1905](docs/screenshots/personen-netz-1905.jpg)

Dieses und die folgenden Bilder zeigen echte Daten aus Kalliope, GND und
Wikidata, die Porträts stammen von Wikimedia Commons.

- **Netz:** zeigt, wer mit wem verwandt war, Briefe wechselte, lernte oder
  arbeitete. **Verbindung von … zu …** sucht den kürzesten Weg zwischen zwei
  Personen. Der Schieberegler lässt nur die Verbindungen eines Jahres hervortreten,
  **Abspielen** läuft durch die Jahre. Ausgabe als Bild, CSV oder GraphML für Gephi.
- **Zeit:** Lebenslinien untereinander, mit Briefen je Jahr, Stationen, Schriften
  und den Briefen, die zwei Personen gewechselt haben. Unter der Linie steht, wer
  im gewählten Jahr wie alt war.
- **Karte:** Geburts-, Wirkungs-, Schreib- und Sterbeorte. Bis zu drei Personen
  bekommen eine Farbe, der Regler zeigt den Stand bis zu einem Jahr. Die
  Grundkarte liegt bei und fragt keinen Kartendienst ab. Die Lage kommt aus der
  GND; heißen mehrere Orte gleich, wird das gemeldet, und **Lage berichtigen**
  setzt den Punkt selbst.
- **Entdeckungen:** Wer verbindet mehrere Personen, wer war im selben Jahr am
  selben Ort, wo klaffen Lücken im Briefwechsel, welche Angaben passen nicht
  zusammen? Das sind Spuren zum Nachprüfen, keine Belege.

![Lebenslinien mit Briefen](docs/screenshots/personen-zeit.jpg)
![Karte der Schreib- und Wirkungsorte](docs/screenshots/personen-karte.jpg)

- Menschen ohne Normdaten legen Sie von Hand an, Beziehungen mit eigenem Beleg
  ebenso.

Das Netz bildet ab, was die Verbünde verzeichnen. Eine fehlende Linie heißt
nicht, dass es keine Beziehung gab. Je Richtung werden höchstens 300 Kalliope-
Einträge ausgewertet; der Artikel nennt Gesamtzahl und ausgewertete Zahl.

### Statistik

Der Reiter **Statistik** zeigt, woraus die Arbeit besteht: Erscheinungsjahre von
Quellen und Literatur, Stand der Prüfung, fehlende Angaben, Herkunft, häufige
Wörter und Verfasser, Umfang und Belege je Kapitel. Ein Klick auf einen Balken
zeigt die Titel dahinter.

![Statistik eines Projekts](docs/screenshots/statistik.png)

### Schreiben und zitieren

![Schreibbereich mit Quellensuche an der Textstelle](docs/screenshots/schreiben.png)

1. Im Reiter **Schreiben** an der gewünschten Stelle `@` tippen oder
   **Strg+Umschalt+E** drücken.
2. Titel suchen. Gesucht wird im Handapparat und in der ganzen
   Zotero-Bibliothek.
3. Mit Eingabe wählen, Seitenzahl tippen, Eingabe.

Erstnennung, Kurztitel, „Ebenda“ und das Quellen- und Literaturverzeichnis
entstehen von selbst und passen sich an, wenn Sie Text umstellen. Unter **Seite
und Titelblatt** stehen Zitierweise, Ränder, Schrift und Titelblatt. Vor der
Abgabe zeigt die Gliederung offene Punkte, etwa ungeprüfte Funde.

| Ausgabe          | Fußnoten                            |
| ---------------- | ----------------------------------- |
| Word (.docx)     | echte Fußnoten unten auf der Seite  |
| LaTeX (.zip)     | echte Fußnoten unten auf der Seite  |
| PDF über Drucken | gesammelt als Anmerkungen am Ende   |

Texte aus PaperMaker und LaTeX lassen sich einlesen. Beim Schreiben wird laufend
gespeichert und höchstens alle zehn Minuten eine frühere Fassung zurückgelegt.
Ist der Text auf einem anderen Gerät neuer, fragt LiteratureVault nach, statt zu
überschreiben.

## Wo liegen meine Daten?

```text
Synchronisierter Cloud-Ordner/
  Projekte/
    Ihr Projekt/
      Literatur/
      Quellen/
    .literaturevault/      Texte, Handapparate und frühere Fassungen
```

Abgerufene Archivseiten liegen nur auf diesem Rechner in `.cache/` und dürfen
jederzeit gelöscht werden. Der Projektordner enthält Projektstatus, Aufgaben und lokale Zwischenspeicher. Ihr
Cloud-Desktop-Client übernimmt die Synchronisierung. Der mitgestartete
`auto-sync.ps1` ist nur ein Speicher-Aktivitätsmonitor und erzeugt keine
Git-Commits für Zotero-Dateien. Umbenennen oder Löschen von Projekten bzw.
Sammlungen geschieht bewusst nicht automatisch durch den Abgleich.

## Wenn etwas nicht funktioniert

| Problem                                        | Erste Lösung                                                                                                                      |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| WebDAV-Server startet nicht                    | `webdav.log` ansehen. Häufigste Ursache: Port 8080 ist noch vom alten Docker-Container belegt (`docker compose down`).           |
| Oberfläche nicht erreichbar                   | `check-status.bat` ausführen; bei Bedarf `start-ui.bat` starten.                                                              |
| Projekt erscheint nicht in Zotero              | Plugin aktivieren, Zotero neu starten, dann **Ansicht → LiteratureVault-Projekte mit Zotero synchronisieren** ausführen. |
| Treffer fehlen oder ein Provider meldet Fehler | Provider erneut versuchen oder andere Quelle aktivieren. Ergebnisse und Fehler eines Providers blockieren die übrigen nicht.      |
| „Die Bibliothek lässt gerade nur Browser zu“ | Die Bandseiten selbst im Browser öffnen, speichern und unter **Zeitschriften** einlesen. |
| Keine Anhänge in GitHub                       | Das ist korrekt: Anhänge und Forschungsdaten bleiben im externen Speicher.                                                        |

## Nützliche Befehle

```powershell
# Dienste starten und UI öffnen
.\quickstart.bat

# Laufende Dienste und Git-Status prüfen
.\check-status.bat

# Nur die lokale UI starten
.\start-ui.bat

# Zotero-Plugin neu bauen
powershell -NoProfile -ExecutionPolicy Bypass -File .\build-zotero-plugin.ps1

# Tests
powershell -NoProfile -ExecutionPolicy Bypass -File .\tests\research-classification.tests.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File .\tests\project-classification-persistence.tests.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File .\tests\vault-extensions.tests.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File .\tests\research-pica.tests.ps1
node .\tests\ui-modules.tests.mjs
node .\tests\zotero-collection-move.tests.mjs
```

## Technischer Überblick

| Bestandteil                             | Aufgabe                                                                          |
| --------------------------------------- | -------------------------------------------------------------------------------- |
| `quickstart.ps1` / `quickstart.bat` | Richtet die lokale Konfiguration ein und startet WebDAV (rclone), UI und Monitor. |
| `quickstart.sh`                       | Dasselbe für macOS und Linux.                                                    |
| `docker-compose.yml`                  | Optionaler Docker-Weg für WebDAV (`WEBDAV_BACKEND=docker`).                      |
| `vault-ui.ps1` und `ui/`            | Lokaler Server, Forschungsprojekt-UI und APIs.                                   |
| `server/`                             | Archivabruf (freigegebene Adressen in `quellen.psd1`) und Speicher für Texte und Handapparate. |
| `ui/assets/karte/`                    | Grundkarte aus Natural Earth (gemeinfrei), vereinfacht.                          |
| `search/`                             | Suchdienst mit getrennten Adaptermodulen für die Provider.                      |
| `zotero-plugin/`                      | Quellcode der Zotero-Erweiterung.                                                |
| `build-zotero-plugin.ps1`             | Erzeugt `dist/literaturevault-zotero.xpi`.                                   |

Weitere technische Details für die Erweiterung stehen in
[zotero-plugin/README.md](zotero-plugin/README.md).

## Transparenz zur Entwicklung

Bei der Konzeption und Weiterentwicklung dieses Tools wurden LLM-gestützte
Coding-Agenten als Unterstützung für Entwurf, Implementierung, Refactoring,
Tests und Dokumentation eingesetzt. Sie ersetzen weder die fachliche Prüfung
von Forschungsfragen und Metadaten noch die Verantwortung der Nutzenden für
ihre Daten, Lizenzen und wissenschaftlichen Aussagen.

## Datenschutz und Git-Grenzen

GitHub enthält nur den Quellcode dieses Repositories. `.env.example` enthält
nur leere Konfigurationsschlüssel; `.gitignore` schützt die lokale `.env`,
Laufzeitprotokolle, den lokalen Fallback `data/` und die
generierte XPI-Datei. Zotero-Anhänge, private Forschungsprojektdateien und
lokale Zugänge gehören ausschließlich in den externen, synchronisierten
Speicher.

An ein Sprachmodell gehen nur nach einem Klick: Suchwörter, Forschungsfrage,
These, Konzept, Gliederung, offene Aufgaben und Titelangaben, je nach Auftrag.
Notizen und der Text im Schreibbereich werden nicht gesendet. Schlüssel stehen
in `.env` und gehen nur an die Adresse des jeweiligen Anbieters.

## Lizenz und Zitieren

LiteratureVault steht unter der [MIT-Lizenz](LICENSE), © 2026 Felix Staacke.
Angaben zum Zitieren stehen in [CITATION.cff](CITATION.cff). rclone und SQLite
sind nicht enthalten; sie werden beim ersten Start von den offiziellen Seiten
geladen und haben eigene Lizenzen. Die
Schriften Literata und Public Sans stehen unter der SIL Open Font License; die
Lizenztexte liegen in `ui/assets/fonts/`.
