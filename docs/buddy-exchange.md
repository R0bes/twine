# Buddy-Austausch

Buddy ist ein externer Chat. Twine ruft keine KI-Schnittstelle auf; Menschen kopieren den Export hinein und die Antwort zurück. Wer möchte, verbindet einen Client direkt, siehe [buddy-connection.md](buddy-connection.md). Format und Prüfung sind auf beiden Wegen dieselben.

**Initialprompt:** Die einzige Quelle ist [`server/buddy-prompt.md`](../server/buddy-prompt.md). Der Server liest sie beim Start und füllt die Einstellungen des Boards ein, der Knopf im Dock kopiert sie. „Board kopieren“ lässt sie weg, weil sie nur einmal je Chat gebraucht wird. Nach einer Änderung Twine neu starten. `test/buddy-prompt.test.js` prüft, dass der Prompt die Werte nennt, die der Import annimmt, und dass sein Beispiel eine gültige Antwort ist.

## Einstellungen

Level, Funktionen mit Intensität, Umfang, Ausgabe und individueller Auftrag sind an einer Stelle definiert: `OPTIONS` in [`server/buddy-settings.js`](../server/buddy-settings.js). Daraus entstehen das Menü in Twine und die Beschreibung des Interfaces im Initialprompt (Platzhalter `{{…}}` in `buddy-prompt.md`). Eine neue Funktion wird nur dort eingetragen; ein neues Icon kommt zusätzlich in `client/js/01-icons-lucide.js`.

Die gewählten Werte gehören zum Board (`settings` in `<board>.buddy.json`) und gelten auf allen Geräten:

1. Der Initialprompt beginnt mit den aktuellen Werten.
2. Jeder Export enthält sie als `settings`. Das Interface übernimmt sie, wenn sie in Twine geändert wurden.
3. Die Antwort enthält die Konfiguration, mit der gearbeitet wurde. Twine übernimmt sie beim Einfügen (`POST …/buddy/settings` mit `answered`), unabhängig davon, welche Vorschläge angenommen werden.

`rev` zählt die Änderungen in Twine. Eine Antwort bringt ihre Einstellungen nur mit, solange `rev` noch dem Export entspricht; eine alte Antwort überschreibt also nichts. Bei reiner Chat-Ausgabe gibt es keine Antwort zum Einfügen, dann kommen Änderungen erst mit dem nächsten Board-Update zurück.

**Herkunft:** Interface, Verhalten und Verarbeitungsregeln stammen aus der überarbeiteten Fassung vom 21.12.2026. Sie beschrieb noch Austausch-Version 2; der Protokollteil wurde auf Version 3 umgestellt (Metaobjekte statt `buddyState.insights`, dauerhafte Nummern, Analysen, `klaeren`).

`hidden` und `leaveOut` legen fest, was ein Export weglässt: ausgeblendete Karten und Abschnitte bestimmter Art (Vorgabe: Metagespräch, Transkriptionsreview, Technisches, Pause).

## Export (`twine-buddy-exchange`, Version 3)

| Feld | Inhalt |
|---|---|
| `exchangeId` | Momentaufnahme, auf die sich die Antwort bezieht. Die letzten 20 bleiben gültig |
| `cards`, `links`, `marks` | Karten `K…`, Referenzen `R…`, Textmarken `H…` |
| `notes`, `analyses` | Metaobjekte `M…` (`from`: `a`, `b` oder `buddy`), Analysen `A…` |
| `topics` | Gesprächsthemen `T…` mit Titel, Notiz, Bezügen, Reihenfolge, Stand |
| `settings` | Einstellungen des Boards, siehe oben |
| `scope` | `board` oder `selection` mit `refs`; Karten mit `context: true` stehen nur zum Verständnis dabei |
| `task` | Auftrag zu dieser Auswahl |
| `omitted` | was es gibt, aber fehlt: Bereich, Anzahl, Grund (`hidden`, `section`, `outside`, `with_cards`) |
| `statistics` | nur bei eingeschalteter Gesprächsstatistik, vom Server gezählt |
| `board.link` | Linkvorlage, `{ref}` wird durch eine Nummer ersetzt |
| `rounds` | neue Transkript-Runden mit Wörtern |
| `buddy.state` | Buddys Merkzettel |

Einen Teilexport liefert `POST …/buddy/export` mit `{refs, task, context, hidden}`. In der Oberfläche entsteht er über **Buddy fragen** im Menü einer Karte, Auswahl, eines Abschnitts, Metaobjekts oder Themas.

K-, R-, M-, A- und T-Nummern sind die dauerhaften Nummern des Boards. Nur `H…` und die neuen IDs einer Antwort (`n1`, …) gelten allein innerhalb eines Austauschs. Vorschläge aus Aufnahmen, die noch niemand angenommen hat, werden nicht exportiert.

## Antwort (`twine-buddy-changes`, Version 3)

