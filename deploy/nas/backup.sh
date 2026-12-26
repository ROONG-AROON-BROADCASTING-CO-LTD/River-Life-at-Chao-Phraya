#!/bin/sh
# Nightly PostgreSQL dump. Runs inside the riverlife-backup container.
# Writes /backups/riverlife-YYYYmmdd-HHMMSS.dump (custom format, for pg_restore)
# and removes dumps older than KEEP_DAYS.
set -eu
umask 077
stamp=$(date +%Y%m%d-%H%M%S)
tmp="/backups/.riverlife-$stamp.dump.partial"
out="/backups/riverlife-$stamp.dump"

pg_dump --format=custom --no-owner --file="$tmp"
# Prove the dump is readable before keeping it.
pg_restore --list "$tmp" >/dev/null
mv "$tmp" "$out"
echo "backup ok: $out ($(du -h "$out" | cut -f1))"

find /backups -maxdepth 1 -name 'riverlife-*.dump' -mtime +"${KEEP_DAYS:-14}" -print -delete
