# Twine – Roadmap

Aktueller Sprint: [Buddy-Bereich, Navigation und direkte Verbindung](sprint-buddy-workspace.md). Davor: [Übernahme und Metaobjekte](sprint-2026-12-21.md). Vorgänger: [Conversation Board Refactoring Sprint](conversation-board-sprint.md).

## Entwicklungsmodus

Prototyping bedeutet geringer Architekturaufwand, nicht geringe Produktqualität. Bestehende Qualität, konsistente Gestaltung, gute Bedienbarkeit und robuste Datenverarbeitung erhalten. Ziel: möglichst heute Abend praktisch nutzbar; kein garantiertes Fertigstellungsdatum und keine Pflicht, alle APs vorher abzuschließen. Kleine kohärente Implementierungen, vorhandene Mechanismen wiederverwenden, gezielte Tests und echte End-to-End-Erprobung. Keine generische Backend-Infrastruktur auf Vorrat; Twine soll perspektivisch NEMA Conversation Frontend werden. Datenintegrität, Zugangsschutz, lokale Speicherung, menschliche Korrekturen und Bestätigungen schützen. Keine automatische externe KI-Übertragung.

Priorität: echte Aufnahme, brauchbare Transkription, gemeinsame Kartenbearbeitung, bestehender Buddy Exchange. Bei unzureichender Ollama-Qualität bleibt manuelle Buddy-Rekonstruktion als Rückfalloption. Phase B nach praktischen Blockern parallel zu A; C–E flexibles Backlog. Keine unnötigen Refactorings, aber auch keine fragilen Wegwerfimplementierungen.

## AP00 – Checkpoint

Remote-Checkpoint und Sprint dokumentiert. Lokale Änderungen und Teststatus vor Weiterarbeit prüfen.

## A – Transcription Prototype

Maßgeblicher Detailplan: [Prototype Sprint](prototype-live-reconstruction.md).

- AP01 Live Audio & Transcription — **funktional abgeschlossen laut Owner-Praxistest am 20.12.2026**; formale CI-/Smartphone-Abnahme nicht unabhängig verifiziert.
- AP02 Ollama Reconstruction
- AP03 Transcript Replay (kleines Entwicklungsskript)
- AP04 Transcription Buffer & Input Card (kontinuierlich, keine verpflichtenden Runden; nächste Priorität, siehe Testfeedback unten)
- AP05 Human Review & Card Promotion (einheitliche Karten, Annahme statt Zustimmung; nächste Priorität)
- AP06 Audio Source & Playback (Originalaufnahme, 500 ms Puffer)
- AP07 Experiment Controls
- AP08 Practical Evaluation

Ollama ist lokale Rekonstruktionshilfe, nicht Buddy. Orange für native Twine-Funktionen, Neon-Grün für Buddy. AP02 vor AP03.

## B – Practical Usability

- AP09 Responsive Board: dynamische Kartenbreite, vertikale Bildschirme, Board-Grenzen, Resize to Screen.
- AP10 Mobile View: Kartenproportionen, Touch, Einfüge-Buttons.
- AP11 Multi-Device Access: parallele Anmeldung, Gerätezuordnung, QR-Code, Check-in.
- AP12 Recording Controller: reduzierte Smartphone-Ansicht, Display aktiv, Schutz vor versehentlichem Stoppen. **Umgesetzt**, mit echtem Smartphone noch zu erproben.
- AP13 Shared Screen Mode & Collaboration: bestehende Implementierung an vertrauensbasierte gemeinsame Bearbeitung anpassen; keine Karten-Ownership oder gegenseitige Zustimmung. Teilnehmer und Benutzeridentität trennen; Board-Zugangsschutz erhalten.
- AP14 Presence & Waiting States: Beitritt, Wartezustand, Verlassen, Verbindungsabbruch.
- AP15 Question Status: beantwortete und offene Fragen korrekt darstellen.

## C – Interaction & UX

