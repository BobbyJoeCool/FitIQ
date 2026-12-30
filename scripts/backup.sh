#!/usr/bin/env bash
# FitIQ backup and restore. See docs/backup-restore.md.
#
#   scripts/backup.sh dump voyager         # the server (needs the SSH tunnel)
#   scripts/backup.sh dump remote          # hosted project (needs the CLI linked)
#   scripts/backup.sh dump local           # the local Docker stack
#   scripts/backup.sh restore-voyager DIR  # REPLACE the server's data with a dump
#   scripts/backup.sh restore-local DIR    # rebuild the local stack from a dump
#   scripts/backup.sh counts [voyager]     # row counts (local stack by default)
#
# Dumps go to backups/<timestamp>-<source>/ (gitignored: they hold real data).
# The voyager commands read deploy/voyager/local.env.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/lib/voyager.sh
# Dumps hold password hashes, so only the owner may read the files made here.
umask 077

DB_CONTAINER="supabase_db_$(sed -n 's/^project_id *= *"\(.*\)"/\1/p' supabase/config.toml)"
TABLES=(profiles custom_exercises workout_plans workout_plan_exercises workout_sessions
  workout_session_exercises workout_sets weight_history body_measurements cardio_sessions)

# Prints the usage lines from the top of this file and exits with an error.
usage() {
  sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'
  exit 1
}

# Succeeds if a dump file wasn't cut short: pg_dump writes this line last, after
# the rows and the counters behind numeric IDs. Arguments: $1 - path to data.sql.
is_complete() {
  grep -q '^-- PostgreSQL database dump complete' "$1"
}

# Dumps a database into a new folder under backups/.
# Arguments: $1 - voyager, remote or local.
dump() {
  local source="${1:-}"
  local target=()
  case "$source" in
    local) ;;
    remote) target=(--remote) ;;
    voyager)
      voyager_connect
      target=("--remote=$VOYAGER_CONTAINER_URL")
      ;;
    *) usage ;;
  esac
  local dir
  dir="backups/$(date +%Y%m%d-%H%M%S)-$source"
  # Work under another name until everything has succeeded, so a failed dump
  # can't be mistaken for a backup.
  local partial="$dir.incomplete"
  mkdir -p "$partial"
  trap 'echo "The dump FAILED. This is not a backup: '"$partial"'" >&2' EXIT
  echo "Dumping the $source database to $dir/"
  npx supabase db dump ${target[@]+"${target[@]}"} --role-only -f "$partial/roles.sql"
  npx supabase db dump ${target[@]+"${target[@]}"} -f "$partial/schema.sql"
  # public holds the app's tables; auth holds the accounts they belong to.
  npx supabase db dump ${target[@]+"${target[@]}"} --data-only --use-copy -s public,auth -f "$partial/data.sql"
  is_complete "$partial/data.sql"
  mv "$partial" "$dir"
  trap - EXIT
  echo "Done: $(du -sh "$dir" | cut -f1). Keep it somewhere private, never in Git."
  echo "Rows in it:"
  dump_counts "$dir/data.sql" | tr '|' ' '
}

# Runs psql in the local stack's database container. Arguments: passed to psql.
psql_local() {
  docker exec -i "$DB_CONTAINER" psql -U postgres -d postgres -v ON_ERROR_STOP=1 "$@"
}

# Runs psql against Voyager through the tunnel. Call voyager_connect first.
# psql comes from the server's own Postgres image, so nothing needs installing.
# Arguments: passed to psql.
psql_voyager() {
  local image
  image="$(sed -n 's/^ *image: *\(supabase\/postgres:.*\)$/\1/p' deploy/voyager/compose.yaml)"
  # -e with only a name passes the value along without putting it on the command line.
  docker run --rm -i -e PGPASSWORD --add-host host.docker.internal:host-gateway "$image" \
    psql -h host.docker.internal -p "$VOYAGER_PORT" -U postgres -d postgres -v ON_ERROR_STOP=1 "$@"
}

# Prints the query that counts accounts and every FitIQ table.
counts_sql() {
  local sql="select 'auth.users' as table_name, count(*) from auth.users"
  for t in "${TABLES[@]}"; do sql+=" union all select '$t', count(*) from public.$t"; done
  echo "$sql;"
}

# Counts the rows inside a dump, as "table|rows" lines in the order of counts_sql.
# Arguments: $1 - path to data.sql.
dump_counts() {
  # In a dump, a table's rows are the lines between its COPY line and a line
  # holding only \. (backslash, full stop).
  awk -v order="auth.users ${TABLES[*]}" '
    !inside && /^COPY "/ { split($0, q, "\""); name = (q[2] == "public" ? "" : q[2] ".") q[4]; rows[name] = 0; inside = 1; next }
    inside && /^\\\.$/ { inside = 0; next }
    inside { rows[name]++ }
    END { n = split(order, t, " "); for (i = 1; i <= n; i++) print t[i] "|" (t[i] in rows ? rows[t[i]] : "missing") }
  ' "$1"
}

# Prints row counts. Arguments: $1 - voyager, or nothing for the local stack.
counts() {
  case "${1:-}" in
    "") psql_local -c "$(counts_sql)" ;;
    voyager)
      voyager_connect
      psql_voyager -c "$(counts_sql)"
      ;;
    *) usage ;;
  esac
}

