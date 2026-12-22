# Buddy direkt verbinden

Ein KI-Client kann Twine über das Model Context Protocol (MCP) selbst lesen und Vorschläge eintragen, ohne Kopieren und Einfügen. Die Verbindung ist freiwillig, ab Werk aus und gilt je Board. Der Weg über die Zwischenablage funktioniert unabhängig davon weiter.

**Was dabei nach außen geht:** Der verbundene Client liest die Gesprächstexte des freigegebenen Boards und schickt sie an seinen Anbieter. Audio, Stimmprofile, Rohtranskripte und andere Boards bekommt er nicht.

## Auf diesem Rechner: `make buddy`

```sh
make buddy                                   # Claude Code, sonst Codex
make buddy AGENT=codex
make buddy BOARD='http://127.0.0.1:8787/?b=…' # ein bestimmtes Board
```

Der Befehl nimmt das laufende Twine oder startet eines, solange der Chat offen ist. Er verbindet sich mit dem Board, das im Browser offen ist; sind es mehrere, fragt er nach. Schlüssel und Einrichtung sind nicht nötig. Claude bekommt dabei nur die Werkzeuge von Twine, keine Dateien und keine Shell. Codex behält seine eigenen, im Modus „nur lesen“.

- Der Zugang gilt für dieses eine Board, steht dort unter **Zugänge** als „Konsole“ und endet mit dem Chat, spätestens nach 24 Stunden. War die direkte Verbindung vorher aus, ist sie danach wieder aus.
- Was Buddy darf, bestimmt der Modus des Boards, ab Werk „Vorschlagen“.
- Der Server legt dafür `local.json` in das Datenverzeichnis, lesbar nur für den eigenen Nutzer, mit einem Schlüssel, der bei jedem Start neu ist. Anfragen über einen Tunnel oder Proxy und von Webseiten werden abgelehnt.

## Einschalten

Für andere Clients:

1. Im Board das grüne Dock öffnen, **Buddy-Bereich**, Reiter mit dem Stecker.
2. **Direkte Verbindung** einschalten.
3. Festlegen, was Buddy darf:

| Modus | Bedeutung |
|---|---|
| Nur lesen | Board, Einträge und Statistik lesen, etwas auf dem Board zeigen |
| Vorschlagen (Vorgabe) | zusätzlich Änderungen vorschlagen. Ihr entscheidet einzeln |
| Direkt eintragen | eigene Metaobjekte, Themen, Verknüpfungen und Markierungen gelten sofort. Was Beiträge oder Einträge von Menschen ändert, ausblendet, zusammenführt oder löscht, bleibt ein Vorschlag. Jeder Schritt lässt sich zurücknehmen |

4. Einen Zugang anlegen:
   - **Kopplungscode** für Clients, die sich im Browser anmelden (OAuth). Er gilt zehn Minuten und einmal. Ist derselbe Browser schon mit dem Board verbunden, ist er nicht nötig.
   - **Schlüssel** für Clients mit festem Bearer-Token. Er wird nur einmal gezeigt.

Die Adresse des Endpunkts steht im selben Reiter: `<Adresse von Twine>/mcp`.

Ein Schlüssel bekommt Schreibrecht, wenn der Modus beim Anlegen nicht „Nur lesen“ war. Es gilt immer das Kleinere von Zugang und Modus; auf „Nur lesen“ umzustellen wirkt sofort für alle.

## Clients

Stand der Angaben: Dezember 2026.

**Claude Code** (geprüft mit 2.1.19)

```sh
claude mcp add --transport http twine http://127.0.0.1:8787/mcp --header "Authorization: Bearer $TWINE_TOKEN"
claude mcp list
```

**Codex** (geprüft mit 0.172.0), in `~/.codex/config.toml`:

```toml
[mcp_servers.twine]
url = "http://127.0.0.1:8787/mcp"
bearer_token_env_var = "TWINE_TOKEN"
```

Ohne Schlüssel meldet `codex mcp login twine` sich über den Browser an.

**Claude (Web, Desktop, Mobil):** Einstellungen → Connectors → eigenen Connector mit der öffentlichen Adresse hinzufügen, dann im Browser zustimmen. Die Anfragen kommen von Anthropics Servern, deshalb braucht es eine öffentliche HTTPS-Adresse. In der kostenlosen Fassung ist ein eigener Connector möglich, in Team und Enterprise legt ihn eine verantwortliche Person an.

