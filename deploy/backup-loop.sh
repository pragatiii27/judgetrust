#!/bin/sh
# Daily backup loop for the backup container. Writes /backups/judgetrust-YYYYMMDD-HHMMSS.db and
# deletes backups older than BACKUP_KEEP_DAYS. Uses SQLite's online backup, so it's safe while running.
set -eu
cd /app/backend
KEEP="${BACKUP_KEEP_DAYS:-14}"
HOUR="${BACKUP_HOUR_UTC:-21}"
echo "backup: daily at ${HOUR}:00 UTC, keeping ${KEEP} days"
while true; do
  now=$(date -u +%s)
  next=$(date -u -d "$(date -u +%Y-%m-%d) ${HOUR}:00:00" +%s 2>/dev/null || echo $((now + 86400)))
  [ "$next" -le "$now" ] && next=$((next + 86400))
  sleep $((next - now))
  out="/backups/judgetrust-$(date -u +%Y%m%d-%H%M%S).db"
  if python -m app.cli backup --out "$out"; then
    find /backups -name 'judgetrust-*.db' -type f -mtime +"$KEEP" -print -delete
  else
    echo "backup: FAILED" >&2
  fi
done
