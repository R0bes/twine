# Buddy-Bereich, Navigation und direkte Verbindung

Beginn 21.12.2026, Branch `feature/buddy-workspace`. Vorgänger: [Übernahme und Metaobjekte](sprint-2026-12-21.md). Die AP-Nummern gelten nur für diesen Sprint.

Ziel: Twine soll zwei Menschen helfen, einander besser zu verstehen, mit weniger Aufwand beim Auswerten. Die vertrauensbasierte Zusammenarbeit bleibt; es gibt weiterhin keinen Besitz an Karten und keine gegenseitige Zustimmung.

## Stand

| AP | Inhalt | Stand |
|---|---|---|
| 01 | Einheitliche Navigation, Links auf jeden Eintrag | fertig |
| 02 | Buddy-Bereich mit Analysen, Metaobjekten, Themen, Verbindung | fertig |
| 03 | Icons und Farben je Art, Anordnung langer Boards, Kartenzähler | fertig |
| 04 | Aktionen, Vergleich | fertig |
| 05 | Stand, Gesprächsthemen, Aufträge an Buddy, gemeinsames Durchgehen | fertig |
| 06 | Ausblenden, Abschnittsarten, Zusammenführen, Teilexporte | fertig |
| 07 | Direkte Verbindung (MCP) | fertig, Tunnel und ChatGPT nicht geprüft |
| 08 | Gesprächsstatistik | fertig, Darstellung im Chat nicht geprüft |
| 09 | Initialprompt | fertig, Abnahme mit echtem Chat offen |
| 10 | Tests, Dokumentation | fertig bis auf die offenen Abnahmen |

## Entscheidungen

- **Ein Weg zu jeder Stelle.** Links im Text, Adressen, Listen, Vorschläge und Buddys Aktionen benutzen dieselbe Funktion. Sie zeigt auch Ausgeblendetes, ändert aber nie das Board.
- **Ausblenden und Filtern sind getrennt.** Ausblenden gilt für alle, steht beim Board und lässt sich zurücknehmen. Filter und vorübergehendes Anzeigen gelten nur auf dem Gerät.
- **Buddy beurteilt nicht, was zählt.** Gründe wie „Nicht relevant“ und alles, wobei Buddy unsicher ist, entscheidet immer ein Mensch, auch bei direktem Schreiben.
- **Gesprächsthemen sind ein eigener Typ**, kein Metaobjekt: Sie sagen nichts aus, sie haben eine Reihenfolge und verweisen nur.
- **„Besprochen“ heißt nicht „einig“.** Der Stand beschreibt den Ablauf, nicht das Ergebnis.
- **Offene Antworten liegen beim Board** statt im Browser. Nur so sehen beide Personen Vorschläge, die über die direkte Verbindung kommen.
- **Ein Protokoll für beide Wege.** Die direkte Verbindung benutzt Format, Prüfung und Rückgängig des Einfügens.
- **Zugang je Board, ab Werk aus.** Vorgabe ist Vorschlagen. Tokens stehen nur als Hash auf der Platte.
- **OAuth im eigenen Server** mit dem Nötigsten (Registrierung, PKCE, Erneuerung, Widerruf), weil Chat-Clients keine festen Schlüssel annehmen.
- **Statistik zählt der Server**, nicht das Sprachmodell. Unter 80 % Abdeckung durch Zeitstempel gibt es keine Redezeit.

## Verträglichkeit

Keine Umstellung. Alle neuen Felder sind freiwillig (siehe [architektur.md](architektur.md)), Boarddateien bleiben bei Version 3, der Austausch bei Version 3; Version 2 wird weiter gelesen. Ein älterer Twine-Server zeigt Gesprächsthemen nicht an und ausgeblendete Karten wieder an. Antworten, die im Browser lagen, zieht Twine beim Öffnen um.

Geprüft an Kopien aller 15 lokalen Boards: Export, leere Antwort, Statistik; kein Eintrag verändert.

## Teststand

