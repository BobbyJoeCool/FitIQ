#!/usr/bin/env bash
# Manages FitIQ accounts. Runs ON THE SERVER, next to compose.yaml and .env.
#
#   ./voyager-user.sh list
#   ./voyager-user.sh add EMAIL [--ask]     # new account with a temporary password
#   ./voyager-user.sh reset EMAIL [--ask]   # new temporary password
#   ./voyager-user.sh remove EMAIL          # delete the account and ALL its data
#
# add and reset make up a password and print it once. With --ask, you type one
# instead (at least 10 characters).
#
# Side effects: add, reset and remove change accounts through GoTrue's admin
# API, inside the Docker network. The service-role key is read from .env and
# passed on standard input, so it's never on a command line and never leaves
# the server.
set -euo pipefail
cd "$(dirname "$0")"

ENV_FILE="${FITIQ_ENV_FILE:-.env}"
CURL_IMAGE="curlimages/curl:8.24.0"
MIN_PASSWORD_LENGTH=10

# Prints an error and exits. Arguments: the message.
fail() {
  echo "$*" >&2
  exit 1
}

# Prints the usage lines from the top of this file and exits with an error.
usage() {
  sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'
  exit 1
}

# Runs a query from standard input and prints bare values.
# Arguments: passed to psql, for example -v name=value.
query() {
  docker compose exec -T db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -At "$@"
}

# Puts a backslash before each backslash and double quote on standard input,
# which is what both JSON and curl's config files need inside quotes.
escape() {
  sed 's/\\/\\\\/g; s/"/\\"/g'
}

# Calls GoTrue's admin API and prints only the HTTP status code.
# Arguments: $1 - method, $2 - path, $3 - JSON body.
admin_api() {
  local key auth
  key="$(sed -n 's/^SERVICE_ROLE_KEY=//p' "$ENV_FILE")"
  [[ -n "$key" ]] || fail "No SERVICE_ROLE_KEY in $ENV_FILE."
  auth="$(docker compose ps -q auth)"
  [[ -n "$auth" ]] || fail "The auth container isn't running. Try: docker compose up -d --wait"
  # --network container:... shares the auth container's network, so localhost
  # is GoTrue itself. Kong blocks these paths for everyone else.
  docker run --rm -i --network "container:$auth" "$CURL_IMAGE" --config - <<CONFIG
silent
show-error
max-time = 20
output = "/dev/null"
write-out = "%{http_code}"
request = "$1"
url = "http://localhost:9999$2"
header = "Authorization: Bearer $key"
header = "Content-Type: application/json"
data = "$(printf '%s' "$3" | escape)"
CONFIG
}

# Prints the ID of the account with an email, or nothing. Arguments: $1 - email.
user_id() {
  query -v email="$1" <<<"select id from auth.users where lower(email) = :'email';"
}

