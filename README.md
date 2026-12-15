# Twine

Ein gemeinsames, zoombares Board, auf dem zwei Menschen eine Situation zusammen rekonstruieren oder ein Gespräch live mitschreiben – entlang einer Zeitleiste, mit Bezügen zwischen Aussagen und einer Zustimmung beider Seiten für jeden Eintrag.

> Zwei Fäden, verdreht, halten mehr als jeder allein.

## Starten

Voraussetzung: Node.js ≥ 18, für den Zugang von außen zusätzlich [`cloudflared`](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/).

```sh
make share      # Server + Tunnel, gibt den Einladungslink aus
make start      # nur lokal: http://127.0.0.1:8787/?k=…
make stop       # beendet Server (und Tunnel), egal aus welchem Terminal
```

Port und andere Einstellungen kommen aus einer lokalen `.env` (Vorlage: [`.env.example`](.env.example)), z. B. `PORT=8790`, falls 8787 belegt ist. Einmalig geht auch `make share PORT=8790`.

Den **Einladungslink** (`https://irgendwas.trycloudflare.com/?k=…`) öffnen beide; beim ersten Besuch wählt jede Person Namen und Farbe. Die Tunnel-Adresse ist bei jedem Start neu, der Schlüssel bleibt gleich (`data/invite-key`). Mit einer neuen Adresse fragt die App einmal „Wer bist du?“ – jede Person wählt ihren Namen.

### Beispiel

[`examples/demo.json`](examples/demo.json) ist ein ausgedachtes Board („Der verpasste Filmabend“), das die meisten Funktionen zeigt. Laden: Board-Menü (▾ neben dem Titel) → „JSON laden“.

### Daten

Alles liegt in `data/twine.json` (beim Beenden und kurz nach jeder Änderung gespeichert). Sicherung: `make backup`. Einzelne Boards lassen sich zusätzlich in der App als JSON exportieren und importieren.

## Entwicklung

```sh
make test       # Syntax-Check, Server-Tests, Browser-Tests
make format     # JS und CSS mit Prettier formatieren
```

Die Browser-Tests laufen in einem headless Chrome/Chromium (`CHROME_PATH`, falls nicht automatisch gefunden) und werden ohne Browser übersprungen.

Ohne laufenden Server (z. B. `client/index.html` direkt geöffnet) startet die App im Vorschaumodus mit Speicher im Browser; dort kann man zum Testen zwischen beiden Personen wechseln.

## Struktur

```
client/   statische Web-App (HTML, CSS, JS) – kein Build-Schritt
server/   HTTP + WebSocket, Speicherung, Präsenz
docs/     Konzept, Architektur
examples/ Beispiel-Board zum Importieren
scripts/  share.sh (Server + Tunnel), stop.sh
test/     Server-, HTTP- und Browser-Tests
```

Details: [`docs/konzept.md`](docs/konzept.md), [`docs/architektur.md`](docs/architektur.md).

## Lizenz

Noch offen.
