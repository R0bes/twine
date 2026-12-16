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

Beim ersten Besuch wählt man Namen und Farbe, danach legt man ein Board an. Die zweite Person (oder ein weiteres eigenes Gerät) kommt über eine **Einladung aus Icons** dazu: oben rechts einladen, auf der Startseite „Beitreten“ und die Icons antippen. Zugang hängt am Browser, die Adresse enthält kein Geheimnis. Mit `TWINE_ADMIN` schaltet das Schloss auf der Startseite dauerhafte Boards frei.

### Beispiel

[`examples/demo.json`](examples/demo.json) ist ein ausgedachtes Board („Der verpasste Filmabend“), das die meisten Funktionen zeigt. Laden: auf der Startseite über „Neues Board“ fahren → Import-Icon.

### Daten

Jedes Board ist eine Datei in `data/boards/` (beim Beenden und kurz nach jeder Änderung gespeichert). Daten aus älteren Versionen werden beim ersten Start übernommen, die alten Dateien bleiben unverändert in `data/pre-rework/`. Sicherung: `make backup`. Einzelne Boards lassen sich zusätzlich in der App als JSON exportieren und importieren.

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
