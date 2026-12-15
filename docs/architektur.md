# Architektur

```
Browser A ─┐                         ┌─ data/twine.json   (alle Dokumente)
           ├── WebSocket /ws?k=… ── server ─┤
Browser B ─┘   HTTP: client/*            └─ data/invite-key  (Zugangsschlüssel)
```

## Server (`server/`)

| Datei | Aufgabe |
|---|---|
| `index.js` | HTTP (statische Auslieferung von `client/`), WebSocket-Upgrade, Zugangsschlüssel |
| `store.js` | Dokumentspeicher: Pfad → JSON-Objekt, Abfragen, verzögertes atomares Schreiben nach `data/twine.json` |
| `hub.js` | Protokoll: Abonnements, Schreibvorgänge, Präsenz |

Einzige Abhängigkeit: `ws`. Konfiguration über Umgebungsvariablen; `make` liest sie aus einer lokalen `.env` (Vorlage `.env.example`):

| Variable | Standard | Bedeutung |
|---|---|---|
| `PORT` | `8787` | Port |
| `HOST` | `127.0.0.1` | Adresse (über den Tunnel erreichbar, nicht direkt aus dem Netz) |
| `TWINE_DATA` | `./data` | Datenverzeichnis |
| `TWINE_KEY` | zufällig, in `data/invite-key` | Zugangsschlüssel für den Einladungslink |

### Dokumente

| Pfad | Inhalt |
|---|---|
| `boards/<id>` | `{ title, date, ts }` |
| `items/<id>` | Karte, Referenz, Markierung, Kommentar – mit `bid` (Board) |
| `meta/people` | `{ a:{n,c,cl}, b:{n,c,cl} }` – Namen, Farben, vergeben ja/nein |
| `meta/theme` | `{ acc, neu }` – Akzent- und Grundton |

`update` führt verschachtelte Objekte zusammen (z. B. `acc`), alles andere wird ersetzt.

### Protokoll

```
Client → Server
  { t:'sub',   id, kind:'doc', path }
  { t:'sub',   id, kind:'query', col, where:[[feld,wert]…], order:[feld,'asc'|'desc'] }
  { t:'unsub', id }
  { t:'write', id, op:'set'|'update'|'delete', path, data }
  { t:'presence', data }
Server → Client
  { t:'hello', id }
  { t:'snap', id, path, data }          Dokument (data null = gelöscht)
  { t:'snap', id, docs:[{id,data}] }    Abfrageergebnis
  { t:'ack',  id, ok, error? }
  { t:'peers', peers:[{id,presence}] }
```

Jede Änderung schickt allen betroffenen Abonnements den neuen Stand. Bei zwei Personen und einigen hundert Einträgen ist das einfacher und robuster als Diffs.

## Client (`client/`)

Statische Dateien, kein Build-Schritt. `index.html` lädt die Stylesheets und Skripte in fester Reihenfolge; die Skripte teilen sich einen gemeinsamen Gültigkeitsbereich.

| Datei | Aufgabe |
|---|---|
| `js/net.js` | Verbindung zum Server: Dokument-API (`doc`, `collection().where().orderBy()`, `onSnapshot`, `set/update/delete`), Präsenz, Download |
| `01-icons` | Icon-Pfade |
| `02-helpers` | kleine Hilfsfunktionen, Farben, Arten (`KINDS`, `FLAGS`), Theme |
| `03-state` | gemeinsamer Zustand (Auswahl, Ansicht, Personen) und Login-Dialog |
| `04-local-fallback-store` | Speicher im Browser, wenn kein Server erreichbar ist (Vorschau) |
| `05-data-model` | Normalisierung geladener Daten |
| `06-writes-undo-redo` | Schreiben, Transaktionen, Undo/Redo, kaskadierendes Löschen |
| `07-agreement` | Zustimmung, Ablehnung, Löschanträge, Yin-Yang |
| `08-time-resolution` | Zeitauflösung aus Angaben und Reihenfolge, Konflikte |
| `09-derived` | Abgeleitetes (Fluss, Zeiträume, Antworten) |
| `10-render-cards` | Karten, Art-/Farbmenü |
| `11-render-time-rail` | Zeitleiste |
| `12-render-comments` | Kommentare neben Karten |
| `13-render-lines` | Referenzen: Routing, Pillen, Bearbeitungspunkte |
| `14-render-chrome` / `15-render-panel` | Kopfleisten, Personen, Seitenpanel |
| `16-render-all` | Gesamtaufbau, Datums- und Uhrzeit-Picker |
| `17-view` | Zoom, Verschieben, Sichtbereich |
| `18-actions` | Anlegen, Live-Einträge, Antworten |
| `19-json-export-import` | Export/Import |
| `20…24-events-*` | Klicks, Zeichenfläche, Ziehen, Textauswahl, Eingaben |
| `25-boards-and-data` | Boards laden, Start |

CSS liegt in `client/css/` in Kaskadenreihenfolge (Basis → Leisten → Karten → Zustände).

## Zugang

Wer den Einladungslink `…/?k=<schlüssel>` öffnet, bekommt Zugang; der Schlüssel wird im Browser gespeichert und aus der Adresszeile entfernt. Beim ersten Besuch wählt man Namen und eine Farbe, die die andere Person noch nicht hat. Ohne gültigen Schlüssel wird die Verbindung abgelehnt.

## Nächste Schritte

1. Client in ES-Module mit explizitem Zustandsobjekt überführen (statt gemeinsamem Gültigkeitsbereich).
2. CSS-Schichten zusammenführen (die späteren Feinschliff-Regeln in ihre Komponenten falten, `!important` abbauen).
3. Versionierte Schreibvorgänge (optimistisches Sperren) im Protokoll.
4. Spracheingabe an den lokalen STT-Dienst anbinden.
