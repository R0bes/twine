#!/usr/bin/env bash
# Start the server and a Cloudflare quick tunnel, print the public address, stop both on Ctrl+C.
# Env: PORT (default 8787), TWINE_DATA (default data), TWINE_ADMIN (optional)
cd "$(dirname "$0")/.." || exit 1

PORT="${PORT:-8787}"
DATA="${TWINE_DATA:-data}"
LOCAL="http://127.0.0.1:$PORT"
health(){ [ "$(curl -s -m "${2:-2}" "$1/health")" = ok ]; }

command -v cloudflared >/dev/null || { echo "cloudflared is not installed" >&2; exit 1; }
if health "$LOCAL"; then
  echo "Port $PORT is already in use - is Twine already running?" >&2
  exit 1
fi

log="$(mktemp)"
server="" tunnel="" stopping=""
cleanup(){
  for p in $tunnel $server; do kill "$p" 2>/dev/null; done   # SIGTERM: the server saves before exiting
  wait 2>/dev/null
  rm -f "$log"
  echo "Server und Tunnel gestoppt."
}
trap cleanup EXIT
trap 'stopping=1' INT TERM

# Both children get their own session, so Ctrl+C reaches only this script,
# which then stops them in order (instead of everything dying at once).
# The tunnel is a reverse proxy: without TWINE_TRUST_PROXY every visitor would share one address.
PORT="$PORT" HOST=127.0.0.1 TWINE_DATA="$DATA" TWINE_TRUST_PROXY=1 setsid node server/index.js >/dev/null &
server=$!
for _ in $(seq 1 50); do health "$LOCAL" 1 && break; sleep 0.2; done
health "$LOCAL" 1 || { echo "Server did not start" >&2; exit 1; }

setsid cloudflared tunnel --grace-period 1s --url "$LOCAL" >"$log" 2>&1 &
tunnel=$!
echo "Tunnel wird aufgebaut ..."
url=""
for _ in $(seq 1 60); do
  [ -n "$stopping" ] && exit 0
  url="$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' "$log" | head -1)"
  [ -n "$url" ] && break
  kill -0 "$tunnel" 2>/dev/null || { cat "$log" >&2; exit 1; }
  sleep 0.5
done
[ -n "$url" ] || { echo "No tunnel URL from cloudflared:" >&2; cat "$log" >&2; exit 1; }

# a new trycloudflare host can take a few seconds until it resolves
reachable=""
for _ in $(seq 1 30); do
  [ -n "$stopping" ] && exit 0
  health "$url" 5 && { reachable=1; break; }
  kill -0 "$tunnel" 2>/dev/null || { echo "Der Tunnel ist beim Aufbau beendet:" >&2; cat "$log" >&2; exit 1; }
  sleep 2
done
[ -n "$stopping" ] && exit 0

echo
if [ -z "$reachable" ]; then
  echo "  ACHTUNG: Die Adresse ist von hier aus (noch) nicht erreichbar."
  echo "  Oft legt Cloudflare den DNS-Eintrag zu spät oder gar nicht an."
  echo "  Erst testen, bevor du sie verschickst, oder Strg+C und nochmal versuchen."
  echo
fi
echo "  öffentlich:  $url"
echo "  lokal:       $LOCAL"
if [ -n "${TWINE_ADMIN:-}" ] && [ "${#TWINE_ADMIN}" -lt 16 ]; then
  echo
  echo "  ACHTUNG: TWINE_ADMIN ist kurz, und die Seite ist jetzt öffentlich."
fi
echo
echo "Beenden mit Strg+C."

wait -n "$server" "$tunnel"
[ -n "$stopping" ] && exit 0
if kill -0 "$server" 2>/dev/null; then echo "Der Tunnel ist unerwartet beendet." >&2
else echo "Der Server ist unerwartet beendet." >&2; fi
exit 1
