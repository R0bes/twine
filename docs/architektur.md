# Architektur

```
Browser A ─┐                              ┌─ data/boards/<kind>/<id>.json         (Inhalt)
           ├── WebSocket /ws?b=<id> ── server ─┤
Browser B ─┘   HTTP: client/*, /api/*         └─ data/boards/<kind>/<id>.access.json  (Plätze, Einladungen)
```

## Server (`server/`)

| Datei | Aufgabe |
|---|---|
| `index.js` | HTTP (`client/` und JSON-API), Browser-Cookie, WebSocket-Upgrade |
| `boards.js` | Boards, Plätze, Einladungen, Admin, Kontingente, Ablauf |
| `store.js` | Dokumentspeicher eines Boards: Pfad → JSON-Objekt, verzögertes atomares Schreiben |
| `hub.js` | Protokoll eines Boards: Abonnements, Schreibvorgänge, Präsenz |
| `migrate.js` | einmalige Übernahme von `twine.json` und `sessions/` aus der Zeit vor dem Umbau |

Einzige Abhängigkeit: `ws`. Konfiguration über Umgebungsvariablen; `make` liest sie aus einer lokalen `.env` (Vorlage `.env.example`):

| Variable | Standard | Bedeutung |
|---|---|---|
| `PORT` | `8787` | Port |
| `HOST` | `127.0.0.1` | Adresse |
| `TWINE_DATA` | `./data` | Datenverzeichnis |
| `TWINE_ADMIN` | leer | Admin-Passwort für dauerhafte Boards |
| `TWINE_TITLE_MODEL` | leer | Ollama-Modell, das nach der Aufnahme Titel für längere Kartenvorschläge vorschlägt, z. B. `qwen3.5:9b` |
| `TWINE_BOUNDARY_MODEL` | leer | Ollama-Modell, das nach der Aufnahme zu Unrecht getrennte Kartenvorschläge zusammenführt (`OLLAMA_URL` für eine andere Adresse) |
| `TWINE_TRUST_PROXY` | aus | `1` hinter einem Reverse Proxy (Client-IP, `Secure`-Cookie) |
| `TWINE_TTL_DAYS`, `TWINE_MAX_MB`, `TWINE_MAX_BOARDS`, `TWINE_CREATE_PER_HOUR` | 7, 2, 200, 10 | Grenzen für kleine Boards |

### Dokumente eines Boards

| Pfad | Inhalt |
|---|---|
| `boards/<id>` | `{ title, date, ts, prop? }` – `prop:{title,by}` ist ein Titelvorschlag, den die andere Person noch bestätigen muss |
| `items/<id>` | Karte, Referenz, Markierung, Kommentar – mit `bid` (Board) |
| `meta/people` | `{ a:{n,c,t}, b:{n,c,t} }` – Name, Farbe, Zeitpunkt der letzten Änderung |

Andere Pfade lehnt der Server ab. `update` führt verschachtelte Objekte zusammen (z. B. `acc`), alles andere wird ersetzt.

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
  { t:'seat', seat, kind, seats, invites, joined }   eigener Platz und eigene Einladungen
  { t:'peers', peers:[{id,presence}] }
```

Jede Änderung schickt allen betroffenen Abonnements den neuen Stand. Bei zwei Personen und einigen hundert Einträgen ist das einfacher und robuster als Diffs.

## Client (`client/`)

Statische Dateien, kein Build-Schritt. Unter `/` liegt immer `start.html`: die Startseite und zugleich die Hülle um das Board. Ein Board (`/?b=<id>`) lädt als `index.html` in einem same-origin Frame (`/?frame&b=<id>`) darin und wird erst gezeigt, wenn es fertig ist. Logo-Kopf und Visitenkarte (`js/00-card.js`) gehören der Hülle und überleben so den Wechsel; das Board spricht sie über `parent.TwineShell` an.

`index.html` lädt die Stylesheets und Skripte in fester Reihenfolge; die Skripte teilen sich einen gemeinsamen Gültigkeitsbereich.

| Datei | Aufgabe |
|---|---|
| `js/00-card` | Visitenkarte, ein Element mit vier Formen (nur in der Hülle geladen) |
| `js/00-colors` | alle Farbwerte, Profil des Browsers, Einladungs-Icons |
| `js/net.js` | Verbindung zum Server: Dokument-API (`doc`, `collection().where().orderBy()`, `onSnapshot`, `set/update/delete`), Präsenz, Download |
| `01-icons` | Icon-Pfade |
| `02-helpers` | kleine Hilfsfunktionen, Farben, Arten (`KINDS`, `FLAGS`) |
| `03-state` | gemeinsamer Zustand (Auswahl, Ansicht, Personen) |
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
| `20…24-events-*` | Klicks, Zeichenfläche, Ziehen, Textauswahl, Eingaben |
| `25-boards-and-data` | Board laden, Start |
| `26-seats` | Einladen, Bestätigen, Platzwahl für Admins |
| `28-shared` | gemeinsamer Modus: Freigabe durch beide, Umschalten des Geräts |

CSS liegt in `client/css/` in Kaskadenreihenfolge (Basis → Leisten → Karten → Zustände).

## Zugang

Jeder Browser bekommt ein langes Zufallstoken als `HttpOnly`-Cookie; der Server speichert nur Hashes. Ein Board hat zwei Plätze (`a` = hat es angelegt, `b`), ein Platz kann mehrere Browser haben. Neue Browser kommen über eine einmalige Icon-Einladung dazu: 5 Icons, je eines aus jeder Spalte eines 5×5-Rasters, 3 Minuten gültig, die einladende Person bestätigt. Das Prüfen eines Codes dauert serverseitig 2 Sekunden, Versuche laufen nacheinander. Die Freigabe für den gemeinsamen Modus und die Geräte, die gerade darauf stehen, liegen ebenfalls in der Zugangsdatei des Boards (`shared`). Entsperrte Admins sehen alle dauerhaften Boards und können dort einen Platz einnehmen.

## Nächste Schritte

1. Client in ES-Module mit explizitem Zustandsobjekt überführen (statt gemeinsamem Gültigkeitsbereich).
2. CSS-Schichten zusammenführen (die späteren Feinschliff-Regeln in ihre Komponenten falten, `!important` abbauen).
3. Versionierte Schreibvorgänge (optimistisches Sperren) im Protokoll.
4. Spracheingabe an den lokalen STT-Dienst anbinden.
