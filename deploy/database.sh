#!/bin/sh
set -eu
if [ "$(psql -XAt -v ON_ERROR_STOP=1 -c "SELECT to_regclass('public.app_users') IS NULL")" = t ]; then
  psql -X -v ON_ERROR_STOP=1 -f /database/schema.sql
fi
# These migrations are additive and safe to run on the current schema.
for f in /database/migrations/006_catalog_staff.sql /database/migrations/007_catalog_web_plays.sql /database/migrations/008_personal_music.sql; do
  psql -X -v ON_ERROR_STOP=1 -f "$f"
done