# Sets the global PASSWORD: typed by the owner with --ask, otherwise made up.
# Arguments: $1 - "--ask" or nothing.
choose_password() {
  if [[ "${1:-}" == --ask ]]; then
    # An empty IFS keeps spaces at either end, which are part of the password.
    IFS= read -r -s -p "Password: " PASSWORD
    echo >&2
    [[ ${#PASSWORD} -ge $MIN_PASSWORD_LENGTH ]] || fail "Use at least $MIN_PASSWORD_LENGTH characters."
    [[ "$PASSWORD" != *[[:cntrl:]]* ]] || fail "The password can't contain control characters."
  elif [[ -z "${1:-}" ]]; then
    # 16 characters, without lookalikes such as 0/o and 1/l, since it's passed
    # on out loud. 512 random bytes always leave far more than 16 after filtering.
    PASSWORD="$(head -c 512 /dev/urandom | LC_ALL=C tr -dc 'abcdefghjkmnpqrstuvwxyz23456789' | cut -c1-16)"
    [[ ${#PASSWORD} -eq 16 ]] || fail "Couldn't make up a password."
  else
    usage
  fi
}

# Prints what to do with a new password. Arguments: $1 - email, $2 - "--ask" or nothing.
show_password() {
  [[ "${2:-}" == --ask ]] || echo "Temporary password: $PASSWORD"
  echo "Tell $1 in person, and have them change it in Settings > Change password."
}

# Lists accounts, with any pending deletion request.
list_users() {
  docker compose exec -T db psql -U postgres -d postgres -P footer=off <<'SQL'
select u.email, u.created_at::date as created, u.last_sign_in_at::date as last_sign_in,
       p.deletion_requested_at::date as asked_to_be_deleted
from auth.users u left join public.profiles p on p.id = u.id
order by u.created_at;
SQL
}

# Creates an account that can sign in right away. Arguments: $1 - email, $2 - "--ask" or nothing.
add_user() {
  local status
  [[ -z "$(user_id "$1")" ]] || fail "$1 already has an account. To set a new password: reset $1"
  choose_password "${2:-}"
  status="$(admin_api POST /admin/users \
    "{\"email\":\"$1\",\"password\":\"$(printf '%s' "$PASSWORD" | escape)\",\"email_confirm\":true}")"
  [[ "$status" == 200 ]] || fail "GoTrue refused (HTTP $status). See: docker compose logs --tail 20 auth"
  echo "Added $1."
  show_password "$1" "${2:-}"
}

# Sets a new password. Arguments: $1 - email, $2 - "--ask" or nothing.
reset_user() {
  local id status
  id="$(user_id "$1")"
  [[ -n "$id" ]] || fail "No account for $1."
  choose_password "${2:-}"
  status="$(admin_api PUT "/admin/users/$id" "{\"password\":\"$(printf '%s' "$PASSWORD" | escape)\"}")"
  [[ "$status" == 200 ]] || fail "GoTrue refused (HTTP $status). See: docker compose logs --tail 20 auth"
  echo "Password changed for $1."
  show_password "$1" "${2:-}"
}

# Counts the rows an account owns, one table per line. Arguments: $1 - user ID.
owned_rows() {
  query -F ' ' -v id="$1" <<'SQL'
select 'profiles', count(*) from public.profiles where id = :'id'
union all select 'workout_plans', count(*) from public.workout_plans where user_id = :'id'
union all select 'workout_plan_exercises', count(*) from public.workout_plan_exercises where user_id = :'id'
union all select 'custom_exercises', count(*) from public.custom_exercises where user_id = :'id'
union all select 'workout_sessions', count(*) from public.workout_sessions where user_id = :'id'
union all select 'workout_session_exercises', count(*) from public.workout_session_exercises where user_id = :'id'
union all select 'workout_sets', count(*) from public.workout_sets where user_id = :'id'
union all select 'weight_history', count(*) from public.weight_history where user_id = :'id'
union all select 'body_measurements', count(*) from public.body_measurements where user_id = :'id'
union all select 'cardio_sessions', count(*) from public.cardio_sessions where user_id = :'id';
SQL
}

# Deletes an account and everything it owns, after its email is typed again.
# Arguments: $1 - email.
remove_user() {
  local id status answer="" requested left
  id="$(user_id "$1")"
  [[ -n "$id" ]] || fail "No account for $1."
  requested="$(query -v id="$id" <<<"select deletion_requested_at::date from public.profiles where id = :'id';")"
  echo "$1 owns:"
  owned_rows "$id" | sed 's/^/  /'
  if [[ -n "$requested" ]]; then
    echo "They asked for this on $requested, in the app."
  else
    echo "They have NOT asked for this in the app."
  fi
  echo "All of it will be deleted, and it can't be undone. They can save a copy first in Settings."
  # "|| true": with no input at all, read fails, and the check below should answer.
  read -r -p "Type $1 to delete it: " answer || true
  [[ "$answer" == "$1" ]] || fail "Stopped. Nothing was deleted."
  status="$(admin_api DELETE "/admin/users/$id" '{"should_soft_delete":false}')"
  [[ "$status" == 200 ]] || fail "GoTrue refused (HTTP $status). See: docker compose logs --tail 20 auth"
  # Every table is set to delete along with the account; make sure it did.
  left="$(owned_rows "$id" | awk '{ total += $2 } END { print total }')"
  if [[ -n "$(user_id "$1")" || "$left" != 0 ]]; then
    fail "Some of the data for $1 is still there. Check with: docker compose exec db psql -U postgres"
  fi
  echo "Deleted $1 and everything it owned."
}

command="${1:-}"
if [[ "$command" == list ]]; then
  list_users
  exit
fi
[[ "$command" =~ ^(add|reset|remove)$ ]] || usage
# GoTrue stores emails in lower case. The pattern also keeps quotes and spaces
# out, so an email is safe to put in the requests above.
email="$(printf '%s' "${2:-}" | tr '[:upper:]' '[:lower:]')"
[[ "$email" =~ ^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]+$ ]] || fail "'${2:-}' isn't an email address."
"${command}_user" "$email" "${3:-}"
