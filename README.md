# LiteratureVault

![Übersicht mit drei Beispielprojekten](docs/screenshots/uebersicht.png)

LiteratureVault verbindet Ihre Forschungsprojekte, Zotero und einen lokalen
WebDAV-Speicher. Literatur, Quellen, Aufgaben und Projektordner bleiben dabei
auf Ihrem Rechner bzw. in Ihrem bereits synchronisierten Cloud-Ordner – nicht
in GitHub und nicht in Git LFS.

> **Beta (Version 0.5.0).** Die Fassung ohne Docker wurde unter Linux
> gestartet und getestet (WebDAV, Oberfläche, Projekte), unter Windows und
> macOS steht ein vollständiger Durchlauf noch aus.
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

### Lokaler Projekt-Graph

Der Projekt-Graph auf der Startseite zeigt **nicht** die GitHub- oder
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

### Literatur und Quellen recherchieren

1. In der Übersicht oder im Projekt-Workspace einen Suchbegriff eingeben.
2. Quellen aktivieren und die Trefferzahl wählen (25, 50 oder 100 pro Abruf).
3. Die Liste bei Bedarf mit **Weitere Treffer laden** erweitern. Die Anzeige
   nennt zusätzlich die von den Datenbanken gemeldete Gesamtzahl.
4. Bereits geladene Treffer nach Titel, Autor:in, Jahr, Provider und Bereich
   (Quellen, Literatur, Unklar) filtern und nach Relevanz, Titel, Autor:in,
   Jahr oder Provider sortieren.
5. **Details** zeigt die verfügbaren bibliografischen Metadaten; **Original**
   öffnet den Nachweis beim jeweiligen Provider.

Aktiv recherchierbar sind OpenAlex, Crossref, die Deutsche Nationalbibliothek,
der öffentliche ThULB-Jena-Katalog, K10plus/GVK, die Zeitschriftendatenbank
(ZDB), die Elektronische Zeitschriftenbibliothek (EZB) und das Deutsche
Textarchiv (DTA). K10plus, ZDB und EZB liefern Katalog- bzw.
Zeitschriftennachweise; die EZB-Suche ist auf frei zugängliche Titel beschränkt.
Das DTA ergänzt historische Volltexttreffer mit Link zum Original. JSTOR wird
nicht gecrawlt: Sein XML Gateway setzt eine institutionelle
Metasearch-Vereinbarung voraus. BASE, DDB und Europeana benötigen registrierte
API-Zugänge; diese Quellen bleiben ohne lokale Konfiguration deaktiviert.

![Projektsuche mit Relevanzwert und Einordnung](docs/screenshots/recherche-projekt.png)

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

### Treffer merken und nach Zotero übernehmen

1. Auf das Lesezeichen-Symbol eines Treffers klicken. Der Treffer landet in der
   lokalen **Merkliste**.
2. In der Merkliste das Zielprojekt auswählen.
3. **Als Literatur** oder **Als Quelle** nach Zotero importieren wählen.
4. In Zotero erscheint der Eintrag in der passenden Projekt-Untersammlung.

Beim Import werden verfügbare Metadaten sowie Original- und gegebenenfalls
Volltext-URL übergeben. Bereits vorhandene DOI-Einträge werden wiederverwendet.
Geschützte PDFs werden weder heruntergeladen noch kopiert; ihre URL bleibt aber
als Nachweis verfügbar.

### Im Projekt weiterarbeiten

- Legen Sie Aufgaben und Forschungsfragen im Workspace ab.
- Fügen Sie eigene Titel direkt in Zotero unter **Literatur** oder **Quellen**
  hinzu. Die UI aktualisiert ihr Quellenregal ungefähr alle 30 Sekunden.
- Mit **Zotero-Abgleich anfordern** markieren Sie einen sofortigen Abgleich;
  das Plugin erledigt ihn beim nächsten Durchlauf.

![Aufgabenbrett eines Beispielprojekts](docs/screenshots/aufgaben.png)

## Wo liegen meine Daten?

```text
Synchronisierter Cloud-Ordner/
  Projekte/
    Ihr Projekt/
      Literatur/
      Quellen/
```

Dieser Ordner enthält Projektstatus, Aufgaben und lokale Zwischenspeicher. Ihr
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

# Klassifikations- und Zotero-Verschiebe-Tests
powershell -NoProfile -ExecutionPolicy Bypass -File .\tests\research-classification.tests.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File .\tests\project-classification-persistence.tests.ps1
node .\tests\zotero-collection-move.tests.mjs
```

## Technischer Überblick

| Bestandteil                             | Aufgabe                                                                          |
| --------------------------------------- | -------------------------------------------------------------------------------- |
| `quickstart.ps1` / `quickstart.bat` | Richtet die lokale Konfiguration ein und startet WebDAV (rclone), UI und Monitor. |
| `quickstart.sh`                       | Dasselbe für macOS und Linux.                                                    |
| `docker-compose.yml`                  | Optionaler Docker-Weg für WebDAV (`WEBDAV_BACKEND=docker`).                      |
| `vault-ui.ps1` und `ui/`            | Lokaler Server, Forschungsprojekt-UI und APIs.                                   |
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

## Lizenz und Zitieren

LiteratureVault steht unter der [MIT-Lizenz](LICENSE), © 2026 Felix Staacke.
Angaben zum Zitieren stehen in [CITATION.cff](CITATION.cff). rclone und SQLite
sind nicht enthalten; sie werden beim ersten Start von den offiziellen Seiten
geladen und haben eigene Lizenzen.
