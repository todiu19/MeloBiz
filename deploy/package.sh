#!/bin/sh
set -eu
# Run from the project root. Ship source and the inference checkpoint, never the local databases.
test -s ai-tagger/models/melobiz_tagger.pt
dest=${1:-dist/melobiz-deploy.tar.gz}
mkdir -p "$(dirname "$dest")"
export COPYFILE_DISABLE=1
tar -czf "$dest" --exclude='.DS_Store' --exclude='.env' --exclude='.env.local' --exclude='node_modules' \
  Dockerfile .dockerignore docker-compose.yml package.json package-lock.json \
  deploy/Caddyfile deploy/*.mjs deploy/*.sh deploy/README.md \
  frontend/package.json frontend/prepare-start.mjs frontend/tsconfig.json frontend/next.config.ts frontend/next-env.d.ts \
  frontend/app frontend/components frontend/data frontend/public frontend/services frontend/styles frontend/types \
  backend/.env.example backend/package.json backend/tsconfig.json backend/src backend/database backend/knowledge \
  ai-tagger/Dockerfile ai-tagger/requirements.txt ai-tagger/*.py ai-tagger/models/melobiz_tagger.pt
echo "$dest"
