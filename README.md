# Twine

Ein gemeinsames, zoombares Board, auf dem zwei Menschen eine Situation zusammen rekonstruieren oder ein Gespräch live mitschreiben – entlang einer Zeitleiste, mit Bezügen zwischen Aussagen und mit Kommentaren und Analysen neben dem Gespräch.

> Zwirn ist stärker als ein Faden

## Starten

Voraussetzung: Node.js ≥ 18.

```sh
make start      # http://127.0.0.1:8787/, beenden mit Strg+C
make buddy      # Chat mit Claude oder Codex in der Konsole, verbunden mit dem offenen Board
make tunnel-start  # Twine und der OpenAI-Tunnel, damit ChatGPT das offene Board erreicht
make start WEB=1        # Twine mit öffentlicher Adresse über Cloudflare (braucht cloudflared), auch: make share
make start MCP=1 WEB=1  # Twine mit beiden Tunneln in einer Konsole, Strg+C beendet alles
```

Port und andere Einstellungen kommen aus einer lokalen `.env` (Vorlage: [`.env.example`](.env.example)), z. B. `PORT=8790`, falls 8787 belegt ist. Einmalig geht auch `make start PORT=8790`.

Für die Transcription Card braucht der Twine-Server `AUDIOPSY_API_TOKEN`. Setze es in der lokalen `.env` im selben Checkout und starte Twine neu. Der Server liest die Datei bei `make start`, `npm start` und direktem Node-Start. Gesetzte Prozessvariablen haben Vorrang. `AUDIOPSY_URL` verwendet standardmäßig `http://127.0.0.1:9500`.

Der Input-Bereich steht auf jedem Board. In der untersten Karte kannst du auch während der Transkription Text eingeben. Enter legt eine Gesprächskarte an. Mehrere Audiodateien lassen sich zusammen auswählen oder auf die Eingabe ziehen: Vor dem Import ordnest du sie und setzt den Beginn der ersten. Die folgenden schließen direkt an, solange du ihnen keinen eigenen Beginn gibst; Pausen und Überschneidungen werden angezeigt. Die Dateien werden nacheinander transkribiert; die Eingabekarte zeigt bis zum Ende alle Dateien, fertige mit Häkchen. Schlägt eine fehl oder brichst du sie ab, wartet die Reihe, bis du sie wiederholst oder überspringst. Eine vorgemerkte Mikrofonaufnahme fragt beim Start nach Zustimmung.

Das Mikrofon transkribiert live. Audiodateien gehen als Ganzes an Audiopsys Datei-Endpunkt. Audiopsy erkennt die beiden Stimmen, bei Live-Aufnahmen schon während des Gesprächs: Sobald die andere Person übernimmt, wird der vorige Beitrag eine Vorschlagskarte im Gesprächsverlauf, und der laufende Beitrag bleibt als Text in der Eingabe. Vor der ersten Live-Aufnahme fragt Twine unter **Wer ist wer?** nach einer kurzen Stimmprobe je Person, damit Namen und Farben von Anfang an stimmen. Wer das überspringt, bekommt die zuerst sprechende Person als Person A. Die Stimmprofile liegen nur beim Board (`<id>.voices.json`), stehen in keinem Export und werden mit dem Board endgültig gelöscht. Längere Beiträge werden zusätzlich an klaren Pausen geteilt (ab 2 Sekunden nach einem Satzende, ab 10 Sekunden auch mitten im Satz, spätestens nach 120 Wörtern), kürzere Pausen ergeben Absätze. Endet ein Vorschlag mit einer Frage, wird er als **Frage** vorgeschlagen. Vorschläge sind normale Gesprächskarten mit orange gestricheltem Rand; Orange zeigt, dass sie von Twine stammen und nicht von euch. Neben dem Abspielknopf steht die Dauer, beim Abspielen die vergangene Zeit mit einer Verlaufslinie. Sonst gilt: Art, Person, Text, Titel und Markierungen änderst du wie bei jeder anderen Karte. Zusätzlich lassen sie sich an einer Wortgrenze teilen und mit dem Nachbarn zusammenführen. **Sprecher tauschen** vertauscht beide Personen in allen offenen Vorschlägen. Auf einem Smartphone zeigt die laufende Aufnahme eine reduzierte Ansicht: den aktuellen Text, große Marker für **Wichtig** und **Frage**, die am gerade Gesagten landen, und einen Knopf, der nur durch langes Drücken beendet. Das Display bleibt an, solange die Seite sichtbar ist. Ohne Sprechererkennung (`AUDIOPSY_DIARIZATION=0` oder ein älteres Audiopsy) entstehen die Vorschläge aus Satzenden und Sprechpausen. Mit dem Haken an der Karte oder **Alle annehmen** gelten sie als Teil des Gesprächs und können weiter von allen bearbeitet werden. Mit `AUDIOPSY_MODEL` kann Twine ein bestimmtes Modell anfragen. Ohne diese Einstellung verwendet Audiopsy sein aktives Modell.

