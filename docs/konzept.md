# Konzept

## Grundidee

Zwei Personen arbeiten auf einem Board. Alles, was eingetragen wird, gehört einer Person (der **Sprecher:in**) und braucht die **Zustimmung** der anderen. So entsteht Schritt für Schritt eine gemeinsame Sicht auf eine Situation – oder ein gemeinsames Protokoll eines laufenden Gesprächs.

## Board

- Vertikale **Zeitleiste** links, Karten im Fluss rechts daneben.
- Zeit wird aus expliziten Angaben (Datum, Uhrzeit, jeweils auch „ungefähr“) und der Reihenfolge abgeleitet. Widersprüche zwischen Zeit und Reihenfolge werden markiert; Verschieben, das neue Widersprüche erzeugt, wird abgelehnt.
- Längere Pausen (> 6 h) bekommen etwas Abstand; ein Datum steht über dem ersten Eintrag eines neuen Tages.
- Zoom, Verschieben (Verschieben-Modus bzw. Strg), Minimap.

## Arten

| Art | Verhalten |
|---|---|
| Aussage | Standard |
| Frage | wartet auf eine Antwort; Ring gestrichelt, bis beantwortet |
| Antwort | entsteht automatisch, wenn eine Karte als Antwort auf eine Frage angelegt oder verknüpft wird (nicht von Hand wählbar) |
| Bitte | wartet auf eine Reaktion; Ring gestrichelt, bis beantwortet |
| Reaktion | Gegenstück zur Bitte, ebenfalls automatisch |
| Vereinbarung | gilt erst, wenn beide zugestimmt haben (Rand gestrichelt → durchgezogen) |
| Zeit | ein Zeitpunkt; über Karten gezogen wird er zum Zeitraum, zurückgezogen wieder zum Zeitpunkt |

**Markierungen** kommen zu jeder Art dazu: *Wichtig*, *Schlüsselmoment*, *Merken*. Sie hängen als kleine Bänder von der Oberkante der Karte.

Farben: nur Zeitpunkte und Zeiträume bekommen eine Hintergrundfarbe (zum Strukturieren, nie Personenfarben). Karten tragen die Farbe ihrer Sprecher:in am linken Rand und die Farbe ihrer Art im Art-Symbol.

## Live

- Einträge über das „jetzt“-Feld haben eine feste Zeit und sind nicht verschiebbar. Der erste Live-Eintrag einer Sitzung öffnet automatisch einen Zeitraum „Twine Session“.
- Über den Punkt links im Feld kann man **für die andere Person mitschreiben**: Die Karte gehört dann ihr, ihre Zustimmung ist offen; wer getippt hat, steht als „erfasst von“ in der History.

## Bezüge

- **Referenzen** gehen in eine Richtung: von Karte oder Markierung zu Karte, Markierung, Referenz oder Zeitpunkt. Referenzen selbst können Ziel sein, aber nicht Quelle.
- **Markierungen** (Textstellen) sind eigene Anker für Referenzen.
- Klick auf eine Linie öffnet die Pille; ein zweiter Klick schaltet in die Pfeil-Bearbeitung (Stützpunkte, Tangenten; Doppelklick entfernt einen Stützpunkt).
- Referenzzähler im Kartenkopf: Drüberfahren hebt die Linien hervor, Klick zeigt nur die Referenzen dieser Karte.

## Zustimmung

- Jedes Element hat eine Version; jede Person hat einer Version zugestimmt, sie **abgelehnt** oder noch nichts gesagt. Ein Klick auf das Yin-Yang schaltet weiter: offen → zugestimmt → abgelehnt → offen.
- Offene Änderungen werden im Text gezeigt; wer geändert hat, kann zurücknehmen, die andere Person zustimmen.
- Löschen von etwas, an dem die andere Person beteiligt ist, wird zum **Löschantrag**.
- Beidseitig zugestimmt: Yin-Yang leuchtet leicht in beiden Personenfarben. Abgelehnt: schwarzer Schimmer an Symbol und Karte.

## Gemeinsam an einem Gerät

- Ein Gerät (großer Bildschirm, Smartphone als Aufnahmegerät) kann auf **Gemeinsam** stehen. Es steht dann für keine der beiden Personen.
- Beide geben das einmal je Board frei, auf dem eigenen oder direkt am gemeinsamen Gerät. Danach schaltet jedes Gerät für sich zwischen **Gemeinsam** und **Nur ich** um. Jede Person kann die Freigabe zurückziehen.
- Ein Klick gilt dort für beide: Vorschläge annehmen, Karten anlegen, bearbeiten und löschen. Wem eine neue Karte gehört, bestimmt der Punkt links im Eingabefeld.
- **Zustimmen** bleibt persönlich und geht dort nicht. Eine Änderung an einer Karte, der schon jemand zugestimmt hat, ist wie sonst eine neue Version, die beide noch bestätigen. Solche Karten lassen sich dort auch nicht löschen; Löschanträge, Board-Titel und „Gesehen“ bei Kommentaren bleiben ebenfalls persönlich.

## Gestaltung

- Icon-first, wenig Text, keine Hilfstexte.
- Die Akzentfarbe (Standard Orange) ist der App vorbehalten: „jetzt“, aktive Werkzeuge, Hover. Grundton und Akzent sind im Personenmenü einstellbar und gelten für beide.
- Neutrale Bedienelemente: grau in Ruhe, Akzent beim Drüberfahren, eingeschaltete Schalter bleiben Akzent.
- Einheitliche Tooltips, Zustandsangaben beider Personen in Personenfarben.

## Später (V2)

- **Analyse-Ebene**: nach dem Sortieren Aussagen z. B. nach Schulz von Thun (vier Seiten) oder GFK (Beobachtung, Gefühl, Bedürfnis, Bitte) einordnen – eher an Textstellen als an ganzen Karten.
- **KI-Unterstützung**: Karten formulieren helfen, nächste Fragen vorschlagen; Vorschläge erscheinen als Karten, denen man zustimmt oder die man ablehnt. Grundlage ist der JSON-Export.
