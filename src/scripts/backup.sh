#!/usr/bin/env bash
# Compressed MongoDB dump from the production compose stack.
#   scripts/backup.sh [output-dir]        (default ./backups)
# Restore:  docker compose -f docker-compose.prod.yml exec -T mongo mongorestore --archive --gzip --drop < backups/<file>
# Run it from cron and copy the files off the machine; a backup that lives only on the same disk is not a backup.
set -euo pipefail
out="${1:-backups}"
mkdir -p "$out"
file="$out/cricketos-$(date -u +%Y%m%dT%H%M%SZ).archive.gz"
docker compose -f docker-compose.prod.yml exec -T mongo mongodump --db cricketos --archive --gzip > "$file"
# Keep the 14 most recent dumps.
ls -1t "$out"/cricketos-*.archive.gz | tail -n +15 | xargs -r rm --
echo "wrote $file ($(du -h "$file" | cut -f1))"