**ChatGPT:** Eigene MCP-Server gibt es laut [OpenAI](https://help.openai.com/en/articles/12584461) nur in Business, Enterprise und Edu, nur im Web und nicht auf Mobilgeräten. Feste Schlüssel nimmt ChatGPT nicht an, es braucht die Anmeldung über OAuth und eine öffentliche HTTPS-Adresse. Twine bietet den nötigen Ablauf (Registrierung, PKCE, Erneuerung), **mit ChatGPT selbst ist er nicht geprüft**. Ohne öffentliche Adresse geht es über den [OpenAI-Tunnel](chatgpt-tunnel.md) mit `make tunnel-start`. Eine Automatisierung des Browsers ist bewusst kein Ersatz.

**Andere Clients:** Streamable HTTP, Protokoll `2026-07-28` (zustandslos) und die älteren Versionen mit `initialize`. Nur `POST`, Antworten als JSON.

## Von außen erreichbar

`make start WEB=1` (oder `make share`) startet Twine mit einem Cloudflare-Tunnel, mit `MCP=1` dazu den [OpenAI-Tunnel](chatgpt-tunnel.md); die Adresse für den Client ist `https://….trycloudflare.com/mcp`. Sie ändert sich bei jedem Start. Bei einer festen eigenen Domain setze `TWINE_URL=https://twine.example.org`, damit Links und Anmeldung diese Adresse nennen.

Auch mit Tunnel gilt:

- Ohne eingeschaltete Verbindung antwortet `/mcp` mit 404. Es gibt keinen offenen Export.
- Ein Zugang öffnet nur die Boards, die jemand bei der Zustimmung ausgewählt hat.
- Tokens stehen nur als Hash auf der Platte (`<board>.access.json`), nie in Exporten, Prompts, Links oder Logs.
- Anfragen sind begrenzt: 120 je Minute und Zugang, falsche Tokens 30 je Viertelstunde und Adresse.

## Zurückziehen

Im selben Reiter neben dem Zugang auf **×**: Er gilt ab sofort nicht mehr. Die Verbindung auszuschalten sperrt alle. Was Buddy eingetragen hat, steht unter **Letzte Schritte** und lässt sich dort zurücknehmen; inzwischen von Hand Bearbeitetes bleibt.

## Werkzeuge

| Werkzeug | braucht | Zweck |
|---|---|---|
| `get_board_info` | lesen | Boards, Modus, Größe, Linkvorlage |
| `get_board_overview` | lesen | Abschnitte, Themen, Analysen, Fragen ohne Antwort, letzte Karten; mit `after` nur, was seit einer Kartennummer dazukam (nach Nummer sortiert, ggf. `nextAfter`) |
| `get_board_context` | lesen | offene Fenster, dortige Auswahl und Szene, Aufnahme, offene Vorschläge |
| `search_cards` | lesen | Karten nach Text, Person, Art, Markierung oder Bereich |
| `get_board_exchange` | lesen | aktueller Stand, ganz oder nur `refs`; lange Boards in Teilen zu 120 Karten |
| `get_objects` | lesen | einzelne Einträge nachladen |
| `get_changes_since` | lesen | nummerierte Einträge mit einem früheren Exchange vergleichen, ohne Inhalte zu übertragen |
| `get_buddy_settings` | lesen | Einstellungen, mit `guide` Arbeitsweise und Aufbau der Änderungen |
| `get_board_statistics` | lesen | gezählte Wörter und Redezeiten |
| `preview_changes` | lesen | Änderungen prüfen, ohne zu schreiben |
| `get_pending_changes` | lesen | Stand der eigenen Vorschläge mit vergebenen Nummern, mit `drafts` auch die Entwürfe aus Aufnahmen (mit `draftTotal`, `draftLimit`, `draftOffset` und ggf. `nextDraftOffset`) |
| `execute_actions` | lesen | etwas auf dem Board zeigen, Szene weiterschalten, Originalaudio abspielen |
| `present_scene` | lesen | eine ganze Antwort auf dem Board zeigen, ohne etwas zu speichern |
| `submit_changes` | vorschlagen | Vorschläge einreichen |
| `apply_changes` | direkt | eigene Ergänzungen sofort übernehmen, den Rest als Vorschlag anlegen |
| `undo_changes` | direkt | eigene Übernahme zurücknehmen |
| `update_buddy_settings` | direkt | Buddy-Einstellungen ändern (nicht Modus und Rechte) |

Das Format der Änderungen ist dasselbe wie beim Einfügen, siehe [buddy-exchange.md](buddy-exchange.md). Die Antwort trennt `applied`, `pending`, `conflicts` (jemand war schneller), `skipped` (nicht Teil des Exports) und `rejected` (nicht möglich). Dieselbe Einreichung noch einmal erzeugt nichts doppelt; nach einem Abbruch darf der Client sie also wiederholen.

**Wer sieht, was Buddy zeigt?** `execute_actions` geht an alle offenen Fenster des Boards. Die Ansicht bewegt sich nur dort, wo **Auf diesem Gerät mitgehen** eingeschaltet ist; alle anderen bekommen einen Hinweis mit **Ansehen**. Die Antwort nennt `shownTo` und `following` und je Fenster unter `clients`, was geschah: `shown`, `partial` (ein Ziel fehlt dort), `offered` (nur der Hinweis), `blocked` (der Browser spielt ohne Klick nichts ab, dort steht jetzt ein Knopf), `background` (gezeigt, aber der Tab ist verdeckt), `failed` oder `unknown` (keine Antwort innerhalb von 1,5 Sekunden).

**Was sieht Buddy von selbst?** Übersicht und Suche lassen weg, was auch ein Export weglässt: Ausgeblendetes und Abschnitte der abgewählten Arten. Sie nennen nur, wie viel fehlt. Explizit benannte Karten und Bereiche (auch `within` bei der Suche) sind eine gezielte Abfrage, genauso wie `get_objects`. Was jemand ausgewählt hat, erfährt Buddy nur von Fenstern, die mitgehen.

**Was darf „direkt eintragen“?** Buddys eigene Metaobjekte, Analysen, Themen und Verknüpfungen stehen sofort da und lassen sich zurücknehmen. Alles, was eine Karte oder einen Eintrag eines Menschen ändert, löscht, ausblendet oder zusammenführt, bleibt auch dann ein Vorschlag.

## Folgefragen und lange Aufnahmen

- `get_changes_since {"exchangeId":"x-…"}` liefert die Nummern neuer (`added`), geänderter (`changed`), aus dem Gespräch entfernter (`removed`) und nicht mehr im regulären Export enthaltener (`omitted`) Einträge. `notReadBefore` heißt, dass sie schon existierten, aber im früheren Export nicht enthalten waren (auch bei einem Teilexport); daraus folgt keine Änderung. Es werden nur nummerierte Einträge verglichen, keine Entwürfe, Inline-Textmarken, automatisch abgeleiteten Zeitangaben oder bloßen Positionsänderungen von Notizen. Bei mehr als 100 Treffern mit `nextOffset` weiterblättern. Änderungen werden am Exchange-Stand gemessen; mit `get_objects` und derselben `exchangeId` bewusst nachgeladene Einträge aktualisieren diesen Stand. Ansonsten bleibt er unverändert. Ist der Exchange zu alt, einen neuen holen.
- Kartenbereiche in `refs` können auch als `K20 bis K31`, `K20 – K31` oder mehrere Bereiche hintereinander geschrieben werden. Einen paginierten Export innerhalb von 15 Minuten mit dem erhaltenen `nextCursor` fortsetzen. Nach Ablauf neu exportieren.
- `get_pending_changes {"drafts":true,"draftLimit":25}` liefert noch nicht bestätigte Aufnahme-Entwürfe, jeweils mit einer internen ID (keine Kartennummer). Mit `nextDraftOffset` können weitere Entwürfe gelesen werden. Die Liste ist live und kann sich beim Bestätigen ändern. `textTruncated` weist auf abgeschnittenen Text hin. Die Korrektur oder Bestätigung der Entwürfe erfolgt weiterhin durch Menschen auf dem Board.

## Szenen

`present_scene` nimmt eine oder mehrere Stationen. Jede nennt Karten oder andere Einträge (`refs`) und dazu, was nur für den Moment gilt: markierte Wörter (`marks`), Notizen (`notes`), Verbindungen mit Gewicht 1 bis 3 (`links`). `others` legt fest, ob der Rest verschwindet oder blasser wird.

- Geprüft wird alles auf einmal. Fehlt ein Ziel oder kommt ein Zitat mehrfach vor, erscheint gar nichts und die Antwort nennt die Stelle.
- Am Board ändert sich nichts. Neue Karten kommen währenddessen weiter an, die Eingabe bleibt erreichbar.
- Menschen blättern mit der Leiste unten, Buddy mit `next`, `previous` und `reset`. Beenden (auch **Esc**) stellt Ausschnitt, Auswahl und Filter wieder her.
- Was bleiben soll, trägt Buddy danach als Metaobjekt ein oder schlägt es vor.

## Beispiel: ein vollständiger Durchgang

1. Mensch im Chat: „Schau dir K20 bis K31 an und schlag etwas zum Klären vor.“
2. `get_board_info` → `mode: "propose"`
3. `get_board_exchange {"refs":["K20-K31"]}` → `exchangeId`, Karten, `omitted`
4. `submit_changes` mit einer Klärungsfrage zu K24 → `proposal`, `pending: ["n1"]`
5. `execute_actions {"actions":[{"do":"focus","refs":["K24"]}]}`
6. In allen offenen Fenstern erscheint die Zahl am Dock; jemand übernimmt den Vorschlag.
7. `get_pending_changes` → `applied: ["n1"]`, `numbers: {"n1":"M7"}`. Ab jetzt spricht Buddy von M7.

## Wenn etwas nicht geht

| Beobachtung | Ursache |
|---|---|
| 404 auf `/mcp` | Auf keinem Board ist die Verbindung eingeschaltet, oder die Adresse stimmt nicht |
| 401 | Schlüssel falsch, widerrufen oder abgelaufen. Neu anlegen oder neu anmelden |
| 403 | Anfrage aus einer fremden Webseite |
| 429 | zu viele Anfragen oder Fehlversuche, später noch einmal |
| `not_allowed` | Der Modus oder der Zugang erlaubt das nicht |
| `unknown_exchange` | Der Stand ist zu alt (die letzten 20 gelten). Neu holen |
| Anmeldung nennt die falsche Adresse | `TWINE_URL` setzen, hinter einem Proxy auch `TWINE_TRUST_PROXY=1` |

Schnelltest ohne Client:

```sh
curl -s http://127.0.0.1:8787/mcp -H "Authorization: Bearer $TWINE_TOKEN" -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```
