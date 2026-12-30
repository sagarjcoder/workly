#!/bin/sh
# Run from a scheduled job with a private destination outside the checkout.
set -eu
umask 077
cd "$(dirname "$0")/.."
case "${1:-}" in /*) output=$1;; *) echo "Supply an absolute destination directory" >&2; exit 1;; esac
mkdir -p "$output"
tmp=$(mktemp -d "$output/.pending.XXXXXXXX")
trap 'rm -rf "$tmp"' EXIT
stack() { docker compose "$@"; }
# Detect both environment and wizard URLs. Never back up the empty bundled DB
# when a different database is active.
mode=$(stack exec -T backend workly storage-mode)
if [ "$mode" = bundled ]; then
  stack exec -T postgres pg_dump -U postgres -d workly -Fc > "$tmp/workly.dump"
  stack exec -T postgres pg_restore --list < "$tmp/workly.dump" > /dev/null
elif [ "${2:-}" != "--settings-only" ]; then
  echo "Use your database provider for external PostgreSQL. Pass --settings-only to save instance settings." >&2
  exit 1
fi
stack exec -T backend tar -czf - -C /var/lib/workly . > "$tmp/instance.tar.gz"
tar -tzf "$tmp/instance.tar.gz" >/dev/null
test ! -f .env || cp .env "$tmp/.env"
target="$output/workly-$(date -u +%Y%m%dT%H%M%SZ)-$mode"
test ! -e "$target"
mv "$tmp" "$target"
echo "Saved $target. Protect it like a password."
