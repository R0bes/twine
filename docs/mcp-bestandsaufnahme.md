# MCP-Schnittstelle: Bestandsaufnahme für die nächste Buddy-Iteration

Stand Dezember 2026. Aufgenommen vor den ersten Versuchen mit ChatGPT. Inzwischen umgesetzt sind der kurze Leitfaden, Suche, Übersicht, Auswahl der Menschen, „neu seit Karte …“ und der Vergleich nummerierter Einträge mit einem Exchange; der aktuelle Stand der Tools steht in [buddy-connection.md](buddy-connection.md#werkzeuge). Offen sind kleine Schreib-Tools und automatische Meldungen über entschiedene Vorschläge.

## Tools

| Tool | ab Modus | Zweck |
|---|---|---|
| `get_board_info` | lesen | freigegebene Boards, Rechte, Anzahlen |
| `get_buddy_settings` | lesen | Einstellungen, mit `guide` der ganze Leitfaden |
| `get_board_exchange` | lesen | Board oder Ausschnitt mit Umgebung, 120 Karten je Teil, vergibt eine `exchangeId` |
| `get_objects` | lesen | einzelne Einträge, auf Wunsch zu einem Exchange dazu |
| `get_board_statistics` | lesen | Wörter, Beiträge, Redezeit, vom Server gezählt |
| `preview_changes` | lesen | Änderungen prüfen, ohne zu schreiben |
| `get_pending_changes` | lesen | offene und entschiedene Vorschläge |
| `execute_actions` | lesen | etwas auf dem Board zeigen, flüchtig |
| `submit_changes` | vorschlagen | Karten, Verknüpfungen, Notizen, Themen anlegen, ändern, löschen, ausblenden, zusammenführen |
| `apply_changes` | direkt | dasselbe sofort |
| `undo_changes` | direkt | eigene Übernahme zurücknehmen |
| `update_buddy_settings` | direkt | Einstellungen ändern |

## Eignung für den gewünschten Ablauf

| Wunsch | heute |
|---|---|
| Boards abrufen und verstehen | ja, für freigegebene Boards |
| Beiträge gezielt lesen | über Nummern ja, über Suche oder Filter nein |
| Statistiken | ja |
| Annotationen anlegen | ja, im großen Änderungsformat |
| Eigene Annotationen ändern | ja. An Kommentaren von Menschen nur den Status |
| Beiträge korrigieren | ja, nur mit vollständigem neuem Text |
| Nach Änderungen neu lesen | ja, aber nur ganz oder nach Nummern, nicht „was ist neu“ |
| Ohne Import und Export arbeiten | ja |

## Größen

Gemessen an einem erfundenen Board mit 120 Karten und 20 KB Text, ganze Antwort in KB:

| Aufruf | KB |
|---|---|
| `tools/list` | 6 |
| `get_buddy_settings` mit `guide` | 56 |
| `get_board_exchange`, ganzes Board | 54 |
| `get_board_exchange`, eine Karte mit Umgebung 3 | 5 |
| `get_objects`, eine Karte | 0,6 |

## Was auffällt

1. **Alles kommt doppelt.** Jede Antwort steht als Text und als `structuredContent` darin. Das Protokoll empfiehlt das für ältere Clients. Ob ChatGPT beides ins Gespräch legt, ist zu beobachten.
2. **Der Leitfaden ist für den Chat mit Zwischenablage geschrieben.** Er enthält Oberfläche und Kopierregeln, die über MCP niemand braucht.
3. **Schreiben ist schwer zu lernen.** `changes` ist im Schema ein freies Objekt; der Aufbau steht nur im Leitfaden. Eine einfache Notiz braucht Format, Version, `exchangeId`, `boardId` und die richtige Verschachtelung.
4. **`preview_changes` und `submit_changes` überschneiden sich.** Auch `submit_changes` prüft und meldet Abgelehntes; im Modus „Vorschlagen“ ist der erste Aufruf meist überflüssig, die Serveranleitung empfiehlt ihn aber.
5. **Tools wechseln mit dem Modus.** ChatGPT sieht das erst nach einem Refresh.

## Was einem externen Buddy fehlt

- Was die Menschen gerade ausgewählt haben oder ansehen („diese Karte hier“).
- Was sich seit dem letzten Lesen geändert hat und von wem.
- Suche und Filter nach Text, Person, Art, Abschnitt oder Zeit.
- Eine Übersicht langer Boards (Abschnitte, Themen, Anzahlen) vor dem Volltext.
- Nachricht, wenn ein Vorschlag entschieden wurde; heute muss er nachfragen.

## Gezielt, konfliktarm, nachvollziehbar

Das Fundament trägt bereits: Jede Änderung bezieht sich auf einen Exchange. Was sich seitdem auf dem Board geändert hat, wird nicht überschrieben, sondern als Konflikt gemeldet. Kommentare von Menschen bleiben unberührt, dieselbe Einreichung wirkt nur einmal, und jede Übernahme lässt sich zurücknehmen. Kleinere Tools sollten deshalb auf denselben Weg führen und keinen zweiten schaffen.

## Vorschläge, nach erwartetem Nutzen

1. **Kleine Schreib-Tools** mit echtem Schema, etwa `add_note`, `update_note`, `correct_card`, `link_cards`. Intern erzeugen sie dieselben Änderungen.
2. **Eigener kurzer Leitfaden für MCP**, wenige KB statt des ganzen Prompts.
3. **`get_changes_since`** mit einem Stand des Boards.
4. **`get_outline` und `search_cards`** für lange Boards.
5. **Auswahl der Menschen** in `get_board_info`, sofern sie das einschalten.
6. **Tools unabhängig vom Modus anbieten** und beim Aufruf ablehnen, damit kein Refresh nötig ist.

## Beim Ausprobieren beobachten

- Ruft ChatGPT von selbst zuerst Info, dann Leitfaden, dann Board auf?
- Gelingt der erste Änderungsvorschlag ohne Nachhilfe? Was wird abgelehnt?
- Wie oft liest es das ganze Board neu, wo ein Ausschnitt gereicht hätte?
- Fragt ChatGPT vor jedem Schreiben noch einmal nach, und stört das neben dem Haken auf dem Board?
- Vorschlagen oder direkt eintragen: Was passt zu eurem Arbeiten?
