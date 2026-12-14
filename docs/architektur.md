# Architektur (Plan)

## Überblick

```
Browser A ─┐                 ┌─ data/<board>.json
           ├─ WebSocket ─ server ─┤
Browser B ─┘   (HTTP für Client)  └─ data/meta.json
```

- **Server:** Node.js, möglichst ohne Abhängigkeiten außer einer WebSocket-Bibliothek. Liefert den Client statisch aus, hält Boards im Speicher und schreibt sie verzögert als JSON-Dateien.
- **Client:** statische Dateien, ES-Module, kein Build-Schritt.
- **Erreichbarkeit:** lokal starten, per `cloudflared tunnel --url http://localhost:<port>` freigeben.

## Datenmodell

Ein Board besteht aus Kopfdaten und einer flachen Menge von Elementen:

```json
{
  "board": { "id": "…", "title": "…", "date": "YYYY-MM-DD" },
  "people": { "a": { "n": "…", "c": "#rrggbb" }, "b": { "n": "…", "c": "#rrggbb" } },
  "items": [ { "id": "…", "type": "card | ref | hl", "...": "…" } ]
}
```

- `card`: `role` (''|frage|regel|merken|zeitpunkt|abschnitt), `title`, `text`, `when {d, tm, ca, cad}`, `ord`, `live`, `endOrd` (Zeitraum), `session`, `icon`, `color`, `done`.
- `ref`: `src {id}`, `dst {id}`, `kind` (''|ans), `label`, `c`.
- `hl`: `on` (Karte), `s`, `e`, `quote`, `c`.
- Gemeinsam: `by`, `ts`, `v` (Version), `acc {a, b}` (zugestimmte Version), `del {by, ts}` (Löschantrag), `hist []`, `eb` (zuletzt geändert von).

## Synchronisation

- Nachrichten: `hello`, `snapshot`, `put`, `patch`, `delete`, `presence`.
- Jede Änderung trägt die Dokumentversion; der Server lehnt veraltete Schreibvorgänge ab (optimistisches Sperren), der Client spielt dann neu ein.
- Präsenz: Cursor, Auswahl (= Bearbeitungssperre), wer gerade online ist.

## Client-Module (Zielbild)

| Modul | Aufgabe |
|---|---|
| `store` | Elemente, Undo/Redo, Transaktionen, Sync-Anbindung |
| `time` | Zeitauflösung, Konflikte, Tageswechsel |
| `flow` | Karten, Zeiträume, Einfügen, Verschieben |
| `rail` | Zeitleiste, Beschriftungsdichte |
| `refs` | Geometrie, Routing, Masken |
| `agree` | Zustimmung, Löschanträge, Panels |
| `ui` | Kopfleisten, Menüs, Tooltips, Minimap |

## Nächste Schritte

1. Server-Grundgerüst mit statischer Auslieferung und WebSocket-Echo.
2. Store + Sync-Protokoll, Speicherung als JSON.
3. Client schrittweise aus dem Prototyp in Module überführen.
4. Import/Export im Format oben.
