# Twine – Roadmap

Aktuelle Priorität und Arbeitsstand: [Conversation Board Refactoring Sprint](conversation-board-sprint.md).

## Entwicklungsmodus

Prototyping bedeutet geringer Architekturaufwand, nicht geringe Produktqualität. Bestehende Qualität, konsistente Gestaltung, gute Bedienbarkeit und robuste Datenverarbeitung erhalten. Ziel: möglichst heute Abend praktisch nutzbar; kein garantiertes Fertigstellungsdatum und keine Pflicht, alle APs vorher abzuschließen. Kleine kohärente Implementierungen, vorhandene Mechanismen wiederverwenden, gezielte Tests und echte End-to-End-Erprobung. Keine generische Backend-Infrastruktur auf Vorrat; Twine soll perspektivisch NEMA Conversation Frontend werden. Datenintegrität, Zugangsschutz, lokale Speicherung, menschliche Korrekturen und Bestätigungen schützen. Keine automatische externe KI-Übertragung.

Priorität: echte Aufnahme, brauchbare Transkription, gemeinsame Kartenbearbeitung, bestehender Buddy Exchange. Bei unzureichender Ollama-Qualität bleibt manuelle Buddy-Rekonstruktion als Rückfalloption. Phase B nach praktischen Blockern parallel zu A; C–E flexibles Backlog. Keine unnötigen Refactorings, aber auch keine fragilen Wegwerfimplementierungen.

## AP00 – Checkpoint

Remote-Checkpoint und Sprint dokumentiert. Lokale Änderungen und Teststatus vor Weiterarbeit prüfen.

## A – Transcription Prototype

Maßgeblicher Detailplan: [Prototype Sprint](prototype-live-reconstruction.md).

- AP01 Live Audio & Transcription
- AP02 Ollama Reconstruction
- AP03 Transcript Replay (kleines Entwicklungsskript)
- AP04 Transcription Buffer (kontinuierlich, keine verpflichtenden Runden)
- AP05 Human Review & Card Promotion
- AP06 Audio Source & Playback (Originalaufnahme, 500 ms Puffer)
- AP07 Experiment Controls
- AP08 Practical Evaluation

Ollama ist lokale Rekonstruktionshilfe, nicht Buddy. Orange für native Twine-Funktionen, Neon-Grün für Buddy. AP02 vor AP03.

## B – Practical Usability

- AP09 Responsive Board: dynamische Kartenbreite, vertikale Bildschirme, Board-Grenzen, Resize to Screen.
- AP10 Mobile View: Kartenproportionen, Touch, Einfüge-Buttons.
- AP11 Multi-Device Access: parallele Anmeldung, Gerätezuordnung, QR-Code, Check-in.
- AP12 Recording Controller: reduzierte Smartphone-Ansicht, Display aktiv, Schutz vor versehentlichem Stoppen. **Umgesetzt**, mit echtem Smartphone noch zu erproben.
- AP13 Shared Screen Mode: Gemeinsam/Ich, explizite Bestätigung durch beide, keine automatische inhaltliche Zustimmung. **Umgesetzt**, im echten Gespräch noch zu erproben.
- AP14 Presence & Waiting States: Beitritt, Wartezustand, Verlassen, Verbindungsabbruch.
- AP15 Question Status: beantwortete und offene Fragen korrekt darstellen.

## C – Interaction & UX

- AP16 Card Creation: Kartentyp direkt auswählen.
- AP17 Keyboard Shortcuts.
- AP18 Menu Design: Menüs und Werkzeugleisten konsolidieren.
- AP19 Emoji Picker: vorhandenen lokal eingebundenen Picker nutzen; Einfügen an Cursorposition.
- AP20 Tags & Filters: Themen, Sprecher, Kartentypen, Kommunikationsebenen, Status.

## D – Conversation Experience

- AP21 Session Rhythm: Ziele, optionale Zeitrahmen, Slots, Pausen; kein erzwungener Aufnahmestopp.
- AP22 Live Bookmarks: Smartphone (**umgesetzt**: Wichtig, Frage) und gesprochene Hinweise (offen).
- AP23 Interaction Timeline: während Aufnahme sichtbare Karten, Fokus, gespeicherte Änderungen, Bestätigung, Playback; keine kleinteilige Maus-/Tastaturüberwachung. Geräte serverseitig zeitlich korrelieren.
- AP24 Communication Layers: Gespräch, Meta-Gespräch, Buddy-Kontext.
- AP25 Annotations: Wahrnehmung, Intention, Kontext; bevorzugt aus gesprochenen Folgebeiträgen.
- AP26 Progressive Consolidation: extrahierte Informationen bestätigen, vollständig konsolidierte Quellkarten ausblendbar machen, nicht löschen.
- AP27 Insight Objects: Beobachtungen, Hypothesen, Diskrepanzen, Klärungsfragen, Gemeinsamkeiten, Handlungsvorschläge; Quellen und Revisionen erhalten.
- AP28 Buddy Integration: selektive Analyseaufträge, Prompt-Integration, KI-Provenienz, unabhängige Bestätigung; Transkriptionsbestätigung, Interpretationsbestätigung und inhaltliche Zustimmung getrennt.
- AP29 Audio Finalization: bestätigte Karten als Clips mit Puffer, Überlappungen zulassen, keine Pausen innerhalb des Beitrags entfernen; Original erst nach technischer Validierung und expliziter Freigabe bzw. ausdrücklich gewählter Aufbewahrungsregel löschen. Nicht zugeordnete Audiobereiche berücksichtigen.
- AP30 Alternative Views: offene Punkte, Themen, Perspektiven, Glossar, Erkenntnisverlauf.

Speech first, implicit context, progressive consolidation. Vier getrennte Ebenen: Quelldaten, rekonstruiertes Gespräch, gemeinsame Reflexion, Erkenntnisse. Buddy bleibt zunächst manueller Exchange, keine eigene Agentenruntime.

## E – NEMA Integration

- AP31 Conversation Model: Karten, Quellen und Reflexionsobjekte auf NEMA abbilden; nicht blind mit unveränderlichen Messages gleichsetzen.
- AP32 Speech Integration.
- AP33 Agent Integration über NEMA Agents und Models.
- AP34 Twine Frontend: eigenständiges Backend schrittweise ersetzen.

## Nicht weiter verfolgen

Admin-Zugang als eigenes Entwicklungsziel entfällt (lokaler Betrieb). Bestehende Implementierung vorerst unangetastet lassen; Board-Zugangsschutz bei Cloudflare-Freigabe bleibt erforderlich.

## Pflege

AP-Nummern dienen der Orientierung, nicht als starre Abfolge. Status anhand tatsächlicher Implementierung und Tests aktualisieren. Umfang nach realer Nutzung entscheiden. Code, Variablennamen und technische Kommentare auf Englisch.
