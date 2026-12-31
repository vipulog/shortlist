#!/bin/sh
set -euC
cd "$(dirname "$0")"
umask 077

if [ -e .env ] || [ -e .env.app ]; then
  echo 'Existing deployment configuration found. Refusing to overwrite it.' >&2
  exit 1
fi

admin=$(openssl rand -hex 32)
app=$(openssl rand -hex 32)
cat > .env <<EOF_CONFIG
SHORTLIST_ADMIN_PASSWORD=$admin
SHORTLIST_DB_PASSWORD=$app
SHORTLIST_PORT=3000
EOF_CONFIG
cat .env.example > .env.app
echo 'Created private deployment settings. Edit .env.app to customize Shortlist.'
