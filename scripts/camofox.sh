#!/usr/bin/env bash
# Start the camofox-browser REST server that the camofox-browser MCP tools (.mcp.json) talk to.
#   pnpm camofox
# Installs @askjo/camofox-browser once into ~/.cache/rialfi-camofox (outside the workspace, so Vercel builds
# never pull it) and the Camoufox browser (~300MB) into ~/.cache/camoufox.
set -euo pipefail
VERSION="1.19.0"
DIR="${CAMOFOX_HOME:-${XDG_CACHE_HOME:-$HOME/.cache}/rialfi-camofox}"
PKG="$DIR/node_modules/@askjo/camofox-browser"
unset PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD # would skip the browser download

# playwright-core is pinned to the version in camofox-browser's own lockfile: the published package allows
# ^1.58, and newer releases speak a protocol this Camoufox build rejects (Browser.setDownloadOptions).
PLAYWRIGHT_CORE="1.62.1"
installed() { node -p "try{require('$1/package.json').version}catch{''}" 2>/dev/null; }
if [ "$(installed "$PKG")" != "$VERSION" ] || [ "$(installed "$DIR/node_modules/playwright-core")" != "$PLAYWRIGHT_CORE" ]; then
  echo "Installing camofox-browser $VERSION into $DIR"
  mkdir -p "$DIR"
  cat >"$DIR/package.json" <<JSON
{ "private": true, "dependencies": { "@askjo/camofox-browser": "$VERSION" }, "overrides": { "playwright-core": "$PLAYWRIGHT_CORE" } }
JSON
  npm install --prefix "$DIR" --no-audit --no-fund --loglevel=error
fi
if [ ! -f "${XDG_CACHE_HOME:-$HOME/.cache}/camoufox/version.json" ]; then
  echo "Downloading the Camoufox browser (~300MB, first run only)"
  (cd "$PKG" && node lib/camoufox-download.js)
fi

export CAMOFOX_PORT="${CAMOFOX_PORT:-9377}"
export CAMOFOX_BIND_HOST="${CAMOFOX_BIND_HOST:-127.0.0.1}"                   # local only, not the whole network
export CAMOFOX_CRASH_REPORT_ENABLED="${CAMOFOX_CRASH_REPORT_ENABLED:-false}" # no crash telemetry to askjo.ai
cd "$PKG"
exec node server.js
