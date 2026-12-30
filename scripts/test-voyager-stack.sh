#!/usr/bin/env bash
# Runs the browser tests against a throwaway copy of the server's stack, so they
# go through its real gateway instead of the Supabase CLI's.
#
#   npm run test:e2e:voyager
#
# Follows the runbook's own steps: make-keys.mjs, compose.yaml, the migrations
# and voyager-user.sh. Takes no arguments. Needs Docker, and ports 5434, 8100
# and 4175 free.
# Side effects: starts four containers under their own project name, and removes
# them, their data and the temporary folder at the end. Touches nothing else.
set -euo pipefail
cd "$(dirname "$0")/.."

REPO="$PWD"
KONG_PORT=8100
SITE_PORT=4175
STACK="$(mktemp -d)"
# Never plain "fitiq", which is the Supabase CLI's project on a laptop.
export COMPOSE_PROJECT_NAME=fitiq-voyager-test
export COMPOSE_FILE="$STACK/compose.yaml:$STACK/override.yaml"
export COMPOSE_ENV_FILES="$STACK/.env"

# Removes the containers, their volumes and the temporary folder. Runs on exit;
# after a failure it prints the containers' last log lines first.
clean_up() {
  local status=$?
  if [[ $status -ne 0 ]]; then docker compose logs --tail 30 || true; fi
  docker compose down -v --remove-orphans >/dev/null 2>&1 || true
  rm -rf "$STACK"
  exit "$status"
}

# Prints one setting from the stack's .env. Arguments: $1 - the setting's name.
setting() {
  sed -n "s/^$1=//p" "$STACK/.env"
}

# The same files the runbook copies to the server.
cp deploy/voyager/{compose.yaml,kong.yml,db-roles.sql,make-keys.mjs} scripts/voyager-user.sh "$STACK/"
sed "s|^CORS_ORIGINS=.*|CORS_ORIGINS=http://localhost:$SITE_PORT|" deploy/voyager/.env.example >"$STACK/.env"
node "$STACK/make-keys.mjs" "$STACK/.env"
# On the server, the Cloudflare Tunnel reaches Kong over the shared "web"
# network. Here a port on this machine stands in for the tunnel.
cat >"$STACK/override.yaml" <<YAML
services:
  kong:
    ports: ['127.0.0.1:$KONG_PORT:8000']
networks:
  web:
    name: fitiq-voyager-test-web
    external: false
YAML

trap clean_up EXIT
docker compose up -d --wait
PGPASSWORD="$(setting POSTGRES_PASSWORD)" npx supabase db push --yes \
  "--remote=postgresql://postgres@127.0.0.1:5434/postgres?sslmode=disable"

# The browser tests' users (tests/e2e/support.ts), made the way the owner adds
# real accounts. The demo's login is public (src/features/auth/demo.ts).
for who in a b; do
  "$STACK/voyager-user.sh" add "e2e-$who@example.com" --ask <<<"e2e-local-password-$who"
done
"$STACK/voyager-user.sh" add demo@bobbyjoecool.dev --ask <<<"try-fitiq-demo"

cd "$REPO"
E2E_PORT="$SITE_PORT" E2E_API_URL="http://127.0.0.1:$KONG_PORT" E2E_PUBLISHABLE_KEY="$(setting ANON_KEY)" \
  npx playwright test
