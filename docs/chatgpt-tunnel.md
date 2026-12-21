# ChatGPT über den OpenAI-Tunnel verbinden

ChatGPT erreicht das `/mcp` des laufenden Twine über einen [OpenAI Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels). Ein Programm auf diesem Rechner, `tunnel-client`, fragt bei OpenAI nach Arbeit und reicht sie an `127.0.0.1` weiter. Es gibt keine öffentliche Adresse und keine Portfreigabe.

**Was dabei nach außen geht:** ChatGPT liest die Gesprächstexte der freigegebenen Boards, und OpenAI verarbeitet sie. Andere Boards, Audio, Stimmprofile und Rohtranskripte bekommt es nicht.

## Einrichten

1. Tunnel in den [Platform-Einstellungen](https://platform.openai.com/settings/organization/tunnels) anlegen und dem eigenen ChatGPT-Workspace zuordnen. Einen Runtime-Schlüssel mit „Tunnels Read + Use“ erstellen.
2. `openai_tunnel/.env.example` nach `openai_tunnel/.env` kopieren und beides eintragen.
3. `make tunnel-install` lädt den Client für dieses System.
4. In [ChatGPT unter Plugins](https://chatgpt.com/plugins) einen eigenen MCP-Server hinzufügen, Verbindung **Tunnel**, ohne Anmeldung. Dafür muss der Tunnel laufen.

## Bedienen

| Befehl | Wirkung |
|---|---|
| `make tunnel-start` | startet Twine, falls es nicht läuft, wartet auf `/mcp`, gibt das im Browser offene Board frei und verbindet den Tunnel |
| `make tunnel-start` noch einmal | startet nichts doppelt, gibt ein weiteres offenes Board frei |
| `make tunnel-start BOARD='http://127.0.0.1:8787/?b=…'` | ein bestimmtes Board, es muss nicht offen sein |
| `make tunnel-status` | Twine, MCP, Tunnel, freigegebene Boards. Fehlercode 1, wenn etwas fehlt |
| `make tunnel-logs` | Protokoll des Clients, ohne Zugangsdaten |
| `make tunnel-stop` | stoppt den Tunnel und widerruft den Zugang. Twine stoppt nur, wenn der Tunnel es gestartet hat |
| `make tunnel-install` | installiert oder aktualisiert den Client; `TUNNEL_CLIENT_VERSION=v0.0.23` wählt eine Version |

`make start MCP=1` startet Twine und diesen Tunnel zusammen in einer Konsole, `make start MCP=1 WEB=1` dazu eine öffentliche Adresse für Browser über Cloudflare. Strg+C beendet alles und widerruft den Zugang von ChatGPT. Beides lässt sich in der `.env` dauerhaft einschalten (`MCP=1`, `WEB=1`), `make start WEB=0` übergeht das einmalig. Die beiden Tunnel sind unabhängig: Fällt einer aus, laufen Twine und der andere weiter.

`make start` und `make buddy` brauchen den Tunnel nicht. Startet Twine neu, läuft der Tunnel weiter und der Zugang gilt weiter. Hat sich dabei der Port geändert, einmal `make tunnel-start`.

„Verbunden“ heißt: Der Client läuft, erreicht `/mcp` und hat mindestens einmal erfolgreich bei OpenAI nachgefragt.

## Zugang und Rechte

- Jeder Tunnel bekommt einen eigenen Schlüssel für die gewählten Boards, sichtbar im Buddy-Bereich unter **Zugänge** als „ChatGPT“ und dort jederzeit zu widerrufen. War die direkte Verbindung vorher aus, ist sie nach `make tunnel-stop` wieder aus.
- Was ChatGPT darf, bestimmt der Modus des Boards: lesen, vorschlagen (Vorgabe) oder direkt eintragen.
- Der Client schickt den Schlüssel als festen Header mit. **Wer das Plugin in ChatGPT benutzen darf, hat deshalb diesen Zugang.** Teile es nicht im Workspace, solange das nicht gewollt ist.
- Schlüssel und Zugangsdaten stehen nie in der Befehlszeile oder in der Ausgabe. Der Zustand liegt im privaten Laufzeitverzeichnis (`$XDG_RUNTIME_DIR/twine-tunnel`), das Protokoll in `~/.local/state/twine-tunnel`.

## Tools in ChatGPT aktualisieren

ChatGPT merkt sich die Tools eines Plugins. Nach einer Änderung an Namen, Beschreibungen oder Schemas:

1. Tunnel laufen lassen.
2. In [ChatGPT unter Plugins](https://chatgpt.com/plugins) die Verbindung öffnen und **Refresh** wählen.
3. Prüfen, dass `get_board_info` in der Liste steht, dann einen **neuen Chat** beginnen.

Das ist auch nötig, wenn der Modus eines Boards wechselt: „Direkt eintragen“ bringt drei weitere Tools, „Nur lesen“ nimmt eines weg. Quellen: [OpenAI, Plugin verbinden](https://developers.openai.com/plugins/deploy/connect-chatgpt), [OpenAI-Hilfe](https://help.openai.com/en/articles/12584461-developer-mode-and-mcp-apps-in-chatgpt).

## Andere und weitere Tunnel

- Tunnel ersetzen: Werte in `openai_tunnel/.env` ändern, dann `make tunnel-start`.
- Zweiter Tunnel: Zugangsdaten nach `openai_tunnel/.env.<name>`, dann `make tunnel-start TUNNEL=<name>`. Alle Befehle kennen `TUNNEL`.
- Liegt der Ordner woanders, etwa bei mehreren Worktrees: `TUNNEL_DIR=<Pfad>` in der `.env` von Twine.

## Wenn es klemmt

- **„nicht bereit“:** Die letzten Zeilen des Protokolls stehen in der Meldung. Meist sind es Schlüssel oder Tunnel-ID.
- **ChatGPT zeigt noch `echo` und `uppercase`:** Tools aktualisieren, siehe oben.
- **`invalid_token` oder 401:** Der Zugang wurde in Twine widerrufen. `make tunnel-start` legt einen neuen an.
- **Tunnel fehlt in ChatGPT:** Er muss dem ChatGPT-Workspace zugeordnet sein, nicht nur der Platform-Organisation.
