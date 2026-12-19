#!/usr/bin/env bash
# Back up the database and uploaded files to ./backups (run from the project folder).
# Keep copies off the server too, e.g. sync ./backups to cloud storage nightly.
set -euo pipefail
cd "$(dirname "$0")/.."
stamp=$(date +%Y%m%d-%H%M%S)
mkdir -p backups
docker compose exec -T db pg_dump -U tasks -d tasks --format=custom > "backups/db-$stamp.dump"
docker compose run --rm --no-deps -T --entrypoint sh -v "$PWD/backups:/backup" app \
  -c "tar -czf /backup/uploads-$stamp.tar.gz -C /data uploads"
# keep the last 14 of each
ls -1t backups/db-*.dump 2>/dev/null | tail -n +15 | xargs -r rm --
ls -1t backups/uploads-*.tar.gz 2>/dev/null | tail -n +15 | xargs -r rm --
echo "Backup written: backups/db-$stamp.dump, backups/uploads-$stamp.tar.gz"
