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
| `meta-objects.js` | Modell der Metaobjekte und Analysen, Umstellung alter Kommentare, dauerhafte Nummern |
| `buddy-refs.js` | Nummern und Bereiche auflösen, Aktionen prüfen |
| `buddy-answers.js` | offene Antworten von Buddy: annehmen, entscheiden |
| `merge.js` | Karten verlustfrei zusammenführen |
| `statistics.js` | Wörter und Redezeiten zählen |
| `local-buddy.js` | Zugang für `make buddy` und den [OpenAI-Tunnel](chatgpt-tunnel.md) auf diesem Rechner (`scripts/buddy.js`, `scripts/tunnel.js`) |
| `mcp.js`, `oauth.js` | direkte Verbindung für KI-Clients, siehe [buddy-connection.md](buddy-connection.md) |
| `buddy-settings.js` | Definition der Buddy-Einstellungen für Menü und Prompt |
| `buddy.js`, `buddy-prompt.md` | Buddy-Austausch und der Initialprompt (einzige Quelle), siehe [buddy-exchange.md](buddy-exchange.md) |
| `live-recording.js` | Aufnahme und Datei-Transkription eines Boards, Abbruch ohne Rest |
| `voices.js`, `transcription-*.js`, `audio-playback.js` | Stimmen, Vorschlagskarten, Wiedergabe des Originalausschnitts |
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
| `TWINE_URL` | aus der Anfrage | öffentliche Adresse für Links und Anmeldung, z. B. `https://twine.example.org` |
| `TWINE_TRUST_PROXY` | aus | `1` hinter einem Reverse Proxy (Client-IP, `Secure`-Cookie) |
| `TWINE_TTL_DAYS`, `TWINE_MAX_MB`, `TWINE_MAX_BOARDS`, `TWINE_CREATE_PER_HOUR` | 7, 2, 200, 10 | Grenzen für kleine Boards |

### Dokumente eines Boards

| Pfad | Inhalt |
|---|---|
| `boards/<id>` | `{ title, date, ts }` |
| `items/<id>` | Karte (`card`), Referenz (`ref`), Textmarkierung (`hl`), Metaobjekt (`meta`), Analyse (`group`), Gesprächsthema (`topic`) – mit `bid` (Board) |
| `meta/people` | `{ a:{n,c,t}, b:{n,c,t} }` – Name, Farbe, Zeitpunkt der letzten Änderung |

Andere Pfade lehnt der Server ab. `update` führt verschachtelte Objekte zusammen (z. B. `acc`), alles andere wird ersetzt.

### Metaobjekte und Nummern

```
meta   { origin:'human'|'buddy', by?, kind, text, refs:[id], tags:[…], prio:''|'hoch'|'mittel'|'niedrig', group?, ts, px?, py? }
group  { origin:'buddy', title, ts, px?, py? }
topic  { title, note, refs:[id], ord, status, origin, by?, ts }
```

`px`/`py` gibt es nur, wenn jemand das Objekt von Hand platziert hat. Alle anderen Positionen berechnet der Client bei jedem Aufbau (`layoutNotes`), sie werden nie gespeichert.

Freiwillige Felder, ohne Umstellung bestehender Boards:

| Feld | an | Bedeutung |
|---|---|---|
| `status` | `meta`, `topic` | `open` (auch wenn es fehlt), `discussing`, `discussed`, `archived` |
| `hidden` | `card` | Grund der Ausblendung; fehlt es, ist die Karte sichtbar |
| `sect` | Abschnittskarte | Art des Abschnitts; fehlt sie, ist es Gespräch |
| `merged` | `card` | frühere Karten mit Nummer und Zeit |
| `source.more` | `card` | weitere Stellen der Aufnahme nach dem Zusammenführen |

Ein **Gesprächsthema** ist ein eigener Typ und kein Metaobjekt: Es sagt nichts über das Gespräch aus, sondern was noch besprochen werden soll, und hat eine Reihenfolge. Es verweist nur und kopiert keine Inhalte.

Der Server vergibt beim Schreiben jedem angenommenen Eintrag eine Nummer (`no`): K Karte, R Referenz, M Metaobjekt, A Analyse, T Gesprächsthema. Sie lässt sich von außen nicht ändern und wird nie neu vergeben; der höchste Stand liegt als `seq` in der Boarddatei. Vorschläge aus Aufnahmen bekommen sie erst mit der Annahme.

**Umstellung:** Beim ersten Öffnen werden `cmt` (`on`) und ältere Buddy-Notizen (`cardIds`) zu `meta` mit `refs`. ID, Text, Person, Zeit und eine von Hand gewählte Position bleiben. Die Datei von vorher liegt unverändert in `data/pre-meta/<id>.json.v2`. Boarddateien haben danach `version: 3`; ein älterer Twine-Server kennt sie nicht.

