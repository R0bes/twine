# Twine

Ein gemeinsames, zoombares Board, auf dem zwei Menschen eine Situation zusammen rekonstruieren oder ein Gespräch live mitschreiben – entlang einer Zeitleiste, mit Bezügen zwischen Aussagen und einer Zustimmung beider Seiten für jeden Eintrag.

> Zwei Fäden, verdreht, halten mehr als jeder allein.

## Status

Frühe Phase. Das UX-Konzept steht (siehe [`docs/konzept.md`](docs/konzept.md)); als Nächstes folgt das Refactoring in eine saubere Code-Struktur mit eigenem, schlankem Backend (siehe [`docs/architektur.md`](docs/architektur.md)).

## Ziele

- **Selbst gehostet:** ein kleiner HTTP-/WebSocket-Server, erreichbar z. B. über einen Cloudflare Quick Tunnel.
- **Ohne Build-Kette im Client:** schlankes HTML/CSS/JS, keine Framework-Abhängigkeit.
- **Echtzeit für zwei:** Änderungen, Präsenz und Bearbeitungssperren live bei beiden.
- **Daten gehören euch:** Speicherung als einfache Dateien, Export/Import als JSON.

## Struktur (geplant)

```
client/   statische Web-App (HTML, CSS, JS-Module)
server/   HTTP + WebSocket, Speicherung, Präsenz
docs/     Konzept, Architektur, Datenformat
```

## Lizenz

Noch offen.