`add` und `update` mit `cards`, `links`, `notes`, `topics`, dazu `delete`, `visibility`, `merge`, `actions`, `settings`, `analysis`, `integratedRounds`, `buddyState`. Version 2 mit `buddyState.insights` wird weiter gelesen.

- Neue Metaobjekte einer Antwort bilden eine Analyse. `analysis: {"id":"A2"}` setzt eine frühere fort.
- `refs` dürfen Bereiche enthalten (`"K12-K15"`). Fehlt ein Teil davon, wird der ganze Eintrag ausgelassen und das Fehlende genannt.
- `links` kennen `weight` (1 schwach, 2 normal, 3 stark) und `line` (`plain`, `arrow`, `dashed`), Metaobjekte `weights` je Bezug, zum Beispiel `{"K12": 3}`. Das Gewicht sagt, wie wichtig die Beziehung für diese Analyse ist, nicht wie sicher sie ist.
- Dieselbe Beobachtung mit denselben Bezügen wird nicht doppelt angelegt.
- Dieselbe Antwort lässt sich mehrfach einlesen, ohne etwas zu verdoppeln.

Alles seit Version 3 Hinzugekommene ist freiwillig. Antworten ohne diese Felder gelten unverändert, ältere Exporte bleiben einlesbar.

### Sichtbarkeit

`"visibility": [{"refs": ["K20-K31"], "hidden": "technical", "unsure": false, "note": "…"}]`. Gründe: `meta_conversation`, `transcription_review`, `technical`, `invalid_transcription`, `off_topic`, `other`; `""` blendet ein. `off_topic`, `other` und alles mit `unsure` werden auch bei direktem Schreiben nie ohne einen Menschen übernommen.

### Zusammenführen

`"merge": [["K7","K8"]]`. Nur Karten derselben Person, die direkt aufeinander folgen, im selben Abschnitt liegen und gleich sichtbar sind. Der Vorgang gelingt ganz oder gar nicht. Text, Aufnahmestellen, Markierungen und Bezüge bleiben, die alten Nummern führen zur gemeinsamen Karte und werden nie neu vergeben.

### Aktionen

`"actions": [{"do": "focus", "refs": ["K20-K31"]}]`, höchstens zehn: `focus`, `highlight`, `open`, `compare`, `clear`, für laufende Szenen und Rundgänge `next`, `previous`, `reset`, für das Originalaudio einer Karte `play` und `stop`. Sie zeigen nur etwas, das es schon gibt, enthalten weder Text noch Adressen oder Code und werden nie gespeichert. Geprüft werden sie gegen das aktuelle Board; was es nicht gibt, wird genannt und übergangen. Eine Antwort darf auch nur aus Aktionen bestehen. Eingefügt wirken sie auf dem Gerät, das einfügt, über die direkte Verbindung nach der Regel in [buddy-connection.md](buddy-connection.md).

Ausgelassen wird, mit Begründung in der Vorschau:

| Grund | Bedeutung |
|---|---|
| `changed` | seit dem Export bearbeitet. Verschieben auf dem Board zählt nicht |
| `human` | Metaobjekt eines Menschen |
| `stale` | die Analyse bezieht sich auf eine inzwischen geänderte Karte |
| `commented` | eine Karte mit Kommentar eines Menschen wird nicht gelöscht |
| `not_exported` | der Eintrag war nicht im Export enthalten |
| `merged` | die Karte ist inzwischen in einer anderen aufgegangen |
| `not_neighbours`, `other_speaker`, `other_section`, `other_visibility`, `other_role`, `not_joinable`, `linked_together`, `too_long` | Karten lassen sich nicht zusammenführen |
| `no_target`, `missing`, `exists`, `deleted_since`, `invalid` | Ziel oder Eintrag passt nicht; bei `invalid` nennt `field` das Feld |

## Einzeln entscheiden

`POST /api/boards/<id>/buddy/import` mit `{ changes, apply }`:

- `apply: false` liefert `entries`: je Vorschlag `key`, `action`, `changes` (vorher und nachher) und `needs` (neue Einträge, auf die er sich bezieht).
- `apply: true, only: [key…]` übernimmt genau diese, zusammen mit dem, was sie brauchen.
- `finish: true` schließt die Antwort ab. Erst dann gelten eingearbeitete Runden und `buddyState`.

Textmarken gehören zu ihrer Karte und werden mit ihr entschieden. Ablehnen eines neuen Eintrags lehnt auch ab, was auf ihn verweist. Jede Übernahme ist ein eigener Schritt für Rückgängig. Nach Rückgängig ist der Vorschlag wieder offen.

Offene Antworten liegen beim Board (`answers` in `<board>.buddy.json`) und sind auf allen Geräten dieselben:

- `POST …/buddy/proposals` nimmt eine Antwort an, `GET` nennt die offenen. Dieselbe Antwort führt zum selben Eintrag.
- `POST …/buddy/decide` mit `{id, accept, reject}` entscheidet einzelne Schlüssel oder `"all"`.

Antworten, die eine frühere Fassung im Browser aufbewahrt hat, zieht Twine beim Öffnen des Boards um.