- AP16 Card Creation: Kartentyp direkt auswählen.
- AP17 Keyboard Shortcuts.
- AP18 Menu Design: Menüs und Werkzeugleisten konsolidieren; Gesprächsteilnehmer-Verwaltung und Identity-Profil klar trennen.
- AP19 Emoji Picker: vorhandenen lokal eingebundenen Picker nutzen; Einfügen an Cursorposition.
- AP20 Tags & Filters: Themen, Sprecher, Kartentypen, Kommunikationsebenen, Status. **Teilweise umgesetzt**: Tags und Filter für Metaobjekte, Filter für Sprecher, offene Fragen und Markierungen.

## D – Conversation Experience

- AP21 Session Rhythm: Ziele, optionale Zeitrahmen, Slots, Pausen; kein erzwungener Aufnahmestopp.
- AP22 Live Bookmarks: Smartphone (**umgesetzt**: Wichtig, Frage) und gesprochene Hinweise (offen).
- AP23 Interaction Timeline: während Aufnahme sichtbare Karten, Fokus, gespeicherte Änderungen, Bestätigung, Playback; keine kleinteilige Maus-/Tastaturüberwachung. Geräte serverseitig zeitlich korrelieren.
- AP24 Communication Layers: Gespräch, Meta-Gespräch, Buddy-Kontext. **Teilweise umgesetzt**: Abschnittsarten.
- AP25 Annotations: Wahrnehmung, Intention, Kontext; bevorzugt aus gesprochenen Folgebeiträgen.
- AP26 Progressive Consolidation: extrahierte Informationen bestätigen, vollständig konsolidierte Quellkarten ausblendbar machen, nicht löschen. **Teilweise umgesetzt**: Ausblenden und verlustfreies Zusammenführen.
- AP27 Insight Objects: Beobachtungen, Hypothesen, Diskrepanzen, Klärungsfragen, Gemeinsamkeiten, Handlungsvorschläge; Quellen und Revisionen erhalten. **Umgesetzt** als Metaobjekte; Revisionen fehlen.
- AP28 Buddy Integration: selektive Analyseaufträge, Prompt-Integration, KI-Provenienz, unabhängige Bestätigung; Transkriptionsannahme und Prüfung von Interpretationen unterscheiden; keine verpflichtende inhaltliche Zustimmung als Kartenstatus. **Umgesetzt**: Auftrag im Export, Herkunft, einzelne Annahme, Analysen.
- AP29 Audio Finalization: bestätigte Karten als Clips mit Puffer, Überlappungen zulassen, keine Pausen innerhalb des Beitrags entfernen; Original erst nach technischer Validierung und expliziter Freigabe bzw. ausdrücklich gewählter Aufbewahrungsregel löschen. Nicht zugeordnete Audiobereiche berücksichtigen.
- AP30 Alternative Views: offene Punkte, Themen, Perspektiven, Glossar, Erkenntnisverlauf. Filter nach Art und Tag sind die Grundlage dafür. **Teilweise umgesetzt**: Gesprächsthemen, Rundgang durch Analysen, gespeicherte Filter.

Speech first, implicit context, progressive consolidation. Vier getrennte Ebenen: Quelldaten, rekonstruiertes Gespräch, gemeinsame Reflexion, Erkenntnisse. Buddy bleibt ein externer Chat, über die Zwischenablage oder die freiwillige direkte Verbindung; keine eigene Agentenruntime.

### Später: Begleitung laufender Gespräche

Vier Arten, unabhängig vom KI-Level: **Auf Anfrage** (heutiger Stand), **Begleitend** (hält Themen und Vereinbarungen fest, meldet sich nicht), **Hinweisend** (kleine Hinweise am Rand, etwa auf eine unbeantwortete Frage), **Moderierend** (führt durch vorbereitete Themen, achtet auf Redeanteile und Pausen). Voraussetzung sind die praktische Erprobung der direkten Verbindung und eine klare Zustimmung beider Personen je Gespräch.

## E – NEMA Integration

- AP31 Conversation Model: Karten, Quellen und Reflexionsobjekte auf NEMA abbilden; nicht blind mit unveränderlichen Messages gleichsetzen.
- AP32 Speech Integration.
- AP33 Agent Integration über NEMA Agents und Models.
- AP34 Twine Frontend: eigenständiges Backend schrittweise ersetzen.

