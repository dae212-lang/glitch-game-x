#!/bin/sh
# Keeps the Worker's secrets in step with your local key file. Run it any time you add, change or rotate a key:   ./sync-keys.sh
# Keys live in .keys.env (never committed; see .gitignore):
#   GROQ_KEYS=gsk_a,gsk_b,gsk_c
#   GIPHY_KEY=xxxxxxxx
# Needs a Cloudflare login on this machine (npx wrangler login, or CLOUDFLARE_API_TOKEN set).
set -e
cd "$(dirname "$0")/scan-worker"
F="../.keys.env"; [ -f "$F" ] || { echo "Missing .keys.env (see the comments in this script)"; exit 1; }
set -a; . "$F"; set +a
[ -n "$GROQ_KEYS" ] && printf %s "$GROQ_KEYS" | npx wrangler secret put GROQ_KEYS
[ -n "$GIPHY_KEY" ] && printf %s "$GIPHY_KEY" | npx wrangler secret put GIPHY_KEY
echo "Checking the Worker..."
curl -s https://glitch-game-x.swstreem777.workers.dev/ping -H 'Origin: https://glitchgamex.com'; echo
