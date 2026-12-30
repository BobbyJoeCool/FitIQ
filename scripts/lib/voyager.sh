# Shared by backup.sh and db-push-voyager.sh: reaching FitIQ's database on
# Voyager from a laptop, through an SSH tunnel. Source it from the repo root;
# it isn't a script to run. Sourcing only defines functions and one variable.

# Holds the tunnel's port and the database password. Gitignored.
VOYAGER_ENV="deploy/voyager/local.env"

# Prints one setting from local.env. The file is read, never executed.
# Arguments: $1 - the setting's name.
voyager_setting() {
  sed -n "s/^$1=//p" "$VOYAGER_ENV" | tail -n 1 | tr -d "\r\"'"
}

# Loads the connection details and checks the tunnel is open.
# Sets VOYAGER_PORT, VOYAGER_URL and VOYAGER_CONTAINER_URL, and exports PGPASSWORD. The password goes
# only in the environment, because other programs can read command lines.
# Exits with an explanation if a setting is missing or nothing is listening.
voyager_connect() {
  if [[ ! -f "$VOYAGER_ENV" ]]; then
    echo "Missing $VOYAGER_ENV. Copy $VOYAGER_ENV.example and fill it in." >&2
    exit 1
  fi
  VOYAGER_PORT="$(voyager_setting VOYAGER_DB_PORT)"
  PGPASSWORD="$(voyager_setting VOYAGER_DB_PASSWORD)"
  export PGPASSWORD
  if [[ ! "$VOYAGER_PORT" =~ ^[0-9]+$ || -z "$PGPASSWORD" ]]; then
    echo "Set VOYAGER_DB_PORT and VOYAGER_DB_PASSWORD in $VOYAGER_ENV." >&2
    exit 1
  fi
  # Opening /dev/tcp/... is bash's built-in way to try a connection.
  if ! (: <"/dev/tcp/127.0.0.1/$VOYAGER_PORT") 2>/dev/null; then
    echo "Nothing is listening on port $VOYAGER_PORT. Open the tunnel in another terminal:" >&2
    echo "  ssh -N -L $VOYAGER_PORT:localhost:5434 voyager" >&2
    exit 1
  fi
  # No TLS inside the tunnel: SSH already encrypts it, and the server has no certificate.
  VOYAGER_URL="postgresql://postgres@127.0.0.1:$VOYAGER_PORT/postgres?sslmode=disable"
  # The same tunnel as seen from inside a container, where 127.0.0.1 is the
  # container itself. The CLI runs pg_dump in one.
  VOYAGER_CONTAINER_URL="${VOYAGER_URL/127.0.0.1/host.docker.internal}"
}
