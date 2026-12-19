# Prototype Sprint – Live Dialogue Reconstruction

## Ziel und Abgrenzung

Twine bleibt kurzfristig lokal nutzbar und dient perspektivisch als Conversation-Frontend für NEMA. Keine generische Agentenruntime, Provider-Abstraktion, komplexe Jobverwaltung oder vorgezogene NEMA-Migration. Audiopsy bleibt eigenständig. Praktische Experimente haben Vorrang vor endgültiger Architektur.

Transkription ist kontinuierlich: Audiopsy liefert finalisierte Wörter; Ollama schlägt Sprecher, Segmentierung und konservative Textkorrektur vor. Die Transcription Card ist ein Eingangspuffer, aus dem bestätigte normale Karten hervorgehen. Aufnahme und Review laufen unabhängig. Buddy bleibt ein separater manueller Analyseprozess über den vorhandenen Exchange V2; bisherige Transkriptrekonstruktion bleibt als Rückfalloption erhalten. Keine automatische externe KI-Übertragung.

## AP00 – Checkpoint

Remote-Basis: 9d1ac71275bb7c44ccefa954ecf1773fe600dd62 (main). README, Architektur, server/buddy.js, client/js/27-buddy.js und package.json geprüft. Vorhanden: Audiopsy-Dateiimport, kompakter Exchange V2, Delta-Import, Vorschau, Undo, Änderungsschutz, Textabgleich für Kartenzeiten. Wiederverwenden. Lokale 47 grüne Tests laut Agentenbericht, nicht unabhängig ausgeführt; CI 50469758166 und Docker 50469758177 zum Prüfzeitpunkt in Arbeit. Lokaler Worktree muss vor Weiterarbeit geprüft werden.

## Arbeitspakete (vereinbarte Reihenfolge)

| AP | Aufgabe | Abnahme |
|---|---|---|
| 01 | Live Audio & Transcription: Smartphone-Mikrofon, serverseitiger Audiopsy-WebSocket, Partial/Final, lokale Audio- und Wortdatenspeicherung, sauberer Abschluss | Echtes Gespräch erscheint live als Rohtranskript |
| 02 | Ollama Reconstruction: installierte Modelle, einfacher serverseitiger Client, Prompt, begrenzter Kontext, strukturierte Ausgabe mit Quellwortintervallen | Ein vorhandener Transkriptausschnitt ergibt plausible validierte Beiträge |
| 03 | Transcript Replay: kleines Entwicklungsskript, vorhandene Audiopsy-Wörter zeitgesteuert oder beschleunigt in denselben Verarbeitungspfad einspeisen | Reproduzierbare Experimente ohne Mikrofon oder erneute Whisper-Ausführung |
| 04 | Transcription Buffer: Rohtext, Verarbeitung und vorläufige Beiträge darstellen; begrenzte Revision | Laufend neue Vorschläge ohne doppelte oder verlorene Wörter |
| 05 | Human Review & Card Promotion: initiale Sprecherzuordnung, Wechsel, Textkorrektur, Split/Merge, Einzel-/Sammelbestätigung | Bestätigte Beiträge werden normale Karten mit stabiler Reihenfolge und Quellenreferenzen, ohne Aufnahmeunterbrechung |
| 06 | Audio Source & Playback: Originalaudio per Wortintervall mit 500 ms Puffer abspielen; Überlappungen zulassen | Einzelne Beiträge nachhörbar; vollständige Aufnahme bleibt erhalten |
| 07 | Experiment Controls: Modell, Prompt, Intervall, Mindestwortmenge, Kontext, Temperature, revidierbarer Bereich; Laufzeit, Tokens, Fehler | Experimente ohne Codeänderungen |
| 08 | Practical Evaluation: vorhandene Transkripte, echtes Smartphone über Tunnel, Buddy Exchange | Qualität, Korrekturaufwand, Latenz und Whisper/Ollama-Ressourcenkonkurrenz praktisch beurteilt |

AP02 vor AP03. AP01 und AP02 können unabhängig entwickelt werden.

## Minimaler Datenvertrag

Input: participants (a/b), vorherige rekonstruierte Beiträge (speaker, text), neue finalisierte Wörter als [index, word, start, end, probability]. Output: contributions mit speaker (a/b/null), text, wordStart, wordEnd; pendingFromWord für offenen Rest. Wortgrenzen inklusiv, null bei unbekanntem Sprecher im Buffer. Twine validiert Bereiche, Reihenfolge und Abdeckung und berechnet Audiozeiten selbst. Keine Modell-generierten Board-IDs oder Zustimmungen.

Maximal ein laufender Ollama-Aufruf; neue Wörter sammeln. Veraltete Ergebnisse dürfen menschliche Korrekturen und Bestätigungen nicht überschreiben. Rohdaten erhalten, Fehler sichtbar machen, offene Wörter beim Aufnahmeabschluss nicht verlieren. Transkriptionsbestätigung ist unabhängig von inhaltlicher Zustimmung. Unzugeordnete Beiträge vor Promotion klären, solange normale Karten a/b erfordern.

## Experimentelle Startwerte

3–4B quantisiertes installiertes Modell, 15 s Intervall, mindestens 15 neue Wörter, 120 s vorheriger Kontext, 3 revidierbare Beiträge, Temperature 0; Sprechpausen bevorzugen. Werte sind Hypothesen, keine optimierten Vorgaben. Prompt separat editierbar. Semantische Sprecherzuordnung ist keine akustische Diarisierung.

## Nicht Bestandteil dieses Sprints

Physische Audiosegmentierung und Löschung des Originals, komplexes Rundenmanagement, Benchmark-Plattform, automatisierte Claude/Codex-Anbindung, Interaction Timeline, Timer, Erkenntnisobjekte, Konsolidierung und NEMA-Integration. Bestehende Buddy-Schutzregeln erhalten. Keine unnötigen Refactorings.

## Vorgehen

Vor Beginn lokalen Worktree und Remote synchronisieren, vorhandene Implementierungen wiederverwenden. Kleine kohärente Commits, vorhandene Tests plus gezielte Regressionstests. Code und technische Kommentare auf Englisch. Bei Abweichungen dokumentieren. Ziel ist ein praktisch erprobbarer Prototyp, nicht die endgültige Architektur.
