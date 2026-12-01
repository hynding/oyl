#!/usr/bin/env bash
# Pin an oyl-data release: rewrite OYL_DATA_TAG and both SHA-256 lines in release.env from that
# release's SHA256SUMS. Refuses a release whose manifest.json names another tag or a schema
# version other than OYL_DATA_SCHEMA_VERSION (a schema bump needs backend changes first).
# Review and commit the release.env diff — bumping the data is a one-file PR.
#
#   pin.sh <tag>        e.g. pin.sh v2026.12.24
# OYL_DATA_RELEASE_ENV overrides the release.env path (tests).
set -euo pipefail

die() { echo "oyl-data pin: $*" >&2; exit 1; }

[ $# -eq 1 ] || die "usage: pin.sh <tag>"
NEW_TAG="$1"
[[ "$NEW_TAG" =~ ^v[0-9]{4}\.[0-9]{2}\.[0-9]{2}$ ]] || die "tag must look like v<YYYY>.<MM>.<DD> (got '$NEW_TAG')"

RELEASE_ENV="${OYL_DATA_RELEASE_ENV:-$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/release.env}"
[ -f "$RELEASE_ENV" ] || die "no release.env at $RELEASE_ENV"
# shellcheck disable=SC1090
. "$RELEASE_ENV"
[ -n "${OYL_DATA_REPO:-}" ] && [ -n "${OYL_DATA_SCHEMA_VERSION:-}" ] || die "release.env needs OYL_DATA_REPO and OYL_DATA_SCHEMA_VERSION"

BASE="https://github.com/$OYL_DATA_REPO/releases/download/$NEW_TAG"
SUMS="$(curl -fsSL --retry 3 "$BASE/SHA256SUMS")" || die "could not fetch $BASE/SHA256SUMS"
MANIFEST="$(curl -fsSL --retry 3 "$BASE/manifest.json")" || die "could not fetch $BASE/manifest.json"

hash_of() { awk -v f="$1" '$2 == f || $2 == "*"f { print $1 }' <<<"$SUMS"; }
GZ="$(hash_of oyl-data.sqlite.gz)"; DB="$(hash_of oyl-data.sqlite)"
[[ "$GZ" =~ ^[0-9a-f]{64}$ ]] || die "SHA256SUMS has no hash for oyl-data.sqlite.gz"
[[ "$DB" =~ ^[0-9a-f]{64}$ ]] || die "SHA256SUMS has no hash for oyl-data.sqlite"

# Top-level manifest fields (node: no jq on every dev machine; this runs on dev, never the host).
read -r M_RELEASE M_SCHEMA < <(node -e '
  const m = JSON.parse(process.argv[1]); console.log(`${m.release ?? "-"} ${m.schema_version ?? "-"}`)' "$MANIFEST")
[ "$M_RELEASE" = "$NEW_TAG" ] || die "$NEW_TAG's manifest.json says release '$M_RELEASE'"
[ "$M_SCHEMA" = "$OYL_DATA_SCHEMA_VERSION" ] \
  || die "$NEW_TAG has schema_version $M_SCHEMA; OYL supports $OYL_DATA_SCHEMA_VERSION (update both backends' SUPPORTED_SCHEMA first)"

TMP="$(mktemp "$RELEASE_ENV.XXXXXX")"
trap 'rm -f "$TMP"' EXIT
sed -e "s/^OYL_DATA_TAG=.*/OYL_DATA_TAG=$NEW_TAG/" \
    -e "s/^OYL_DATA_GZ_SHA256=.*/OYL_DATA_GZ_SHA256=$GZ/" \
    -e "s/^OYL_DATA_SQLITE_SHA256=.*/OYL_DATA_SQLITE_SHA256=$DB/" "$RELEASE_ENV" > "$TMP"
mv "$TMP" "$RELEASE_ENV"
trap - EXIT

echo "pinned oyl-data $NEW_TAG"
echo "  OYL_DATA_GZ_SHA256=$GZ"
echo "  OYL_DATA_SQLITE_SHA256=$DB"
