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

qwen3.5:4b (Q4_K_M), `think: false`, `num_ctx: 8192`, `num_predict: 1024`, Temperature 0; 15 s Intervall, mindestens 15 neue Wörter, 120 s vorheriger Kontext, 3 revidierbare Beiträge; Sprechpausen bevorzugen. Die Werte sind ein lokaler Startpunkt, keine optimierten Vorgaben. Prompt separat editierbar. Semantische Sprecherzuordnung ist keine akustische Diarisierung.

Erste lokale AP02-Messung am 19.12.2026 mit identischem deutschen 120-Wort-Ausschnitt, `temperature: 0`, `num_ctx: 8192`, `num_predict: 1024` und deaktiviertem Thinking:

| Modell | Laufzeit | Ausgabe-Tokens (Tokens/s) | Beiträge / Sprecherwechsel | Struktur und Abdeckung |
|---|---:|---:|---:|---|
| qwen3.5:4b | 7,4 s | 533 (73,5) | 9 / 8 | Valide; 120/120 Wörter |
| qwen3.5:9b | 21,8 s | 415 (33,3) | 6 / 5 | Pending-Grenze ungültig; 119/120 Wörter |
| gemma4:12b | 58,1 s | 392 (20,4) | 8 / 7 | Pending-Grenze ungültig; 120 Wörter abgedeckt |
| llama3.2:3b | 14,0 s | 1.024 (102,7) | – | JSON bei Generationslimit abgeschnitten |

Ein 40-Wort-Ausschnitt mit qwen3.5:4b dauerte 4,1 s und war valide. Auf zwei weiteren 120-Wort-Ausschnitten war qwen3.5:4b einmal valide und einmal wegen `pendingFromWord` ungültig; ein zusätzlich präzisierter Prompt behob diesen Fehler nicht zuverlässig. Die präzisere Anweisung korrigierte den ungültigen Pending-Wert für qwen3.5:9b und gemma4:12b im ersten Ausschnitt. llama3.2:3b lieferte auch mit 2048 Ausgabetokens unvollständiges JSON.

Messumgebung: Ollama 0.40.2, RTX 3060 mit 12 GiB VRAM und Intel Core i9-13900K. Während der Requests wurden maximal etwa 9,0 GiB GPU-Speicher für 4b, 11,0 GiB für 9b, 11,5 GiB für Gemma und 8,2 GiB für Llama beobachtet. Ollama meldete 9b mit 19 % CPU / 81 % GPU; die anderen Modelle waren GPU-resident. Es handelt sich um Systemmessungen, nicht um isolierte Modellmessungen. Mangels verifizierter Referenz sind Sprecherlabels und Textkorrekturen keine Genauigkeitsmessung; alle Vorschläge bleiben menschlich zu prüfen.

Validierung des Integrationspatches: Rekonstruktionstests 6/6 bestanden. Gesamtsuite: 48 bestanden; vier Browser-Checks scheiterten mit `renderCard is not defined` beziehungsweise `renderSeat is not defined` (der Browser-Suite-Fehler wird zusätzlich vom Test-Runner gezählt). Betroffen sind „a new board asks for nothing and shows the owner“, „name changes arrive at the other person“, „the people open into a card with both of them, yourself last and editable“ sowie „import, rename, export and delete on the start page“. Diese Fehler wurden nicht geändert.

### Zusatzvergleich kleinerer Modelle (19.12.2026)

Gleiche Ausschnitte mit dem bestehenden JSON-Schema und den AP02-Prompts:

| Modell | 40 Wörter | 120 Wörter | Spitzen-GPU-Speicher (Systemmessung) |
|---|---|---|---:|
| qwen3.5:4b (Referenz) | 4,1 s; valide; 40/40 Wörter; lexikalischer Token-Recall/-Precision 97,5 % / 97,5 % | 7,4 s; valide; 120/120 Wörter; 96,7 % / 99,1 % | 9,0 GiB |
| granite4.2:3b Q4_K_M | Bei 3.072 Ausgabetokens parsebar, aber 42 Ein-Wort-Beiträge, 41 Sprecherwechsel und ungültige Quellintervalle; lexikalischer Token-Recall/-Precision 95,0 % / 90,5 % | JSON auch bei 3.072 Ausgabetokens abgeschnitten (32,6 s) | 7,8 GiB |

