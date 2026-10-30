#!/usr/bin/env bash
#
# Runs the database tests against a throwaway Neon database.
#
#   1. Put the connection string in .env.test.local (ignored by git):
#        TEST_DATABASE_URL="postgresql://…@ep-….neon.tech/neondb?sslmode=require"
#   2. pnpm test:db
#
# It applies every migration to that database, then runs the whole suite with
# the tests that need a database switched on. It refuses anything that is not a
# Neon host (the app talks to Neon over HTTP, so nothing else would work) and
# anything equal to the DATABASE_URL in your shell. It never prints the string.
set -euo pipefail

cd "$(dirname "$0")/.."

if [ -f .env.test.local ]; then
  set -a
  # shellcheck disable=SC1091
  . ./.env.test.local
  set +a
fi

url="${TEST_DATABASE_URL:-}"
if [ -z "$url" ]; then
  echo "TEST_DATABASE_URL is not set. Put it in .env.test.local (see scripts/test-db.sh)." >&2
  exit 1
fi

host="$(printf '%s' "$url" | sed -E 's#^[a-z]+://[^@]*@([^/:?]+).*#\1#')"

case "$host" in
  *.neon.tech) ;;
  *)
    echo "Refusing to run: the host is not a Neon host. The app uses Neon's HTTP driver." >&2
    exit 1
    ;;
esac

if [ -n "${DATABASE_URL:-}" ] && [ "$DATABASE_URL" = "$url" ]; then
  echo "Refusing to run: TEST_DATABASE_URL is the same as the DATABASE_URL in this shell." >&2
  exit 1
fi

direct="$(printf '%s' "$url" | sed -E 's#-pooler\.#.#')"
directHost="$(printf '%s' "$direct" | sed -E 's#^[a-z]+://[^@]*@([^/:?]+).*#\1#')"

echo "Database host: $host"
echo "Migrations go to: $directHost (direct, not pooled)"
echo "This changes the schema of that database and creates and deletes its own test users."
if [ "${CONFIRM:-}" != "yes" ]; then
  printf "Type 'yes' to continue: "
  read -r answer
  [ "$answer" = "yes" ] || { echo "Cancelled."; exit 1; }
fi

echo "→ Applying migrations"
DATABASE_URL_UNPOOLED="$direct" DATABASE_URL="$direct" pnpm db:migrate

echo "→ Running the suite"
DATABASE_URL="$url" TEST_DATABASE_URL="$url" pnpm test
