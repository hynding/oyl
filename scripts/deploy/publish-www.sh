#!/usr/bin/env bash
# Publish the static stencil-oyl app (its built www/) to the production host: stage the asset roots, inject
# the API base, render .htaccess (scoped SPA fallback + hashed CSP), rsync, health-check.
# Shared by .github/workflows/deploy.yml and scripts/deploy-prod.sh — all config comes from
# the environment; this file is git-tracked and must never hold a host, user, path or secret.
#
#   PROD_SSH         user@host (required)
#   PROD_WWW_ROOT    web directory relative to the SSH user's home (required)
#   PROD_API_BASE    https://<api-domain>/api — injected into index.html; its origin feeds CSP (required)
#   PROD_SITE_URL    https://<app-domain> — enables the external health checks (optional)
#   PROD_CSP_HEADER  Content-Security-Policy (default) | Content-Security-Policy-Report-Only
#   PROD_API_ROOT    the api's root (optional) — refused if it overlaps PROD_WWW_ROOT (--delete)
#   PROD_FIRST_DEPLOY=1  publish into a root that is neither empty nor a previous deploy (once)
#   PROD_WWW_SRC     the built app dir (default apps/stencil-oyl/www — run `pnpm stencil build` first; a test seam)
#   PROD_HTACCESS_TEMPLATE  the app's htaccess.template (default apps/stencil-oyl/deploy/htaccess.template)
#
# Usage: publish-www.sh [--dry-run]
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DRY_RUN=0
if [[ $# -gt 0 ]]; then
  case "$1" in
    --dry-run) DRY_RUN=1 ;;
    *) echo "publish-www: unknown argument '$1' (only --dry-run is supported)." >&2; exit 1 ;;
  esac
  if [[ $# -gt 1 ]]; then
    echo "publish-www: too many arguments." >&2
    exit 1
  fi
fi

PROD_SSH="${PROD_SSH:-}"; PROD_WWW_ROOT="${PROD_WWW_ROOT:-}"; PROD_API_BASE="${PROD_API_BASE:-}"
PROD_SITE_URL="${PROD_SITE_URL:-}"; PROD_API_ROOT="${PROD_API_ROOT:-}"; PROD_FIRST_DEPLOY="${PROD_FIRST_DEPLOY:-}"
CSP_HEADER="${PROD_CSP_HEADER:-Content-Security-Policy}"
SRC="${PROD_WWW_SRC:-$REPO_ROOT/apps/stencil-oyl/www}"
TEMPLATE="${PROD_HTACCESS_TEMPLATE:-$REPO_ROOT/apps/stencil-oyl/deploy/htaccess.template}"
missing=()
if [[ -z "$PROD_SSH" ]]; then missing+=(PROD_SSH); fi
if [[ -z "$PROD_WWW_ROOT" ]]; then missing+=(PROD_WWW_ROOT); fi
if [[ -z "$PROD_API_BASE" ]]; then missing+=(PROD_API_BASE); fi
if [[ ${#missing[@]} -gt 0 ]]; then
  echo "publish-www: missing required environment: ${missing[*]} (optional: PROD_SITE_URL, PROD_CSP_HEADER, PROD_WWW_SRC)." >&2
  exit 1
fi
# rsync --delete mirrors into PROD_WWW_ROOT: it must be a real subdirectory of the SSH user's
# home, never the home itself, an absolute/~ path, or anything that climbs out with '..'.
www_trim="$PROD_WWW_ROOT"
while [[ "$www_trim" == */ && "$www_trim" != / ]]; do www_trim="${www_trim%/}"; done
if [[ "$www_trim" == "." || "$www_trim" == /* || "$www_trim" == "~"* || "/$www_trim/" == */../* ]]; then
  echo "publish-www: PROD_WWW_ROOT '$PROD_WWW_ROOT' must be a subdirectory relative to the SSH user's home (not '.', absolute, ~, or containing '..')." >&2
  exit 1
fi
if [[ -n "$PROD_API_ROOT" ]]; then
  api_trim="$PROD_API_ROOT"
  while [[ "$api_trim" == */ && "$api_trim" != / ]]; do api_trim="${api_trim%/}"; done
  if [[ "$www_trim/" == "$api_trim/"* || "$api_trim/" == "$www_trim/"* ]]; then
    echo "publish-www: PROD_WWW_ROOT '$PROD_WWW_ROOT' and PROD_API_ROOT '$PROD_API_ROOT' overlap — rsync --delete into one would wipe the other." >&2
    exit 1
  fi
fi
url_re="^https?://[^[:space:]\"'<>]+\$"
if [[ ! "$PROD_API_BASE" =~ $url_re ]]; then
  echo "publish-www: PROD_API_BASE must be an http(s) URL without quotes or whitespace." >&2
  exit 1
fi
# Trim trailing slashes — config.js normalizes too, but the shipped HTML should already be clean.
while [[ "$PROD_API_BASE" == */ ]]; do PROD_API_BASE="${PROD_API_BASE%/}"; done

if [[ ! -f "$TEMPLATE" ]]; then
  echo "publish-www: htaccess template $TEMPLATE not found." >&2
  exit 1
fi
if [[ ! -f "$SRC/index.html" ]]; then
  echo "publish-www: $SRC/index.html not found." >&2
  exit 1
fi
if [[ ! -f "$SRC/build/oyl.esm.js" ]]; then
  echo "publish-www: $SRC/build is missing — run 'pnpm stencil build' first." >&2
  exit 1
fi
# A prod build rewrites the module script to the content-hashed loader; a --dev build (which
# stencil-test / pnpm stencil dev also write to www/) keeps /build/oyl.esm.js and must not ship.
if ! grep -q 'src="/build/p-' "$SRC/index.html"; then
  echo "publish-www: $SRC/index.html is not a production build (no hashed loader) — run 'pnpm stencil build' first." >&2
  exit 1
fi
if ! grep -q '<meta name="oyl-api-base"' "$SRC/index.html"; then
  echo "publish-www: index.html has no <meta name=\"oyl-api-base\"> — the app would fall back to same-origin /api. Restore the tag." >&2
  exit 1
fi

SSH_OPTS=(-o BatchMode=yes -o ConnectTimeout=8)
SHORT="$(git -C "$REPO_ROOT" rev-parse --short HEAD)"

echo "==> Preflight: ssh $PROD_SSH"
ssh "${SSH_OPTS[@]}" "$PROD_SSH" true \
  || { echo "publish-www: cannot ssh to $PROD_SSH (check key/agent and known_hosts)." >&2; exit 1; }

STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

echo "==> Staging index.html, build/, themes/, tokens.css, favicon.svg from $SRC (without source maps)"
cp "$SRC/index.html" "$STAGE/index.html"
for root in build themes tokens.css favicon.svg; do
  if [[ -e "$SRC/$root" ]]; then cp -R "$SRC/$root" "$STAGE/$root"; fi
done
find "$STAGE" -name '*.map' -type f -delete

echo "==> Injecting API base: $PROD_API_BASE"
node -e '
  const fs = require("fs")
  const [file, base] = process.argv.slice(1)
  const html = fs.readFileSync(file, "utf8")
  const re = /<meta name="oyl-api-base" content="[^"]*"\s*\/?>/
  if (!re.test(html)) { console.error("publish-www: meta tag not found during injection"); process.exit(1) }
  fs.writeFileSync(file, html.replace(re, () => `<meta name="oyl-api-base" content="${base}" />`))
' "$STAGE/index.html" "$PROD_API_BASE"

BUILD_SHA="$(git -C "$REPO_ROOT" rev-parse --short HEAD)"
echo "==> Injecting build: $BUILD_SHA"
node -e '
  const fs = require("fs")
  const [file, sha] = process.argv.slice(1)
  const html = fs.readFileSync(file, "utf8")
  // Optional seam (Status → Diagnostics → build): an index.html without it still ships.
  fs.writeFileSync(file, html.replace(/<meta name="oyl-build" content="[^"]*"\s*\/?>/, () => `<meta name="oyl-build" content="${sha}" />`))
' "$STAGE/index.html" "$BUILD_SHA"

API_ORIGIN="$(node -e 'console.log(new URL(process.argv[1]).origin)' "$PROD_API_BASE")"
echo "==> Rendering .htaccess ($CSP_HEADER; connect-src $API_ORIGIN)"
node "$REPO_ROOT/scripts/deploy/render-htaccess.mjs" --template "$TEMPLATE" \
  --html "$STAGE/index.html" --api-origin "$API_ORIGIN" --csp-header "$CSP_HEADER" --out "$STAGE/.htaccess"

printf 'sha=%s\ndeployed_utc=%s\n' "$(git -C "$REPO_ROOT" rev-parse HEAD)" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$STAGE/DEPLOYED"

# rsync -a copies modes, including the stage root's onto the web root. mktemp -d is 0700, which
# leaves Apache unable to read anything ("Server unable to read htaccess file" -> 403), so make
# the whole stage world-readable first. (Not rsync --chmod: macOS openrsync rejects it.)
chmod -R u=rwX,go=rX "$STAGE"

# .well-known/ is the host's (certificate validation); protect it from --delete.
RSYNC_FLAGS=(-a --delete --exclude '.well-known/' -e 'ssh -o BatchMode=yes')

if [[ $DRY_RUN -eq 1 ]]; then
  echo "==> DRY RUN: rsync delta ($SHORT -> $PROD_SSH:$PROD_WWW_ROOT); nothing will change"
  rsync -n -i "${RSYNC_FLAGS[@]}" "$STAGE"/ "$PROD_SSH:$PROD_WWW_ROOT"/
  echo "==> DRY RUN complete; no remote steps executed."
  exit 0
fi

# First-deploy guard: only --delete into a root that a previous deploy wrote (DEPLOYED), or that
# is missing / empty apart from the host's .well-known — never over some other site's files.
if [[ "$PROD_FIRST_DEPLOY" == "1" ]]; then
  echo "==> PROD_FIRST_DEPLOY=1: skipping the first-deploy guard for $PROD_WWW_ROOT"
else
  root_check="d=$(printf %q "$PROD_WWW_ROOT"); [ ! -e \"\$d\" ] || [ -f \"\$d/DEPLOYED\" ] || [ -z \"\$(ls -A \"\$d\" | grep -vxF .well-known)\" ]"
  ssh "${SSH_OPTS[@]}" "$PROD_SSH" "bash -l -c $(printf %q "$root_check")" || {
    echo "publish-www: $PROD_SSH:$PROD_WWW_ROOT has files but no DEPLOYED marker — it looks like an unexpected directory, and rsync --delete would wipe it. Check PROD_WWW_ROOT; if this genuinely is the new app root, re-run once with PROD_FIRST_DEPLOY=1." >&2
    exit 1
  }
fi

echo "==> Syncing -> $PROD_SSH:$PROD_WWW_ROOT"
rsync "${RSYNC_FLAGS[@]}" "$STAGE"/ "$PROD_SSH:$PROD_WWW_ROOT"/

if [[ -n "$PROD_SITE_URL" ]]; then
  echo "==> Health: $PROD_SITE_URL"
  code="$(curl -s --max-time 20 -o /dev/null -w '%{http_code}' "$PROD_SITE_URL/" || true)"
  [[ "$code" == "200" ]] || { echo "publish-www: GET / returned HTTP $code." >&2; exit 1; }
  body="$(curl -s --max-time 20 -w '\n%{http_code}' "$PROD_SITE_URL/journal" || true)"
  code="${body##*$'\n'}"
  [[ "$code" == "200" && "$body" == *'<oyl-app'* ]] \
    || { echo "publish-www: deep link /journal returned HTTP $code without index.html (SPA fallback broken)." >&2; exit 1; }
  code="$(curl -s --max-time 20 -o /dev/null -w '%{http_code}' "$PROD_SITE_URL/build/does-not-exist.js" || true)"
  [[ "$code" == "404" ]] || { echo "publish-www: missing asset returned HTTP $code, expected 404 (fallback not scoped)." >&2; exit 1; }
  code="$(curl -s --max-time 20 -o /dev/null -w '%{http_code}' "$PROD_SITE_URL/DEPLOYED" || true)"
  [[ "$code" == "403" ]] || { echo "publish-www: /DEPLOYED returned HTTP $code, expected 403." >&2; exit 1; }
  headers="$(curl -sI --max-time 20 "$PROD_SITE_URL/" || true)"
  grep -qi 'x-content-type-options: *nosniff' <<<"$headers" \
    || { echo "publish-www: GET / lacks X-Content-Type-Options: nosniff — mod_headers is off, so the CSP and security headers in .htaccess are not being sent." >&2; exit 1; }
  echo "site is up; SPA fallback scoped; DEPLOYED denied; security headers sent."
fi

echo "==> Published $SHORT to $PROD_SSH:$PROD_WWW_ROOT."
