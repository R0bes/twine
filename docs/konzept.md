# Konzept

## Grundidee

Zwei Menschen halten ein Gespräch oder eine Situation auf einem Board fest. Das Gespräch ist die chronologische Grundlage; Karten enthalten nur, was wirklich gesagt wurde. Was *über* das Gespräch gesagt wird, steht als Metaobjekt daneben.

Bearbeitet wird im Vertrauen: Wer Zugang zum Board hat, darf alles ändern. Karten gehören niemandem und brauchen keine Zustimmung. Wer auf einer Karte als Sprecher:in steht, ist unabhängig davon, wer am Gerät sitzt. Einen Vorschlag anzunehmen heißt nur, dass er richtig festgehalten ist.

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
| Vereinbarung | eine Abmachung aus dem Gespräch |
| Zeit | ein Zeitpunkt oder Zeitabschnitt; hat keine Sprecher:in |

**Markierungen** kommen zu jeder Art dazu: *Wichtig*, *Schlüsselmoment*, *Merken*, *Noch klären*. Sie haben ein eigenes Menü an der Karte und hängen als kleine Bänder von der Oberkante der Karte.

Farben: nur Zeitpunkte und Zeiträume bekommen eine Hintergrundfarbe (zum Strukturieren, nie Personenfarben). Karten tragen die Farbe ihrer Sprecher:in am linken Rand und die Farbe ihrer Art im Art-Symbol.

## Live

- Einträge über das „jetzt“-Feld haben eine feste Zeit und sind nicht verschiebbar. Der erste Live-Eintrag einer Sitzung öffnet automatisch einen Zeitraum „Twine Session“.
- Am Buchstaben in der Eingabe wählt man, für wen man mitschreibt.

## Bezüge

- **Referenzen** gehen in eine Richtung: von Karte oder Markierung zu Karte, Markierung, Referenz oder Zeitpunkt. Referenzen selbst können Ziel sein, aber nicht Quelle.
- **Markierungen** (Textstellen) sind eigene Anker für Referenzen.
- Klick auf eine Linie öffnet die Pille; ein zweiter Klick schaltet in die Pfeil-Bearbeitung (Stützpunkte, Tangenten; Doppelklick entfernt einen Stützpunkt).
- Referenzzähler im Kartenkopf: Drüberfahren hebt die Linien hervor, Klick zeigt nur die Referenzen dieser Karte.

## Metaobjekte

- Kommentare von Menschen und Analysen von Buddy sind dieselbe Sache mit unterschiedlicher Herkunft. Grün heißt immer Buddy; bei Menschen gilt die Farbe der Person.
- Vier unabhängige Angaben: **Art** (was es ist), **Tags** (worum es geht), **Priorität** (wie wichtig, nicht wie sicher) und **Analyse** (aus welchem Auftrag es stammt).
- Ein Metaobjekt kann sich auf mehrere Karten, Textstellen, Referenzen oder andere Metaobjekte beziehen, oder auf das ganze Gespräch.
- Es steht so nah wie möglich an seiner Karte, rechts oder links des Gesprächs. Neue ordnen sich in die Lücken ein und schieben nichts weg. Von Hand Platziertes bleibt, bis man es ausdrücklich neu anordnen lässt.
- Filter blenden aus oder schwächen ab, sie löschen nie. Sie gelten je Gerät und Board.
- Verliert ein Kommentar seine letzte Karte, geht er mit ihr; ein Metaobjekt mit weiteren Bezügen verliert nur den einen.

## Gestaltung

- Icon-first, wenig Text, keine Hilfstexte.
- Die Akzentfarbe (Standard Orange) ist der App vorbehalten: „jetzt“, aktive Werkzeuge, Hover. Grundton und Akzent sind im Personenmenü einstellbar und gelten für beide.
- Neutrale Bedienelemente: grau in Ruhe, Akzent beim Drüberfahren, eingeschaltete Schalter bleiben Akzent.
- Einheitliche Tooltips.

## Später

Das Modell trägt diese Ansichten, sie sind noch nicht gebaut: gespeicherte Filter, eine Übersicht offener Fragen und Vereinbarungen, thematische Ansichten und Perspektiven, Zusammenfassungen, der Vergleich zweier Analysen und Erkenntnisse über mehrere Gespräche.