### Aufnahmen aus mehreren Dateien

Ein Board hat einen fortlaufenden Mitschnitt. `inputs[]` in `<id>.transcription.json` beschreibt, woraus er besteht:

```
{ id, source:'file'|'mic', fileName, recordedAt, audioStart, audioEnd, wordStart, speakers:'recognized'|'assumed' }
```

`recordedAt` ist die Uhrzeit im Gespräch, `audioStart` die Stelle im Mitschnitt. Beides ist unabhängig, deshalb spielt jede Karte ihren Originalausschnitt, auch wenn zwischen den Dateien Pausen liegen. `speakers: 'assumed'` heißt, dass die Stimmen der Datei den bekannten Personen nicht sicher zugeordnet werden konnten; der Client weist darauf hin.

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
  { t:'buddy', proposals|settings|link:true }   etwas davon neu laden
  { t:'buddy', actions, name }          etwas zeigen, wird nicht gespeichert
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
| `07-agreement` | Lesen alter Zustimmungsdaten (ohne Wirkung) |
| `08-time-resolution` | Zeitauflösung aus Angaben und Reihenfolge, Konflikte |
| `09-derived` | Abgeleitetes (Fluss, Zeiträume, Antworten) |
| `10-render-cards` | Karten, Menüs für Art, Farbe und Markierungen |
| `10-audio-import` | mehrere Audiodateien ordnen und zeitlich planen |
| `10-transcription-card`, `10-drafts`, `10-recorder`, `10-audio-playback` | Eingabe und Warteschlange, Vorschläge, Smartphone-Ansicht, Wiedergabe |
| `11-render-time-rail` | Zeitleiste |
| `12-meta-objects` | Metaobjekte: Anordnung, Darstellung, Filter, Nummern |
| `13-render-lines` | Referenzen: Routing, Pillen, Bearbeitungspunkte |
| `14-render-chrome` / `15-render-panel` | Kopfleisten, Referenzliste der Karte |
| `16-render-all` | Gesamtaufbau, Datums- und Uhrzeit-Picker |
| `17-view` | Zoom, Verschieben, Sichtbereich |
| `18-actions` | Anlegen, Live-Einträge, Antworten |
| `19-navigate` | der eine Weg zu einer Stelle (`goTo`), Zurück, Hervorheben, Mehrfachauswahl, Kontextmenü, Vergleich, Kartenzähler |
| `20…24-events-*` | Klicks, Zeichenfläche, Ziehen, Textauswahl, Eingaben |
| `25-boards-and-data` | Board laden, Start |
| `26-seats` | Einladen, Bestätigen, Platzwahl für Admins |
| `10-render-cards` (`withProposals`) | offene Vorschläge an Ort und Stelle: nur während des Zeichnens stehen sie in `items`, danach gilt wieder der echte Stand |
| `27-buddy` | Buddy-Dock, Einstellungen, Vorschläge einzeln entscheiden, Nummern finden |
| `28-buddy-space` | Buddy-Bereich: Analysen mit Rundgang, Metaobjekte, Gesprächsthemen, direkte Verbindung, Aktionen |

### Navigation

`goTo(ids)` führt zu Karten, Metaobjekten, Referenzen, Analysen, Abschnitten, Themen und mehreren zugleich. Es zeigt Ausgeblendetes und Weggefiltertes auf diesem Gerät, ohne am Board etwas zu ändern, zoomt nur so weit wie nötig, rechnet offene Bereiche heraus und merkt sich die vorige Stelle. Links haben die Form `/?b=<board>&c=K12`, auch `c=K12-K20`, `c=M7`, `c=A2`, `c=T1`. Sie enthalten weder Zugang noch Inhalte.

CSS liegt in `client/css/` in Kaskadenreihenfolge (Basis → Leisten → Karten → Zustände).

## Zugang

Jeder Browser bekommt ein langes Zufallstoken als `HttpOnly`-Cookie; der Server speichert nur Hashes. Ein Board hat zwei Plätze (`a` = hat es angelegt, `b`), ein Platz kann mehrere Browser haben. Neue Browser kommen über eine einmalige Icon-Einladung dazu: 5 Icons, je eines aus jeder Spalte eines 5×5-Rasters, 3 Minuten gültig, die einladende Person bestätigt. Das Prüfen eines Codes dauert serverseitig 2 Sekunden, Versuche laufen nacheinander. Entsperrte Admins sehen alle dauerhaften Boards und können dort einen Platz einnehmen.

## Nächste Schritte

1. Client in ES-Module mit explizitem Zustandsobjekt überführen (statt gemeinsamem Gültigkeitsbereich).
2. CSS-Schichten zusammenführen (die späteren Feinschliff-Regeln in ihre Komponenten falten, `!important` abbauen).
3. Versionierte Schreibvorgänge (optimistisches Sperren) im Protokoll.
