#!/bin/sh
set -e

cd "$(dirname "$0")" || exit 1

port="${1:-${PORT:-8080}}"
url="http://localhost:$port/"

if command -v python3 >/dev/null 2>&1; then
	python=python3
elif command -v python >/dev/null 2>&1; then
	python=python
else
	echo "Python 3 is required to run the game." >&2
	exit 1
fi

(
	sleep 1
	if command -v xdg-open >/dev/null 2>&1; then
		xdg-open "$url" >/dev/null 2>&1 &
	elif [ "$(uname)" = "Darwin" ] && command -v open >/dev/null 2>&1; then
		open "$url" >/dev/null 2>&1
	fi
) &

echo "Game running at $url"
echo "Press Ctrl+C to stop the server"
exec "$python" -m http.server "$port" --bind 127.0.0.1