`make test`: 192 Tests, alle bestanden. Neu:

- `browser-navigation`: Board mit 720 erfundenen Karten und 90 Metaobjekten; Anordnung ohne Überdeckung, kein Springen beim Filtern, Bereiche, Zurück, Ausblenden, Zusammenführen, Vergleich
- `browser-workspace`: Rundgang, Suche, gespeicherte Filter, Thema durchgehen, Teilexport, Links nach dem Neuladen, schmaler Bildschirm
- `browser-connection`: offizieller MCP-Client und zwei offene Fenster; Vorschlagen, Entscheiden, direkt Eintragen, Konflikt, Wiederholung, Aktionen, Widerruf, danach Einfügen
- `buddy-cards`, `statistics`, `mcp`: Regeln, Rechte und Anmeldung auf dem Server

Zusätzlich von Hand mit erfundenem Board: **Claude Code 2.1.19** und **Codex 0.172.0** haben den Stand geholt, eine Hypothese vorgeschlagen und auf eine Karte gezeigt.

Behoben wurde ein gelegentlicher Fehlschlag in `browser-files`, der schon vorher bestand (Klick während des Neuzeichnens).

## Nachtrag aus dem ersten Praxistest

- Vorschläge erscheinen auf dem Board, wie sie wären, grün umrandet und mit grünem Haken und Kreuz an Karte, Verknüpfung und Notiz. Geschrieben wird erst beim Annehmen.
- `make buddy` startet den Chat in der Konsole, ohne Schlüssel und Einrichtung. Geprüft mit Claude Code 2.1.353.
- Verknüpfungen scheiterten, wenn Buddy sich selbst als Person angab. Jetzt gilt die Person der Karte, von der sie ausgeht, und Ablehnungen nennen das Feld.

## Nachtrag: Interaktion auf dem Board

Branch `feature/overnight-interaction`, ausgehend von `feature/buddy-workspace`. Anlass waren zwölf Befunde aus dem ersten Test mit ChatGPT.

| Befund | Inhalt | Stand |
|---|---|---|
| TW-MCP-001 | Hinweis nennt Buddy statt des Anbieters | fertig |
| 002 | Nummern an jeder Karte sichtbar | fertig |
| 003 | Nur das Wichtige zeigen, danach zurück | fertig (Szenen) |
| 004 | Bereiche in den Bezügen von Metaobjekten | fertig |
| 005 | Eigene Ergänzungen ohne Bestätigung | fertig, nur im Modus „direkt eintragen“ |
| 006 | Neues sofort zeigen | fertig |
| 007 | Lesbare Verbindungen, drei Gewichte, Pfeile | fertig, endgültige Gestaltung offen |
| 008 | Analysen verständlich machen | teilweise: Rundgang und Übersicht führen durch, der Rahmen auf dem Board ist geblieben |
| 009 | Verbindungen als Bezugspunkt | fertig; Verbindungen lassen sich benennen, zeigen und selbst verbinden |
| 010 | Stationen für Menschen und Buddy | fertig |
| 011 | Buddy ordnet Notizen an | teilweise: neben der Karte ohne Überdeckung, keine freie Lage |
| 012 | Oberfläche um Buddy | teilweise: ein Eingang für alle Vorschläge, Zähler in der Leiste; Person und Gerät sind weiter doppelt zu sehen |

Außerdem: Entwürfe aus der Aufnahme (orange) und Buddys Vorschläge (grün) stehen in einem Eingang, geänderte Wörter direkt auf der Karte. `make start` nimmt mit `MCP=1` und `WEB=1` beide Tunnel dazu. Neue Tools: `get_board_overview`, `get_board_context`, `search_cards`, `present_scene`.

Gemessen mit erfundenen Boards, Median aus fünf bis sieben Läufen auf einem Entwicklungsrechner:

