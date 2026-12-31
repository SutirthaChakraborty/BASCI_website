#!/bin/sh
# Copies the site's four secret settings (Super Admin password, session secret, SumUp key and merchant code)
# from the private local file backend/.dev.vars to the club's Cloudflare account. No value is shown on screen.
# Run from anywhere:  sh backend/scripts/copy-secrets.sh
set -e
cd "$(dirname "$0")/.."
umask 077
tmp=private/.secrets-to-copy.env
trap 'rm -f "$tmp"' EXIT
grep -E '^(ADMIN_PASSWORD|SESSION_SECRET|SUMUP_API_KEY|SUMUP_MERCHANT_CODE)=' .dev.vars > "$tmp"
[ "$(wc -l < "$tmp" | tr -d ' ')" = 4 ] || { echo "backend/.dev.vars does not hold all four settings. Nothing was copied."; exit 1; }
XDG_CONFIG_HOME="$HOME/.config/basci-cloudflare" WRANGLER_HIDE_BANNER=true npx wrangler secret bulk "$tmp"
echo "Done. The four settings are now on the new site."