Beim ersten Besuch wählt man Namen und Farbe, danach legt man ein Board an. Die zweite Person (oder ein weiteres eigenes Gerät) kommt über eine **Einladung aus Icons** dazu: oben rechts einladen, auf der Startseite „Beitreten“ und die Icons antippen. Wer Zugang zum Board hat, darf alles bearbeiten. Die Gesprächsteilnehmenden (Name, Farbe, Stimme) sind unabhängig davon, wer am Gerät sitzt. Zugang hängt am Browser, die Adresse enthält kein Geheimnis. Mit `TWINE_ADMIN` schaltet das Schloss auf der Startseite dauerhafte Boards frei.

### Beispiel

[`examples/demo.json`](examples/demo.json) ist ein ausgedachtes Board („Der verpasste Filmabend“), das die meisten Funktionen zeigt. Laden: auf der Startseite über „Neues Board“ fahren → Import-Icon.

### Daten

Jedes Board ist eine Datei in `data/boards/` (beim Beenden und kurz nach jeder Änderung gespeichert). Daten aus älteren Versionen werden beim ersten Start übernommen, die alten Dateien bleiben unverändert in `data/pre-rework/` und, für die Umstellung auf Metaobjekte, in `data/pre-meta/`. Sicherung: `make backup`. Einzelne Boards lassen sich zusätzlich in der App als JSON exportieren und importieren.

### Kommentare und Analysen

Kommentare und Buddys Beobachtungen sind **Metaobjekte**: Sie stehen neben den Karten, auf die sie sich beziehen, und sind nie Teil des Gesprächs. Jedes hat eine Art (Kommentar, Beobachtung, Hypothese, Klärungsfrage, Erkenntnis, Handlungsvorschlag), auf Wunsch Tags und eine Priorität. Sie ordnen sich selbst an; was du verschiebst, bleibt liegen. Der **Buddy-Bereich** im grünen Dock listet sie, filtert nach Art, Tag, Priorität, Herkunft, Analyse, Abschnitt oder Stand und führt Schritt für Schritt durch eine Analyse.

Karten, Referenzen, Metaobjekte, Analysen und Gesprächsthemen tragen dauerhafte Nummern: K12, R3, M7, A2, T1. Jede lässt sich als Link kopieren, der genau dorthin führt.

### Ordnung in langen Gesprächen

- **Ausblenden:** Rechtsklick, langes Drücken oder **⋯** an einer Karte. Mit Umschalt+Klick wählst du mehrere. Ausgeblendetes bleibt als schmale Zeile an seinem Platz und lässt sich jederzeit ansehen oder wieder einblenden. Gelöscht wird nichts.
- **Abschnittsarten** wie Metagespräch, Transkriptionsreview oder Pause kommen nicht in Analysen, solange du es nicht anders einstellst.
- **Zusammenführen** verbindet aufeinanderfolgende Beiträge derselben Person ohne Verlust.
- **Kartenzähler:** Oben steht, wie viele Karten es gibt und wie viele davon zu sehen sind. Ein Klick zeigt, warum.
- **Gesprächsthemen:** Karten, Abschnitte und Metaobjekte lassen sich vormerken, ordnen und gemeinsam in sieben kurzen Schritten durchgehen.

### Twine Buddy

Buddy ist eine externe KI-Konversation; Twine sendet nichts von selbst. Wer das Kopieren sparen will, verbindet einen KI-Client wie Claude oder Codex [direkt](docs/buddy-connection.md), auf dem eigenen Rechner mit `make buddy`, ChatGPT über den [OpenAI-Tunnel](docs/chatgpt-tunnel.md); das ist ab Werk aus. Offene Vorschläge stehen grün umrandet schon so auf dem Board, wie sie wären, mit Haken und Kreuz direkt daran. Das grüne Dock im Board hilft beim Austausch über die Zwischenablage:

1. **Initialprompt kopieren** und einmal in den Chat einfügen. Buddy zeigt dort eine Oberfläche für Level, Funktionen, Umfang und Ausgabe.
2. **Board kopieren** und in das Feld dieser Oberfläche einfügen. Die **Buddy-Einstellungen** sind in Twine und im Chat dieselben: Sie reisen mit jedem Export mit und kommen mit Buddys Antwort zurück.
3. Buddys Antwort kopieren und in Twine auf **Einfügen** klicken; sie wird direkt aus der Zwischenablage gelesen. Jeder Vorschlag lässt sich einzeln übernehmen oder ablehnen, Änderungen werden im Text gezeigt, jeder Schritt lässt sich zurücknehmen.

Für jeden weiteren Durchgang braucht Buddy einen frischen Export. Seit dem Export bearbeitete Einträge und Kommentare von Menschen werden nie überschrieben. Nummern aus dem Chat findet die Lupe im Dock. Zu einer einzelnen Stelle fragst du über ihr Menü unter **Buddy fragen**; dann geht nur diese Stelle mit wenigen Nachbarkarten mit. Mit Level 5 zählt die optionale **Gesprächsstatistik** Wörter und Redezeiten; sie erscheint im Chat, nicht auf dem Board. Der Initialprompt steht in [`server/buddy-prompt.md`](server/buddy-prompt.md), das Format beschreibt [`docs/buddy-exchange.md`](docs/buddy-exchange.md).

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
