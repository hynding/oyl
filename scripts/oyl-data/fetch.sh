#!/usr/bin/env bash
# Fetch the pinned oyl-data release (scripts/oyl-data/release.env) into <dir>/<tag>/ and point the
# relative symlink <dir>/current at it. Run on dev machines (`pnpm oyl-data:fetch`) and on the host
# at deploy time — never at backend startup. Backends read <dir>/current/oyl-data.sqlite.
#
#   fetch.sh [--dir D] [--keep N] [--no-switch | --switch-only]
#     --dir          target directory (default: <repo>/.cache/oyl-data)
#     --keep         tag dirs to keep, newest first; the current one is always kept (default: 2)
#     --no-switch    install + verify <tag> only; leave `current` and older tags alone
#     --switch-only  point `current` at an already-installed, verified <tag> (no download), then prune
# The deploy uses the two halves either side of its rsync + schema check, so a failed deploy
# never leaves the running API on data newer than its code expects.
#
# Verifies the gz and the unpacked file against the hashes pinned in OYL (not the release's own
# SHA256SUMS, so a replaced asset fails), then that the database's own meta.release and
# meta.schema_version match the pin. Nothing in <dir> changes unless every check passes.
# Idempotent: a <tag> dir whose file matches the pin is reused without downloading.
#
# release.env is sourced only when OYL_DATA_TAG is unset, so a remote run can prepend it:
#   cat release.env fetch.sh | ssh host 'bash -s -- --dir ~/api/oyl-data'
# OYL_DATA_RELEASE_ENV overrides its path (tests).
set -euo pipefail

SCRIPT_DIR=""
if [ -n "${BASH_SOURCE[0]:-}" ] && [ -f "${BASH_SOURCE[0]}" ]; then
  SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
fi

die() { echo "oyl-data fetch: $*" >&2; exit 1; }

DIR=""; KEEP=2; MODE=all
while [ $# -gt 0 ]; do
  case "$1" in
    --dir) [ $# -ge 2 ] || die "--dir needs a value"; DIR="$2"; shift 2 ;;
    --keep) [ $# -ge 2 ] || die "--keep needs a value"; KEEP="$2"; shift 2 ;;
    --no-switch|--switch-only)
      [ "$MODE" = all ] || die "--no-switch and --switch-only are exclusive"
      MODE="${1#--}"; shift ;;
    *) die "unknown argument: $1" ;;
  esac
done
[[ "$KEEP" =~ ^[1-9][0-9]*$ ]] || die "--keep must be a positive integer (got '$KEEP')"

if [ -z "${OYL_DATA_TAG:-}" ]; then
  RELEASE_ENV="${OYL_DATA_RELEASE_ENV:-${SCRIPT_DIR:+$SCRIPT_DIR/release.env}}"
  [ -n "$RELEASE_ENV" ] && [ -f "$RELEASE_ENV" ] || die "no release.env (set OYL_DATA_RELEASE_ENV or prepend it)"
  # shellcheck disable=SC1090
  . "$RELEASE_ENV"
fi
for v in OYL_DATA_REPO OYL_DATA_TAG OYL_DATA_SCHEMA_VERSION OYL_DATA_GZ_SHA256 OYL_DATA_SQLITE_SHA256; do
  [ -n "${!v:-}" ] || die "release.env is missing $v"
done
TAG="$OYL_DATA_TAG"

if [ -z "$DIR" ]; then
  [ -n "$SCRIPT_DIR" ] || die "--dir is required when the script is piped in"
  DIR="$(cd "$SCRIPT_DIR/../.." && pwd)/.cache/oyl-data"
fi

sha256() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1
  else shasum -a 256 "$1" | cut -d' ' -f1; fi
}
# The sqlite3 CLI where there is one; otherwise PHP's pdo_sqlite (the API host always has that).
meta() {
  if command -v sqlite3 >/dev/null 2>&1; then
    sqlite3 -readonly "$1" "SELECT value FROM meta WHERE key = '$2'"
  elif command -v php >/dev/null 2>&1; then
    php -r '$db = new PDO("sqlite:" . $argv[1]); $q = $db->prepare("SELECT value FROM meta WHERE key = ?"); $q->execute([$argv[2]]); echo $q->fetchColumn();' "$1" "$2"
  else
    die "neither sqlite3 nor php is available to read the database's meta table"
  fi
}

