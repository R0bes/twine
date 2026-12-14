# Twine

Ein gemeinsames, zoombares Board, auf dem zwei Menschen eine Situation zusammen rekonstruieren oder ein Gespräch live mitschreiben – entlang einer Zeitleiste, mit Bezügen zwischen Aussagen und einer Zustimmung beider Seiten für jeden Eintrag.

> Zwei Fäden, verdreht, halten mehr als jeder allein.

## Starten

Voraussetzung: Node.js ≥ 18.

```sh
npm install
npm start
```

Der Server gibt einen **Einladungslink** aus (`http://127.0.0.1:8787/?k=…`). Diesen Link öffnen beide; beim ersten Besuch wählt jede Person Namen und Farbe.

### Von außen erreichbar machen (Cloudflare Quick Tunnel)

```sh
npm run tunnel        # = cloudflared tunnel --url http://localhost:8787
```

`cloudflared` zeigt eine Adresse wie `https://irgendwas.trycloudflare.com`. Der Einladungslink ist dann `https://irgendwas.trycloudflare.com/?k=<schlüssel>` – den Schlüssel findest du in der Server-Ausgabe oder in `data/invite-key`.

### Daten

Alles liegt in `data/twine.json` (beim Beenden und kurz nach jeder Änderung gespeichert). Sicherung = Datei kopieren. Einzelne Boards lassen sich zusätzlich in der App als JSON exportieren und importieren.

## Entwicklung

```sh
npm test              # Server-Tests
```

Ohne laufenden Server (z. B. `client/index.html` direkt geöffnet) startet die App im Vorschaumodus mit Speicher im Browser; dort kann man zum Testen zwischen beiden Personen wechseln.

## Struktur

```
client/   statische Web-App (HTML, CSS, JS) – kein Build-Schritt
server/   HTTP + WebSocket, Speicherung, Präsenz
docs/     Konzept, Architektur
test/     Server-Tests
```

Details: [`docs/konzept.md`](docs/konzept.md), [`docs/architektur.md`](docs/architektur.md).

## Lizenz

Noch offen.
