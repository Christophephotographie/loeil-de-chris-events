#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

suite=$(mktemp -d)
server=
cleanup() {
  if [[ -n "$server" ]]; then
    kill "$server" 2>/dev/null || true
    wait "$server" 2>/dev/null || true
  fi
  rm -rf "$suite"
}
trap cleanup EXIT

npm install --cache "$suite/npm-cache" --prefix "$suite" --no-audit --no-fund --ignore-scripts playwright-core@1.60.0
export NODE_PATH="$suite/node_modules"
export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$suite/browsers}"
if [[ -z "${CHROME_BIN:-}" ]]; then
  node "$suite/node_modules/playwright-core/cli.js" install chromium --only-shell
fi
export V10_SDK_JS="$suite/supabase.js" V10_QR_JS="$suite/qrcode.js"
curl -fsSL --retry 2 --max-time 60 -o "$V10_SDK_JS" https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.89.0/dist/umd/supabase.min.js
curl -fsSL --retry 2 --max-time 60 -o "$V10_QR_JS" https://cdn.jsdelivr.net/npm/qrcodejs@1.0.0/qrcode.min.js

python3 - "$suite/port" >"$suite/server.log" 2>&1 <<'PY_SERVER' &
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
import sys

with ThreadingHTTPServer(("127.0.0.1", 0), SimpleHTTPRequestHandler) as server:
    Path(sys.argv[1]).write_text(str(server.server_port))
    server.serve_forever()
PY_SERVER
server=$!
for ((attempt=0; attempt<50; attempt++)); do
  if [[ -s "$suite/port" ]] || ! kill -0 "$server" 2>/dev/null; then break; fi
  sleep 0.1
done
if [[ ! -s "$suite/port" ]]; then
  cat "$suite/server.log" >&2
  exit 1
fi
export V10_TEST_ORIGIN="http://127.0.0.1:$(cat "$suite/port")"
node tests/v10-events.cjs
node tests/v10-code-layout.cjs
node tests/v10-pwa.cjs
node tests/v10-chrome.cjs
node tests/v10-retouch-tones.cjs
if [[ "${V10_TEST_WEBKIT:-0}" == 1 ]]; then
  if [[ "${V10_WEBKIT_INSTALL_DEPS:-0}" == 1 ]]; then
    node "$suite/node_modules/playwright-core/cli.js" install --with-deps webkit
  else
    node "$suite/node_modules/playwright-core/cli.js" install webkit
  fi
  V10_BROWSER=webkit node tests/v10-code-layout.cjs
  V10_BROWSER=webkit node tests/v10-events.cjs
fi