| Karten | Zeichnen | Übersicht des Kontexts | Suche | ganzer Export | Szene zeigen |
|---|---|---|---|---|---|
| 50 | 3 ms | 1 ms | 1 ms | 1 ms | 3 ms |
| 500 | 25 ms | 1 ms | 1 ms | 6 ms | 4 ms |
| 2000 | 91 ms | 2 ms | 2 ms | 21 ms | 8 ms |

Nicht begonnen: Transkription über MCP korrigieren, Diktat, gespeicherte Szenen.

Offene Entscheidungen: Zuordnung eines Geräts zu einer Person, Gestaltung der Verbindungen, ob der Analyserahmen auf dem Board bleibt.

## Nachtrag: Vorbereitung der nächsten Praxiserprobung (22.12.2026)

- `get_changes_since` vergleicht nummerierte Einträge mit einem Exchange, ohne das Board zu ändern oder ausgelassene Inhalte zu übertragen. Einträge, die der frühere Exchange nicht umfasste, werden nicht als geändert bezeichnet.
- Kartennummern-Bereiche mit Leerzeichen, `bis` oder Gedankenstrich werden sauber aufgelöst. Inkrementelle Abfragen neuer Kartennummern sind nach Nummer sortiert und blättern mit `nextAfter` weiter; Cursor für lange Exporte werden geprüft und laufen nach 15 Minuten ab.
- Aufnahme-Entwürfe in `get_pending_changes` lassen sich seitenweise lesen und haben eine interne ID; Änderungen an unbestätigten Entwürfen bleiben den Menschen vorbehalten. Szenen melden ein nicht mehr vorhandenes Zielfenster statt scheinbar erfolgreicher Anzeige.
- Qualifikation: Syntaxprüfung bestanden, 155 Server-/Integrationstests und 64 Chromium-Browsertests bestanden (Parallelität 8 bzw. 2; Chromium 158, separate Testinstallation). Ein beim ersten Durchlauf instabiler Smartphone-Notizklick wurde mit stabiler Zielposition im Test wiederholt. Echter ChatGPT-Tunnel, echtes Audiopsy und echtes Smartphone bleiben praktisch zu prüfen.

## Nicht geprüft

- Die neuen Tools mit ChatGPT selbst und das Abspielen echter Aufnahmen über Buddy (geprüft mit nachgebildeter Wiedergabe).

- Eine echte Cloudflare-Adresse; geprüft ist der Start mit einem Ersatzprogramm. Sie macht einen Server öffentlich und braucht eine ausdrückliche Freigabe.
- ChatGPT und Claude im Web als Client; die Anmeldung ist nur mit eigenen Tests geprüft.
- Interface, Statistik und neue Arbeitsweisen des Prompts in einem echten Chat.
- Echtes Smartphone (langes Drücken, Bereich am unteren Rand).
- Nutzen für ein echtes Gespräch.

## Bekannte Grenzen

- Metaobjekte und Themen haben keinen Änderungsverlauf. Rückgängig funktioniert.
- Gespeicherte Filter gelten je Gerät und Board.
- Große Boards schickt der Server bei jeder Änderung vollständig an alle Fenster.
- Buddy meldet sich nicht von selbst; der Client muss den Stand der Vorschläge abfragen.

## Nächster Praxistest

1. Ein vorhandenes langes Gespräch öffnen, Metagespräche und Transkriptionsreview als Abschnittsart setzen und ausblenden.
2. **Buddy fragen** an einem Abschnitt, der euch beschäftigt, Antwort einfügen, Vorschläge entscheiden.
3. Mit der zweiten Person den Rundgang durch die Analyse machen und zwei Themen vormerken.
4. Ein Thema gemeinsam durchgehen und das Ergebnis festhalten.
5. Eine ältere Karte korrigieren, eine neue Karte eintragen und Buddy nach den Änderungen seit seinem letzten Exchange fragen. Aufnahme-Entwürfe mit `get_pending_changes` seitenweise abrufen.
6. Dabei notieren: Was half beim Verstehen? Was war zu viel? Wo habt ihr gesucht?
