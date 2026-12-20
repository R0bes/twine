# Twine

Ein gemeinsames, zoombares Board, auf dem zwei Menschen eine Situation zusammen rekonstruieren oder ein Gespräch live mitschreiben – entlang einer Zeitleiste, mit Bezügen zwischen Aussagen und einer Zustimmung beider Seiten für jeden Eintrag.

> Zwirn ist stärker als ein Faden

## Starten

Voraussetzung: Node.js ≥ 18.

```sh
make start      # http://127.0.0.1:8787/, beenden mit Strg+C
make share      # dasselbe, öffentlich über einen Cloudflare-Tunnel (braucht cloudflared)
```

Port und andere Einstellungen kommen aus einer lokalen `.env` (Vorlage: [`.env.example`](.env.example)), z. B. `PORT=8790`, falls 8787 belegt ist. Einmalig geht auch `make start PORT=8790`.

Für die Transcription Card braucht der Twine-Server `AUDIOPSY_API_TOKEN`. Setze es in der lokalen `.env` im selben Checkout und starte Twine neu. Der Server liest die Datei bei `make start`, `npm start` und direktem Node-Start. Gesetzte Prozessvariablen haben Vorrang. `AUDIOPSY_URL` verwendet standardmäßig `http://127.0.0.1:9500`.

Der Input-Bereich steht auf jedem Board. In der untersten Karte kannst du auch während der Transkription Text eingeben. Enter legt eine Gesprächskarte an. Weitere Audiodateien können warten, bis Audiopsy die aktuelle Eingabe abgeschlossen hat. Eine vorgemerkte Mikrofonaufnahme fragt beim Start nach Zustimmung.

Das Mikrofon transkribiert live. Audiodateien gehen als Ganzes an Audiopsys Datei-Endpunkt. Audiopsy erkennt die beiden Stimmen, bei Live-Aufnahmen schon während des Gesprächs: Sobald die andere Person übernimmt, wird der vorige Beitrag eine Vorschlagskarte im Gesprächsverlauf, und der laufende Beitrag bleibt als Text in der Eingabe. Vor der ersten Live-Aufnahme fragt Twine unter **Wer ist wer?** nach einer kurzen Stimmprobe je Person, damit Namen und Farben von Anfang an stimmen. Wer das überspringt, bekommt die zuerst sprechende Person als Person A. Die Stimmprofile liegen nur beim Board (`<id>.voices.json`), stehen in keinem Export und werden mit dem Board endgültig gelöscht. Längere Beiträge werden zusätzlich an klaren Pausen geteilt (ab 2 Sekunden nach einem Satzende, ab 10 Sekunden auch mitten im Satz, spätestens nach 120 Wörtern), kürzere Pausen ergeben Absätze. Endet ein Vorschlag mit einer Frage, wird er als **Frage** vorgeschlagen. Vorschläge sind normale Gesprächskarten mit orange gestricheltem Rand; Orange zeigt, dass sie von Twine stammen und nicht von euch. Neben dem Abspielknopf steht die Dauer, beim Abspielen die vergangene Zeit mit einer Verlaufslinie. Sonst gilt: Art, Person, Text, Titel und Markierungen änderst du wie bei jeder anderen Karte. Zusätzlich lassen sie sich an einer Wortgrenze teilen und mit dem Nachbarn zusammenführen. **Sprecher tauschen** vertauscht beide Personen in allen offenen Vorschlägen. Auf einem Smartphone zeigt die laufende Aufnahme eine reduzierte Ansicht: den aktuellen Text, große Marker für **Wichtig** und **Frage**, die am gerade Gesagten landen, und einen Knopf, der nur durch langes Drücken beendet. Das Display bleibt an, solange die Seite sichtbar ist. Ohne Sprechererkennung (`AUDIOPSY_DIARIZATION=0` oder ein älteres Audiopsy) entstehen die Vorschläge aus Satzenden und Sprechpausen. Mit dem Haken an der Karte oder **Alle annehmen** gelten sie als Teil des Gesprächs; erst danach beginnt die Zustimmung über das Yin-Yang. Mit `AUDIOPSY_MODEL` kann Twine ein bestimmtes Modell anfragen. Ohne diese Einstellung verwendet Audiopsy sein aktives Modell.

Beim ersten Besuch wählt man Namen und Farbe, danach legt man ein Board an. Die zweite Person (oder ein weiteres eigenes Gerät) kommt über eine **Einladung aus Icons** dazu: oben rechts einladen, auf der Startseite „Beitreten“ und die Icons antippen. Schaut ihr zusammen auf einen Bildschirm, stellt das Gerät über das Bildschirm-Icon auf **Gemeinsam**: Beide geben das einmal frei, danach genügt dort ein Klick, um Karten anzunehmen und zu bearbeiten. Zustimmen kann jede Person weiterhin nur selbst. Zugang hängt am Browser, die Adresse enthält kein Geheimnis. Mit `TWINE_ADMIN` schaltet das Schloss auf der Startseite dauerhafte Boards frei.

### Beispiel

[`examples/demo.json`](examples/demo.json) ist ein ausgedachtes Board („Der verpasste Filmabend“), das die meisten Funktionen zeigt. Laden: auf der Startseite über „Neues Board“ fahren → Import-Icon.

### Daten

Jedes Board ist eine Datei in `data/boards/` (beim Beenden und kurz nach jeder Änderung gespeichert). Daten aus älteren Versionen werden beim ersten Start übernommen, die alten Dateien bleiben unverändert in `data/pre-rework/`. Sicherung: `make backup`. Einzelne Boards lassen sich zusätzlich in der App als JSON exportieren und importieren.

### Twine Buddy

Das Roboter-Icon im Board nimmt Audiopsy-JSON-Dateien als Gesprächsrunden auf, exportiert Board und neue Transkripte für Buddy (eine externe KI-Konversation) und liest dessen Antwort in dasselbe Board ein. Das Austauschformat ist knapper als der Speicher (kurze IDs, Markierungen als `⟨Wort⟩` im Text), Wortdaten gehen nur für neue Runden mit. Buddy liefert nur Änderungen; vor dem Übernehmen gibt es eine Vorschau, seit dem Export bearbeitete Einträge werden ausgelassen, der letzte Import lässt sich zurücknehmen. Das Format beschreibt sich im Export selbst (`instructions`, siehe [`server/buddy.js`](server/buddy.js)). Trägt man bei einer Runde ihren Beginn ein, bekommen die Karten die Uhrzeit, zu der sie gesagt wurden (Textabgleich mit dem Transkript, siehe [`server/times.js`](server/times.js)). Transkripte liegen neben dem Board in `<board>.buddy.json`.

## Entwicklung

```sh
make test       # Syntax-Check, Server-Tests, Browser-Tests
make format     # JS und CSS mit Prettier formatieren
```

Die Browser-Tests laufen in einem headless Chrome/Chromium (`CHROME_PATH`, falls nicht automatisch gefunden) und werden ohne Browser übersprungen.

## Struktur

```
client/   statische Web-App (HTML, CSS, JS) – kein Build-Schritt
server/   HTTP + WebSocket, Speicherung, Präsenz
docs/     Konzept, Architektur
examples/ Beispiel-Board zum Importieren
test/     Server-, HTTP- und Browser-Tests
```

Details: [`docs/konzept.md`](docs/konzept.md), [`docs/architektur.md`](docs/architektur.md).

## Lizenz

Noch offen.
