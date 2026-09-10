#!/usr/bin/env bash
# Deploy the committed HEAD's camis-php-oyl app to shared hosting.
#
# Config comes from env vars or OYL_PROD_* keys in the UNTRACKED root .env —
# never hard-code host/user/paths here: this file is git-tracked.
#
# Usage: pnpm deploy:prod [--dry-run]
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_DIR="$REPO_ROOT/apps/camis-php-oyl"
DRY_RUN=0
if [[ $# -gt 0 ]]; then
  case "$1" in
    --dry-run) DRY_RUN=1 ;;
    *) echo "deploy-prod: unknown argument '$1' (only --dry-run is supported)." >&2; exit 1 ;;
  esac
  if [[ $# -gt 1 ]]; then
    echo "deploy-prod: too many arguments." >&2
    exit 1
  fi
fi

# Read KEY from the environment (set, even if empty, wins), else from the root .env
# (specific keys only — .env holds unrelated credentials and must never be sourced wholesale).
env_key() {
  local key="$1" val
  if [[ -n "${!key+x}" ]]; then
    printf '%s' "${!key}"
    return
  fi
  val=""
  if [[ -f "$REPO_ROOT/.env" ]]; then
    val="$(grep -E "^${key}=" "$REPO_ROOT/.env" | tail -1 | cut -d= -f2- | tr -d '\r' || true)"
    val="${val%\"}"; val="${val#\"}"
  fi
  printf '%s' "$val"
}

PROD_SSH="$(env_key OYL_PROD_SSH)"
APP_ROOT="$(env_key OYL_PROD_APP_ROOT)"; APP_ROOT="${APP_ROOT:-oyl}"
SITE_URL="$(env_key OYL_PROD_SITE_URL)"

if [[ -z "$PROD_SSH" ]]; then
  cat >&2 <<'EOF'
deploy-prod: OYL_PROD_SSH is not set.
Add these lines to the untracked root .env (or export them in your shell):
  OYL_PROD_SSH=<user>@<server>
  # optional overrides:
  OYL_PROD_APP_ROOT=oyl                      # relative to the SSH user's home
  OYL_PROD_SITE_URL=https://api.example.com  # enables the external health check
EOF
  exit 1
fi

cd "$REPO_ROOT"

if [[ -n "$(git status --porcelain)" ]]; then
  echo "deploy-prod: working tree is dirty — commit or stash first (deploys ship committed HEAD only)." >&2
  exit 1
fi
if [[ ! -f "$APP_DIR/laravel/artisan" ]]; then
  echo "deploy-prod: apps/camis-php-oyl/laravel is not built — run 'pnpm php-app build' first." >&2
  exit 1
fi

SHORT="$(git rev-parse --short HEAD)"

echo "==> Preflight: ssh $PROD_SSH"
ssh -o BatchMode=yes -o ConnectTimeout=8 "$PROD_SSH" 'command -v php composer >/dev/null' \
  || { echo "deploy-prod: cannot ssh to $PROD_SSH, or php/composer missing on the host." >&2; exit 1; }

# The generated app is rebuilt from committed inputs so what ships matches HEAD.
echo "==> Building laravel/ from HEAD ($SHORT)"
pnpm --filter @oyl/camis-php-oyl build >/dev/null
printf 'sha=%s\ndeployed_utc=%s\n' "$(git rev-parse HEAD)" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$APP_DIR/laravel/DEPLOYED"

# vendor/ is installed on the host (platform-matched); .env and the sqlite files never ship.
RSYNC_FLAGS=(-a --delete --exclude vendor/ --exclude node_modules/ --exclude '.env' --exclude 'database/*.sqlite' --exclude 'storage/logs/' --exclude 'storage/framework/cache/' --exclude 'bootstrap/cache/' --exclude 'storage/app/')

if [[ $DRY_RUN -eq 1 ]]; then
  echo "==> DRY RUN: rsync delta ($SHORT -> $PROD_SSH:$APP_ROOT/laravel); nothing will change"
  rsync -n -i "${RSYNC_FLAGS[@]}" "$APP_DIR/laravel"/ "$PROD_SSH:$APP_ROOT/laravel"/
  echo "==> DRY RUN complete; no remote steps executed."
  exit 0
fi

echo "==> Syncing laravel/ -> $PROD_SSH:$APP_ROOT/laravel"
ssh "$PROD_SSH" "mkdir -p $(printf %q "$APP_ROOT")/laravel"
rsync "${RSYNC_FLAGS[@]}" "$APP_DIR/laravel"/ "$PROD_SSH:$APP_ROOT/laravel"/

echo "==> Remote composer + schema check + cache"
ssh "$PROD_SSH" "APP_ROOT=$(printf %q "$APP_ROOT") bash -l -s" <<'REMOTE'
set -euo pipefail
cd "$APP_ROOT/laravel"
[ -f .env ] || { echo "remote: laravel/.env missing — create it from apps/camis-php-oyl/.env.example first"; exit 1; }
# The HS256 key is shared with the Strapi instance that owns this database; firebase/php-jwt
# refuses anything shorter than 32 bytes, so a placeholder .env would 500 every signed request.
# Length only — the value is never printed. Last assignment wins, as dotenv reads it.
secret_len="$(awk '/^JWT_SECRET=/{v=$0; sub(/^JWT_SECRET=/, "", v); sub(/\r$/, "", v); gsub(/^"|"$/, "", v)} END{print length(v)}' .env)"
[ "${secret_len:-0}" -ge 32 ] || { echo "remote: JWT_SECRET in laravel/.env must be the Strapi secret (>= 32 bytes) — see apps/camis-php-oyl/README.md Schema sync"; exit 1; }
composer install --no-dev --optimize-autoloader --no-interaction
# bootstrap/cache/ is rsync-excluded, so the previous deploy's config:cache is still on the
# host: clear it or the check would read that stale config (e.g. the old database credentials).
php artisan config:clear
# Strapi owns the schema: this fails (listing every missing table/column) until strapi-oyl has
# been booted against this MySQL database — see apps/camis-php-oyl/README.md "Schema sync".
php artisan camis:strapi-schema-check
php artisan config:cache
cat DEPLOYED
REMOTE

if [[ -n "$SITE_URL" ]]; then
  echo "==> Health: $SITE_URL/api/_health"
  code="$(curl -s -o /dev/null -w '%{http_code}' "$SITE_URL/api/_health" || true)"
  [[ "$code" == "204" ]] || { echo "deploy-prod: health check returned HTTP $code." >&2; exit 1; }
  echo "api is up."
fi

echo "==> Deployed $SHORT to $PROD_SSH:$APP_ROOT."
