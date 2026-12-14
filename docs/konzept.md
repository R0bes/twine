# Konzept

## Grundidee

Zwei Personen (A und B) arbeiten auf einem Board. Alles, was eingetragen wird, gehört einer Person und braucht die **Zustimmung** der anderen. So entsteht Schritt für Schritt eine gemeinsame Sicht auf eine Situation.

## Board

- Vertikale **Zeitleiste** links, Karten im Fluss rechts daneben.
- Zeit wird aus expliziten Angaben (Datum, Uhrzeit, ungefähr) und der Reihenfolge abgeleitet. Widersprüche zwischen Zeit und Reihenfolge werden markiert; Verschieben, das neue Widersprüche erzeugt, wird abgelehnt.
- Längere Pausen (> 6 h) bekommen etwas Abstand, gedämpft und nach oben begrenzt. Ein Datum steht über dem ersten Eintrag eines neuen Tages.
- Zoom, Verschieben (auch Verschieben-Modus bzw. Strg), Minimap, „Alles zeigen“.

## Einträge

| Art | Zweck |
|---|---|
| Karte | Aussage, Gedanke, Gefühl, Ereignis … (frei wählbares Symbol) |
| Frage | hat genau eine Antwort (Antwort-Referenz) |
| Regel / Übereinkunft | gemeinsam beschlossene Regel |
| Merken | offener oder erledigter Punkt |
| Zeitpunkt | markiert einen Moment auf der Zeitleiste |
| Zeitraum | fasst einen Abschnitt zusammen, einfärbbar |

- **Live-Einträge** („jetzt“) haben eine feste Zeit und sind nicht verschiebbar. Der erste Live-Eintrag einer Sitzung öffnet automatisch einen Sitzungs-Zeitraum.
- Karten tragen links die Farbe der Person; optional einen Themen-Hintergrund aus einer Pastell-Palette.

## Bezüge

- **Referenzen** gehen in eine Richtung: von Karte, Markierung oder Referenz zu Karte, Markierung, Referenz oder Zeitpunkt.
- Farbe: die des Ausgangspunkts (Markierung, Themenfarbe oder Person), auf Wunsch eigene Farbe.
- **Markierungen** sind farbige Textstellen in Karten; sie können selbst Referenzen tragen.
- Ziehen vom Referenz-Anker setzt eine Referenz; Klicken legt einen neuen Eintrag mit Bezug an. Loslassen mit Strg oder auf dem Ausgangspunkt hält die Linie, sodass ein neues Ziel markiert werden kann.
- Sichtbarkeit wählbar: zwischen Karten, an Markierungen, nur bei Auswahl.

## Zustimmung

- Jedes Element hat eine Version; jede Person hat einer Version zugestimmt oder nicht.
- Zustände: beidseitig zugestimmt · offen · geändert (Zustimmung zur neuen Fassung fehlt).
- Frühere Fassungen werden erst gezählt, wenn der Änderung zugestimmt wurde.
- Löschen von etwas, an dem die andere Person beteiligt ist, wird zum **Löschantrag**.

## Gestaltung

- Icon-first, wenig Text, keine Hilfstexte.
- Orange ist der App vorbehalten („jetzt“, aktive Werkzeuge, Hervorhebungen); Personenfarben kommen aus einer eigenen, klar unterscheidbaren Palette.
- Einheitliche Tooltips; Zustandsangaben beider Personen untereinander in Personenfarben.