# Stops with usage if a folder isn't a finished dump. Arguments: $1 - the folder.
require_dump() {
  [[ "${1:-}" != *.incomplete* && -s "${1:-}/data.sql" ]] || {
    echo "No finished dump in '${1:-}'." >&2
    usage
  }
  # The folder's name isn't enough: copying a dump between machines can cut it short.
  is_complete "$1/data.sql" || {
    echo "'$1/data.sql' was cut short, so it can't be restored. Nothing was changed." >&2
    exit 1
  }
}

# Replaces the local stack's database with a dump, after a y/N question.
# Arguments: $1 - the dump's folder.
restore_local() {
  local dir="${1:-}"
  require_dump "$dir"
  echo "This replaces everything in the LOCAL stack with $dir. (No other database is touched.)"
  read -r -p "Continue? [y/N] " answer
  [[ "$answer" == [yY] ]] || exit 1
  # The schema comes from this repo's migrations, the same ones applied to the
  # hosted project, so only the data needs loading.
  npx supabase db reset
  # replica mode skips triggers (no duplicate profiles from handle_new_user,
  # no ownership checks mid-load) and foreign-key ordering.
  { echo "set session_replication_role = replica;"; cat "$dir/data.sql"; } |
    psql_local --single-transaction -q -f -
  echo "Restored. Row counts:"
  counts
}

# Stops if the dump's tables and columns differ from the server's. That means
# it was made with other migrations, so new columns would be silently left empty.
# Arguments: $1 - path to data.sql.
check_same_columns() {
  local in_dump on_server
  in_dump="$(sed -n 's/^COPY "public"\."\([^"]*\)" (\(.*\)) FROM stdin;$/\1 \2/p' "$1" |
    awk '{ gsub(/[",]/, ""); for (i = 2; i <= NF; i++) print $1 "." $i }' | LC_ALL=C sort)"
  # Dumps leave out generated columns, so leave them out here too.
  on_server="$(psql_voyager -Atc "select c.table_name || '.' || c.column_name
    from information_schema.columns c join information_schema.tables t using (table_schema, table_name)
    where c.table_schema = 'public' and t.table_type = 'BASE TABLE' and c.is_generated = 'NEVER'" |
    LC_ALL=C sort)"
  if [[ "$in_dump" != "$on_server" ]]; then
    echo "The dump and the server don't have the same columns (< dump, > server):" >&2
    diff <(echo "$in_dump") <(echo "$on_server") | grep '^[<>]' >&2 || true
    echo "Nothing was replaced. Bring the source up to date with this repo's migrations, then dump it again." >&2
    exit 1
  fi
}

# Prints SQL that raises an error unless every table has the expected number of
# rows. Arguments: $1 - "table|rows" lines from dump_counts.
check_counts_sql() {
  local table rows
  echo 'do $$ begin'
  while IFS='|' read -r table rows; do
    # dump_counts leaves "public." off its table names.
    [[ "$table" == *.* ]] || table="public.$table"
    echo "if (select count(*) from $table) <> $rows then raise exception 'Row count of $table does not match the dump'; end if;"
  done <<<"$1"
  echo 'end $$;'
}

# Replaces ALL data on Voyager, the production server, with a dump.
# Asks for the word "voyager" first. Applies any missing migrations, then swaps
# the data and checks the row counts in one transaction: if any part fails, the
# old data is still there. Everyone has to sign in again afterward.
# Arguments: $1 - the dump's folder.
restore_voyager() {
  local dir="${1:-}" answer=""
  require_dump "$dir"
  voyager_connect
  echo "This REPLACES EVERYTHING in FitIQ's database on VOYAGER, accounts included, with:"
  echo "  $dir"
  echo "To keep what's there now, stop and run: scripts/backup.sh dump voyager"
  # "|| true": with no input at all, read fails, and the check below should answer.
  read -r -p "Type voyager to continue: " answer || true
  if [[ "$answer" != voyager ]]; then
    echo "Stopped. Nothing was changed." >&2
    exit 1
  fi
  npx supabase db push --yes "--remote=$VOYAGER_URL"
  check_same_columns "$dir/data.sql"
  local expected
  expected="$(dump_counts "$dir/data.sql")"
  if [[ "$expected" == *missing* ]]; then
    echo "The dump doesn't hold every table. Nothing was replaced." >&2
    exit 1
  fi
  {
    echo "set session_replication_role = replica;"
    # Empty every table first. auth.schema_migrations is GoTrue's own record of
    # its table versions; it isn't in the dump and must stay.
    cat <<'SQL'
do $$
begin
  execute (
    select 'truncate ' || string_agg(format('%I.%I', schemaname, tablename), ', ')
    from pg_tables
    where schemaname in ('auth', 'public') and tablename <> 'schema_migrations'
  );
end $$;
SQL
    cat "$dir/data.sql"
    # Leave old sign-ins out. A session ended since the dump, by a password
    # reset for example, would otherwise work again. The same goes for one-time
    # links. "cascade" also empties the small tables that hang off these.
    echo "truncate auth.sessions, auth.refresh_tokens, auth.one_time_tokens, auth.flow_state cascade;"
    check_counts_sql "$expected"
  } | psql_voyager --single-transaction -q -o /dev/null -f -
  echo "$expected" | tr '|' ' '
  echo "Restored. Every row count matches the dump. Everyone has to sign in again."
}

case "${1:-}" in
  dump) dump "${2:-}" ;;
  restore-local) restore_local "${2:-}" ;;
  restore-voyager) restore_voyager "${2:-}" ;;
  counts) counts "${2:-}" ;;
  *) usage ;;
esac
