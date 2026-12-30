#!/usr/bin/env bash
# Applies new migrations from supabase/migrations/ to FitIQ's database on Voyager.
#
#   npm run db:push:voyager [-- --dry-run]
#
# Arguments: passed on to `supabase db push`.
# Needs the SSH tunnel open and deploy/voyager/local.env filled in.
# Side effects: changes the production database. The CLI lists the migrations
# and asks first. Take a backup before: scripts/backup.sh dump voyager
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/lib/voyager.sh

voyager_connect
npx supabase db push "--remote=$VOYAGER_URL" "$@"
