#!/usr/bin/env bash
# Deploy the committed HEAD's static app (www) to production from a developer machine. CI runs
# the same scripts/deploy/publish-*.sh; this wrapper only resolves config, checks the tree,
# builds, and delegates. The PHP API is not deployed from this repo: a separate deploy repository
# builds it at a pinned commit and ships it (`--only api` says so and stops).
#
# Config comes from env vars or OYL_PROD_* keys in the UNTRACKED root .env —
# never hard-code host/user/paths here: this file is git-tracked.
#
# Usage: pnpm deploy:prod [--dry-run] [--only www]
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DRY_RUN=0
ONLY=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run) DRY_RUN=1; shift ;;
    --only)
      if [[ $# -lt 2 ]]; then echo "deploy-prod: --only needs www or api." >&2; exit 1; fi
      case "$2" in
        www|api) ONLY="$2" ;;
        *) echo "deploy-prod: --only accepts www or api, got '$2'." >&2; exit 1 ;;
      esac
      shift 2 ;;
    *) echo "deploy-prod: unknown argument '$1' (supported: --dry-run, --only www|api)." >&2; exit 1 ;;
  esac
done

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

export PROD_SSH="$(env_key OYL_PROD_SSH)"
export PROD_WWW_ROOT="$(env_key OYL_PROD_WWW_ROOT)"
export PROD_API_ROOT="$(env_key OYL_PROD_API_ROOT)"
export PROD_API_BASE="$(env_key OYL_PROD_API_BASE)"
export PROD_SITE_URL="$(env_key OYL_PROD_SITE_URL)"
export PROD_CSP_HEADER="$(env_key OYL_PROD_CSP_HEADER)"

if [[ -z "$PROD_SSH" ]]; then
  cat >&2 <<'EOF'
deploy-prod: OYL_PROD_SSH is not set.
Add these lines to the untracked root .env (or export them in your shell):
  OYL_PROD_SSH=<user>@<server>
  OYL_PROD_WWW_ROOT=domains/<…>/www            # app web dir, relative to the SSH user's home
  OYL_PROD_API_ROOT=domains/<…>/camis          # API root; laravel/ lives under it
  OYL_PROD_API_BASE=https://<api-domain>/api   # injected into index.html + CSP connect-src
  # optional:
  OYL_PROD_SITE_URL=https://<app-domain>       # enables the www health checks
  OYL_PROD_CSP_HEADER=Content-Security-Policy-Report-Only   # first deploy only
EOF
  exit 1
fi

if [[ "$ONLY" == api ]]; then
  echo "deploy-prod: the PHP API is not deployed from this repo; a separate deploy repository ships it." >&2
  exit 1
fi

cd "$REPO_ROOT"

if [[ -n "$(git status --porcelain)" ]]; then
  echo "deploy-prod: working tree is dirty — commit or stash first (deploys ship committed HEAD only)." >&2
  exit 1
fi

FLAGS=()
[[ $DRY_RUN -eq 1 ]] && FLAGS+=(--dry-run)

# Build first (a build failure publishes nothing), then publish.
echo "==> Building the Stencil app (all-of-oyl + ui-oyl + www)"
pnpm stencil build

# PROD_API_ROOT is exported above, so publish-www also gets it (its root-overlap guard).
bash "$REPO_ROOT/scripts/deploy/publish-www.sh" "${FLAGS[@]+"${FLAGS[@]}"}"

echo "==> Done ($(git rev-parse --short HEAD))."
