#!/usr/bin/env bash
# Stop a running Twine server (from `make start`) or server + tunnel (from `make share`).
# Env: PORT (default 8787)
PORT="${PORT:-8787}"

command -v lsof >/dev/null || { echo "lsof is not installed" >&2; exit 1; }
pid="$(lsof -t -iTCP:"$PORT" -sTCP:LISTEN 2>/dev/null | head -1)"
if [ -z "$pid" ]; then
  echo "Twine läuft nicht (Port $PORT ist frei)."
  exit 0
fi
case "$(ps -o args= -p "$pid")" in
  *server/index.js*) ;;
  *) echo "Port $PORT gehört nicht zu Twine: $(ps -o args= -p "$pid")" >&2; exit 1 ;;
esac

# started by share.sh? then stop that, so it takes the tunnel down too
parent="$(ps -o ppid= -p "$pid" | tr -d ' ')"
if ps -o args= -p "$parent" 2>/dev/null | grep -q 'scripts/share.sh'; then
  target="$parent" what="Server und Tunnel"
else
  target="$pid" what="Server"
fi

kill -TERM "$target"   # the server saves its data before exiting
for _ in $(seq 1 50); do
  kill -0 "$target" 2>/dev/null || { echo "$what gestoppt."; exit 0; }
  sleep 0.2
done
echo "$what reagiert nicht auf SIGTERM (PID $target)." >&2
exit 1