## Nicht weiter verfolgen

Admin-Zugang als eigenes Entwicklungsziel entfällt (lokaler Betrieb). Bestehende Implementierung vorerst unangetastet lassen; Board-Zugangsschutz bei Cloudflare-Freigabe bleibt erforderlich.

## Testfeedback und nächste Priorität – 20.12.2026

Owner-Praxistest: kurze Aufnahme mit zwei unterschiedlichen Stimmen wurde sehr gut erkannt; die aktuelle Darstellung und Grundfunktion gefallen. AP01 funktional abgeschlossen, AP08 begonnen. Keine unabhängige CI- oder vollständige End-to-End-Abnahme daraus ableiten. AP02–AP08 bleiben bis zur jeweiligen Abnahme offen; bestehende Implementierungen auf main und Prototypenbranches vor Änderungen abgleichen. Audiopsy-Diarisierung ist der primäre Sprecherpfad; Ollama optional für Verbesserungen, nicht Voraussetzung für Kartenerstellung.

### AP04 – Input & Timeline (zuerst)

- Jetzt-Indikator auf Höhe der einzigen permanenten Eingabekarte, auch während Aufnahme.
- Orangenen Gesamtrahmen und durchgehende orange Abschnittskante um erzeugte Gesprächskarten entfernen.
- Eingabekarte mit orangefarbener linker Kante und orangefarbenem Sendebutton; Text, Mikrofon und Dateiimport erhalten.
- Manuelle Texteingabe: zwei farbige Sprecher-Icons, ausgewähltes Icon eindeutig sichtbar, kein redundanter Text „Sprecher: Person A“. Letzte Auswahl beibehalten; Audio nutzt weiterhin automatische Sprechererkennung.
- Erzeugte Karten sofort eigenständig mit tatsächlichem Zeitpunkt in die reguläre Timeline einordnen.

### AP05 – Annahme und Kartenmodell (direkt danach)

- Automatisch erzeugte Karten sind normale Gesprächskarten mit temporärem Vorschlagsstatus; dezente orange Markierung bis zur Einzel- oder Sammelannahme.
- Nach Annahme nur Vorschlagsmarkierung entfernen; Sprecher, Text, Zeitpunkt, Audioquelle und Kartenidentität erhalten.
- Annahme ist Qualitätskontrolle, keine inhaltliche Zustimmung und erfordert keine Zustimmung beider Personen.
- Split/Merge, Korrekturen und Audio-Playback erhalten; keine Änderung der funktionierenden Transkriptionspipeline ohne konkreten Bedarf.

### AP13 / AP18 – Participants, Identity & Collaboration

- Gesprächsteilnehmer (Name, Farbe, Stimmprofil) unabhängig von Benutzer-/Geräteidentität verwalten; getrennte, konsistente Menüs.
- Standardteilnehmer mit A/B statt P/P kennzeichnen; bei individuellen Namen unterscheidbare Initialen verwenden.
- Karten-Ownership und gegenseitige Zustimmung aus Datenmodell und UI entfernen; Sprecherzuordnung bleibt. Gleichberechtigte Bearbeitung durch zugangsberechtigte Nutzer, auch am gemeinsamen Bildschirm oder bei Aufarbeitung fremder Gespräche.
- Bestehende Daten kompatibel migrieren, Audioquellen und menschliche Korrekturen erhalten; Board-Zugangsschutz bleibt bestehen.
- AP11/AP14 auf verbleibende Geräte- und Präsenzanforderungen prüfen, keine zusätzlichen Zustimmungsmechanismen einführen.

Reihenfolge: AP04/AP05 zuerst, danach AP13/AP18 als zusammenhängender Umbau, anschließend verbleibende A-Abnahmen und praktische Erprobung nach Bedarf. Keine Umnummerierung.

## Pflege

AP-Nummern dienen der Orientierung, nicht als starre Abfolge. Status anhand tatsächlicher Implementierung und Tests aktualisieren. Umfang nach realer Nutzung entscheiden. Code, Variablennamen und technische Kommentare auf Englisch.