Die lexikalischen Werte sind nur ein case-/interpunktionsbereinigter Token-Abgleich mit der Quelle, keine semantische Genauigkeit. Granite benötigte bei 40 Wörtern 17,1 s und blieb strukturell unbrauchbar. Trotz etwas geringerem gemessenen Gesamtspeicher liefert es keine vergleichbare Rekonstruktion. Die native Ollama-Variante ist `granite4.2:3b` (Q4_K_M, 2,24 GB); Thinking war mit `options.think: false` deaktiviert.

Verfügbarkeit und Grenzen: `lfm3:1.7b` ist im Ollama-Registry vorhanden, verlangt aber Ollama >= 0.40.13; installiert ist 0.40.2. Ein offizielles Q4_K_M-GGUF ist unter [LiquidAI/LFM3-1.7B-GGUF](https://huggingface.co/LiquidAI/LFM3-1.7B-GGUF) verfügbar. Deshalb waren LFM3-CPU-Inferenz und LFM3-Gleichzeitigkeit mit Audiopsy in diesem Lauf nicht testbar. Das offizielle [IBM Granite 4.2 3B GGUF](https://huggingface.co/ibm-granite/granite-4.2-3b-GGUF) enthält ebenfalls Q4_K_M. Für K2 Horizon lieferte `k2-horizon:3.7b` keinen Ollama-Manifest; das optionale GGUF-Repository [IFM/K2-Horizon-3.7B-GGUF](https://huggingface.co/IFM/K2-Horizon-3.7B-GGUF) enthält eine Datei `K2-Horizon-4B-Q4_K_M.gguf` und wurde nicht getestet. Der optionale native `qwen3.5:2b`-Download wurde aus Zeitgründen abgebrochen, bevor das Modell vollständig verfügbar war.

Audiopsy war während der Granite-Requests mit `large-v3` auf CUDA geladen, meldete aber `active_sessions: 0`; dies misst keine gleichzeitige Whisper-Inferenz. Der GPU-Speicherwert ist die gesamte Systembelegung, kein isolierter Modellbedarf. Details und Rohantworten des Zusatzvergleichs liegen lokal unter `/tmp/twine-reconstruction-evaluation/additional-evaluation-report.json`. Kein getesteter zusätzlicher Kandidat erwies sich als gleichwertige, ressourcenschonendere Alternative zu qwen3.5:4b; LFM3 bleibt bis zu einer freigegebenen Ollama-Aktualisierung unbewertet.

## Nicht Bestandteil dieses Sprints

Physische Audiosegmentierung und Löschung des Originals, komplexes Rundenmanagement, Benchmark-Plattform, automatisierte Claude/Codex-Anbindung, Interaction Timeline, Timer, Erkenntnisobjekte, Konsolidierung und NEMA-Integration. Bestehende Buddy-Schutzregeln erhalten. Keine unnötigen Refactorings.

## Vorgehen

Vor Beginn lokalen Worktree und Remote synchronisieren, vorhandene Implementierungen wiederverwenden. Kleine kohärente Commits, vorhandene Tests plus gezielte Regressionstests. Code und technische Kommentare auf Englisch. Bei Abweichungen dokumentieren. Ziel ist ein praktisch erprobbarer Prototyp, nicht die endgültige Architektur.

## AP06 – Originalaudio und Wiedergabe

Bestätigte Karten mit Quellenreferenz können das Originalaudio über den authentifizierten Board-Endpunkt `GET /api/boards/:id/audio/:cardId` wiedergeben. Twine löst das inklusive Wortintervall anhand der gespeicherten Aufnahme auf, ergänzt jeweils 500 ms (begrenzt auf die tatsächliche PCM-Datei) und liefert Mono-PCM16 als WAV mit HTTP-Byte-Range-Unterstützung. Die Aufnahme bleibt unverändert; es werden keine Clip-Dateien erzeugt. Pro Board-Ansicht läuft höchstens eine Wiedergabe, die sich über dieselbe Schaltfläche stoppen lässt. JSON-Importe ohne Audio und nicht mehr vorhandene Aufnahmen liefern einen Fehler statt fremdes oder erfundenes Audio.

Lokaler Akzeptanztest: echte Smartphone-Aufnahme beenden, mindestens zwei benachbarte Beiträge bestätigen, beide Karten nacheinander abspielen und die Überlappung am Sprecherwechsel beurteilen. Wiedergabe durch erneuten Klick stoppen, Board verlassen und den Wiedergabestopp prüfen. Originalaufnahme vor/nach der Wiedergabe per Dateigröße oder Hash vergleichen. Ohne Audio importierte Beiträge dürfen nicht abgespielt werden. Der HTTP-Regressionstest deckt die Zuordnung, WAV-Header, Puffer, Range-Requests, Zugriffsgrenzen und fehlendes Audio mit temporären Daten ab.

## AP07 – Lokale Experimentkonfiguration

`examples/reconstruction-experiment.json` ist eine Vorlage. Ein eigenes JSON außerhalb des Repositorys verhindert versehentliche Commits lokaler Einstellungen. Mit `TWINE_EXPERIMENT_FILE=/path/to/experiment.json make start` (oder dem Eintrag in `.env`) gelten die Einstellungen für Live-Aufnahmen und manuelle Verarbeitung. Dieselbe Umgebungsvariable funktioniert in `scripts/reconstruct.js` und `scripts/replay-reconstruct.js`; deren explizites Modellargument hat weiterhin Vorrang. Ein eigener Prompt ist als JSON-Feld `prompt` oder über `OLLAMA_PROMPT_FILE` möglich. Keine Zugangsdaten in der Experimentdatei ablegen.

Die Konfiguration wird für eine Live-Aufnahme eingefroren und bei jedem manuellen Verarbeitungsschritt neu geladen. Das Intervall verzögert die Verarbeitung neuer finalisierter Wörter, während der Aufnahmeabschluss alle restlichen Batches unabhängig vom Intervall und Mindestwortzahl versucht. Beim Replay ist das Intervall auf die ursprüngliche Audiolaufzeit bezogen. Der manuelle Import bleibt append-only (Revisionstiefe 0), damit bestätigte Karten unverändert bleiben. Für Live/Replay kann `revisionTail` experimentell erhöht werden; Standard bleibt 0. Fehlerhafte Einstellungen werden abgelehnt.

Gespeichert werden die effektiven Einstellungen und Messwerte (Anfragen, Fehler, kumulierte Walltime, gemeldete Eingabe-/Ausgabetokens, letzte Anfrage) in der Transkriptionsdatei; beim Wechsel der Einstellungen bleiben vorherige Zusammenfassungen erhalten. Die Review-Anzeige zeigt die aktuellen Messwerte. Fehlende Tokenwerte werden nicht geschätzt; die Anzahl vollständiger Tokenberichte steht separat dabei. Replay schreibt Einstellungen und Messwerte in den JSONL-Stream. Die hier definierten Parameter sind Startwerte, keine Optimierungsempfehlung.

### Board-native transcription review (prototype usability correction)

The transcription input buffer is a timeline card, opened by the microphone in the toolbar or composer. The Buddy menu retains its exchange workflow. Opening an imported transcript starts continuous bounded reconstruction; pause/resume and coverage are shown in the card, with diagnostics collapsed. Unreviewed turns can be corrected, split at source word boundaries, merged with their adjacent turn, or promoted individually or in a visible batch. Original words and timestamps remain unchanged; human corrections are protected even during inference. A failed reconstruction pauses and offers an explicit raw-text draft rather than dropping words.

The default maximum batch is 40 words (overridable by the local experiment file). Requests use batch-local, zero-based indices, mapped to the original indices after strict validation. Invalid structured results have at most three attempts with bounded smaller batches; request metrics include failed attempts when reported by Ollama. This addresses structural reliability, not a measured improvement in semantic or speaker accuracy. Repeat the local five-transcript evaluation before claiming a quality improvement.

### Raw transcription first: microphone and audio file

The current prototype deliberately hides review and disables model inference for the new raw recording mode. The **Now Card itself** changes into the transcription view; the microphone starts live audio, the audio-file icon and drag-and-drop select a file. Both use the authenticated `/ws/recording` WebSocket with `mode: "raw"`, `source: "microphone" | "file"`. Audiopsy partials replace the provisional text and final words are persisted with their original timestamps and probabilities. Final text stays visible after reload; the legacy reconstruction/review API and already promoted cards are retained.

For files, the browser decodes its supported audio formats to 16 kHz audio, averages channels to mono, and transmits PCM16 chunks at 2× real time with bounded client buffering. The configured recording quota remains 512 MiB of PCM; a file must fit in browser memory during decoding. No claim is made about supported codecs beyond the browser's own decoder or the actual achievable accelerated throughput on a particular GPU. The prior single-transcription-per-board restriction remains; use a fresh board for each recording test. The complete PCM and final words remain local on the Twine server.
