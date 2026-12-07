#!/bin/sh
# Creates .env from .env.example with fresh random values for every secret. Never overwrites an existing .env.
# Needs only a POSIX shell and openssl (built into macOS and most Linux distributions).
set -eu
cd "$(dirname "$0")/.."

if [ -e .env ]; then
  echo ".env already exists, so nothing was changed. Delete it first if you want new values." >&2
  exit 1
fi
command -v openssl >/dev/null 2>&1 || { echo "openssl is needed to create random values." >&2; exit 1; }

hex() { openssl rand -hex "$1"; }

umask 077 # .env is readable by you only
sed \
  -e "s/^JWT_SECRET=.*/JWT_SECRET=$(hex 32)/" \
  -e "s/^INGEST_API_KEY=.*/INGEST_API_KEY=$(hex 32)/" \
  -e "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$(hex 32)/" \
  -e "s/^APP_DB_PASSWORD=.*/APP_DB_PASSWORD=$(hex 32)/" \
  -e "s/^SMTP_PASSWORD=.*/SMTP_PASSWORD=$(hex 24)/" \
  -e "s/^MAILPIT_UI_PASSWORD=.*/MAILPIT_UI_PASSWORD=$(hex 12)/" \
  -e "s/^DEMO_USER_PASSWORD=.*/DEMO_USER_PASSWORD=$(hex 8)/" \
  .env.example > .env

echo "Created .env with fresh random secrets (readable by you only)."
echo "The demo sign-in password is DEMO_USER_PASSWORD in .env; the Mailpit inbox password is MAILPIT_UI_PASSWORD."
echo "Next: docker compose up --build"
