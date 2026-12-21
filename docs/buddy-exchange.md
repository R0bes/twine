# Buddy-Austausch

Buddy ist ein externer Chat. Twine ruft keine KI-Schnittstelle auf; Menschen kopieren den Export hinein und die Antwort zurück.

**Initialprompt:** Die einzige Quelle ist [`server/buddy-prompt.md`](../server/buddy-prompt.md). Der Server liest sie beim Start, der Knopf im Dock kopiert sie. „Board kopieren“ lässt sie weg, weil sie nur einmal je Chat gebraucht wird. Nach einer Änderung Twine neu starten. `test/buddy-prompt.test.js` prüft, dass der Prompt die Werte nennt, die der Import annimmt, und dass sein Beispiel eine gültige Antwort ist.

Der Prompt lässt den Chat ein eigenes Interface aufbauen: Level, Funktionen mit Intensität, Umfang und Ausgabe. Diese Einstellungen leben im Chat, Twine kennt sie nicht. Ein in Twine angegebener Auftrag (`request`) ergänzt sie; seine Stufe gilt nur ohne Konfiguration aus dem Interface. Für „Neue Beiträge“ merkt sich Buddy die höchste verarbeitete Kartennummer als `buddy.state.lastCard`.

**Herkunft:** Interface, Verhalten und Verarbeitungsregeln stammen aus der überarbeiteten Fassung vom 21.12.2026. Sie beschrieb noch Austausch-Version 2; der Protokollteil wurde auf Version 3 umgestellt (Metaobjekte statt `buddyState.insights`, dauerhafte Nummern, Analysen, `klaeren`).

## Export (`twine-buddy-exchange`, Version 3)

| Feld | Inhalt |
|---|---|
| `exchangeId` | Momentaufnahme, auf die sich die Antwort bezieht. Die letzten 20 bleiben gültig |
| `cards`, `links`, `marks` | Karten `K…`, Referenzen `R…`, Textmarken `H…` |
| `notes`, `analyses` | Metaobjekte `M…` (`from`: `a`, `b` oder `buddy`), Analysen `A…` |
| `request` | Auftrag für diesen Durchgang: `{ level, text }`, nur wenn angegeben |
| `rounds` | neue Transkript-Runden mit Wörtern |
| `buddy.state` | Buddys Merkzettel |

K-, R-, M- und A-Nummern sind die dauerhaften Nummern des Boards. Nur `H…` und die neuen IDs einer Antwort (`n1`, …) gelten allein innerhalb eines Austauschs. Vorschläge aus Aufnahmen, die noch niemand angenommen hat, werden nicht exportiert.

## Antwort (`twine-buddy-changes`, Version 3)

`add` und `update` mit `cards`, `links`, `notes`, dazu `delete`, `analysis`, `integratedRounds`, `buddyState`. Version 2 mit `buddyState.insights` wird weiter gelesen.

- Neue Metaobjekte einer Antwort bilden eine Analyse. `analysis: {"id":"A2"}` setzt eine frühere fort.
- Dieselbe Beobachtung mit denselben Bezügen wird nicht doppelt angelegt.
- Dieselbe Antwort lässt sich mehrfach einlesen, ohne etwas zu verdoppeln.

Ausgelassen wird, mit Begründung in der Vorschau:

| Grund | Bedeutung |
|---|---|
| `changed` | seit dem Export bearbeitet. Verschieben auf dem Board zählt nicht |
| `human` | Metaobjekt eines Menschen |
| `stale` | die Analyse bezieht sich auf eine inzwischen geänderte Karte |
| `commented` | eine Karte mit Kommentar eines Menschen wird nicht gelöscht |
| `no_target`, `missing`, `exists`, `deleted_since`, `invalid` | Ziel oder Eintrag passt nicht |

## Einzeln entscheiden

`POST /api/boards/<id>/buddy/import` mit `{ changes, apply }`:

- `apply: false` liefert `entries`: je Vorschlag `key`, `action`, `changes` (vorher und nachher) und `needs` (neue Einträge, auf die er sich bezieht).
- `apply: true, only: [key…]` übernimmt genau diese, zusammen mit dem, was sie brauchen.
- `finish: true` schließt die Antwort ab. Erst dann gelten eingearbeitete Runden und `buddyState`.

Textmarken gehören zu ihrer Karte und werden mit ihr entschieden. Ablehnen eines neuen Eintrags lehnt auch ab, was auf ihn verweist. Jede Übernahme ist ein eigener Schritt für Rückgängig. Die offene Antwort liegt bis zur letzten Entscheidung im Browser des Geräts.