# Point <dir>/current at <tag> (relative, so <dir> can move). Atomic with GNU mv -T.
switch_current() {
  local tmp="$DIR/.current.$$"
  ln -sfn "$TAG" "$tmp"
  if mv --version >/dev/null 2>&1; then mv -T "$tmp" "$DIR/current"
  else rm -f "$tmp"; ln -sfn "$TAG" "$DIR/current"; fi  # BSD/macOS dev: replace, not atomic
}

# Keep the newest $KEEP tag dirs (tags are v<YYYY>.<MM>.<DD>, so name order is age order) plus
# whatever `current` points at.
prune() {
  local cur; cur="$(readlink "$DIR/current" 2>/dev/null || true)"
  local tags=() t
  while IFS= read -r t; do [ -n "$t" ] && tags+=("$t"); done \
    < <(find "$DIR" -mindepth 1 -maxdepth 1 -type d -name 'v[0-9]*' -exec basename {} \; | LC_ALL=C sort -r)
  local i=0
  for t in "${tags[@]+"${tags[@]}"}"; do
    i=$((i + 1))
    if [ "$i" -gt "$KEEP" ] && [ "$t" != "$cur" ]; then rm -rf "${DIR:?}/$t"; fi
  done
}

mkdir -p "$DIR"
DEST="$DIR/$TAG"

if [ "$MODE" = switch-only ]; then
  [ -f "$DEST/oyl-data.sqlite" ] || die "$TAG is not installed in $DIR (run with --no-switch first)"
  got="$(sha256 "$DEST/oyl-data.sqlite")"
  [ "$got" = "$OYL_DATA_SQLITE_SHA256" ] || die "$DEST/oyl-data.sqlite SHA-256 $got does not match the pin"
  switch_current
  prune
  echo "oyl-data current -> $TAG"
  exit 0
fi

if [ -f "$DEST/oyl-data.sqlite" ] && [ "$(sha256 "$DEST/oyl-data.sqlite")" = "$OYL_DATA_SQLITE_SHA256" ]; then
  echo "oyl-data $TAG already present"
else
  WORK="$(mktemp -d "$DIR/.fetch-$TAG.XXXXXX")"
  trap 'rm -rf "$WORK"' EXIT
  BASE="https://github.com/$OYL_DATA_REPO/releases/download/$TAG"
  echo "==> Downloading oyl-data $TAG"
  curl -fsSL --retry 3 -o "$WORK/oyl-data.sqlite.gz" "$BASE/oyl-data.sqlite.gz"
  curl -fsSL --retry 3 -o "$WORK/manifest.json" "$BASE/manifest.json"

  got="$(sha256 "$WORK/oyl-data.sqlite.gz")"
  [ "$got" = "$OYL_DATA_GZ_SHA256" ] || die "oyl-data.sqlite.gz SHA-256 $got does not match the pin $OYL_DATA_GZ_SHA256"
  gunzip -c "$WORK/oyl-data.sqlite.gz" > "$WORK/oyl-data.sqlite"
  rm -f "$WORK/oyl-data.sqlite.gz"
  got="$(sha256 "$WORK/oyl-data.sqlite")"
  [ "$got" = "$OYL_DATA_SQLITE_SHA256" ] || die "oyl-data.sqlite SHA-256 $got does not match the pin $OYL_DATA_SQLITE_SHA256"

  got="$(meta "$WORK/oyl-data.sqlite" release)"
  [ "$got" = "$TAG" ] || die "meta.release is '$got', expected the pinned tag $TAG"
  got="$(meta "$WORK/oyl-data.sqlite" schema_version)"
  [ "$got" = "$OYL_DATA_SCHEMA_VERSION" ] || die "meta.schema_version is '$got', expected $OYL_DATA_SCHEMA_VERSION"

  # A stale <tag> dir (file no longer matches the pin) is replaced whole.
  if [ -e "$DEST" ]; then rm -rf "$DEST"; fi
  mv "$WORK" "$DEST"
  chmod 755 "$DEST"
  trap - EXIT
fi

if [ "$MODE" = no-switch ]; then
  echo "oyl-data $TAG installed in $DEST (current unchanged)"
  exit 0
fi
switch_current
prune
echo "oyl-data $TAG -> $DIR/current/oyl-data.sqlite"
