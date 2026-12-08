#!/bin/sh
# Imports every secret into the Worker from a local file, without ever printing a value.   Run:  ./sync-keys.sh
# .keys.env (never committed, see .gitignore), one NAME=value per line:
#   GROQ_KEYS=gsk_a,gsk_b
#   GIPHY_KEY=xxxx
#   VT_KEY=xxxx
# Needs a Cloudflare login on this machine (npx wrangler login, or CLOUDFLARE_API_TOKEN set).
set -e
cd "$(dirname "$0")/scan-worker"
[ -f ../.keys.env ] || { echo "Missing .keys.env (see the comments in this script)"; exit 1; }
npx wrangler secret bulk ../.keys.env >/dev/null && echo "Secrets imported (values not shown)."
echo "Worker status (true = set):"; curl -s https://glitch-game-x.swstreem777.workers.dev/ping -H 'Origin: https://glitchgamex.com'; echo
