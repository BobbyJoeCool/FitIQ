# FitIQ backend on Voyager

Everything needed to run FitIQ's backend on the home server (Voyager): a trimmed self-hosted Supabase with four containers. The website stays on GitHub Pages and talks to `https://fitiq-api.bobbyjoecool.dev` through a Cloudflare Tunnel.

| Container | Image | What it does |
| --- | --- | --- |
| `fitiq-db-1` | `supabase/postgres:17.11.0.018` | Postgres 17 with Supabase's roles and `auth` schema. Same version as the hosted project |
| `fitiq-auth-1` | `supabase/gotrue:v2.201.0` | Sign-in, sessions, password changes |
| `fitiq-rest-1` | `postgrest/postgrest:v14.18` | The REST API the app's data layer calls |
| `fitiq-kong-1` | `kong/kong:3.9.5` | The only way in from outside: checks the API key, limits which site may call, blocks account administration |

| File | What it is |
| --- | --- |
| `compose.yaml` | The four containers |
| `kong.yml` | The gateway's routes |
| `db-roles.sql` | Gives the auth and REST containers their database passwords, once, on first start |
| `.env.example` | Every setting, with a comment on each. The real `.env` exists only on the server |
| `make-keys.mjs` | Creates the database password, signing secret and API keys, on the server |
| `local.env.example` | Settings for the laptop: the SSH tunnel's port and the database password |

Two more scripts live in `scripts/`: `voyager-user.sh` manages accounts on the server, and `backup.sh` backs up and restores from the laptop.

Each block below says where it runs: **[SERVER]** is a terminal on Voyager (`ssh voyager`), **[LAPTOP]** is the root of this repo.

## Set up

### 1. Check the shared pieces

**[SERVER]**

```bash
docker compose version
docker network ls --filter name=web
df -h /
free -h
docker ps --format '{{.Names}} {{.Ports}}' | grep 5434
```

Expect Compose v2, a network called `web` with the tunnel running on it, several GB of free disk and memory, and no output from the last command (port 5434 is free).

### 2. Copy the files over

**[LAPTOP]**

```bash
ssh voyager mkdir -p apps/fitiq
rsync -av deploy/voyager/{compose.yaml,kong.yml,db-roles.sql,.env.example,make-keys.mjs} scripts/voyager-user.sh voyager:apps/fitiq/
```

### 3. Create the secrets

**[SERVER]**

```bash
cd ~/apps/fitiq
[ -e .env ] || (umask 077; cp .env.example .env)
docker run --rm -v "$PWD":/work -w /work node:24-alpine node make-keys.mjs
```

- Save a copy of `.env` in the password manager. Never commit it or paste it into a chat.
- It's safe to run these again: an existing `.env` is kept, and `make-keys.mjs` refuses to replace keys, because new ones would sign everyone out and break the live site.
- The database password is set when the database is first created. Changing it in `.env` later doesn't change it in Postgres.

### 4. Start it

**[SERVER]**

```bash
cd ~/apps/fitiq
docker compose up -d --wait
docker compose ps
```

Expect four containers, all `(healthy)`. If one isn't, look at `docker compose logs --tail 50 <db|auth|rest|kong>`.

### 5. Create FitIQ's tables

**[LAPTOP]** Leave this SSH tunnel open in one terminal:

```bash
ssh -N -L 15434:localhost:5434 voyager
```

In a second terminal, copy the settings file and put the database password (`POSTGRES_PASSWORD` from the server's `.env`) in it. The scripts read it from there, so it never goes on a command line.

```bash
(umask 077; cp deploy/voyager/local.env.example deploy/voyager/local.env)
npm run db:push:voyager
```

### 6. Test it, then publish it

**[SERVER]**

```bash
cd ~/apps/fitiq
docker run --rm --network web curlimages/curl -si http://fitiq-kong-1:8000/auth/v1/health \
  -H "apikey: $(sed -n 's/^ANON_KEY=//p' .env)"
```

Expect `HTTP/1.1 200`. Then add the route in the Cloudflare dashboard, on the existing tunnel: hostname `fitiq-api.bobbyjoecool.dev`, type HTTP, URL `fitiq-kong-1:8000`. Don't put Cloudflare Access in front of it, because browsers call it directly.

**[LAPTOP]**

```bash
curl -i https://fitiq-api.bobbyjoecool.dev/auth/v1/health
```

Expect a **401**: the request reached the gateway, which refused it for having no key.

## Everyday tasks

**[SERVER]**, in `~/apps/fitiq`:

| Task | Command |
| --- | --- |
| Status | `docker compose ps` |
| Logs | `docker compose logs --tail 50 <service>` |
| Apply a change to `.env` or `compose.yaml` | `docker compose up -d --wait` |
| Apply a change to `kong.yml` | `docker compose up -d --force-recreate --wait kong` |
| Open a database prompt | `docker compose exec db psql -U postgres` |
| List accounts and deletion requests | `./voyager-user.sh list` |
| Add an account | `./voyager-user.sh add person@example.com` |
| Set a new password (signs them out everywhere) | `./voyager-user.sh reset person@example.com` |
| Delete an account and all its data | `./voyager-user.sh remove person@example.com` |

`add` and `reset` print a temporary password once. Add `--ask` to type one instead.

**[LAPTOP]**, with the SSH tunnel from step 5 open:

| Task | Command |
| --- | --- |
| Back up | `scripts/backup.sh dump voyager` |
| Count rows | `scripts/backup.sh counts voyager` |
| Apply new migrations (back up first) | `npm run db:push:voyager` |
| **Replace everything** with a dump | `scripts/backup.sh restore-voyager backups/<folder>` |

`restore-voyager` asks for the word `voyager` first. It swaps the data in one step, so a failed restore leaves the old data in place. Everyone has to sign in again afterward.

**Never run `docker compose down -v`.** The `-v` deletes the database.

To update an image, take a backup, change its version in `compose.yaml` in this repo, copy the file over, then run `docker compose pull && docker compose up -d --wait`. GoTrue can't go back to an older version, because it upgrades its tables when it starts. A new major version of Postgres needs a dump and restore, not a version change.

## Try it on a laptop

The Supabase CLI's local containers also use the Compose project name `fitiq`, so a laptop copy needs its own name. Without `-p`, `docker compose` commands can hit the CLI's containers.

```bash
docker network create web    # skip if it exists
docker compose -p fitiq-voyager --env-file /path/to/test.env -f deploy/voyager/compose.yaml up -d --wait
```

Kong has no port on the host. To reach it from a browser, add an override file that publishes `127.0.0.1:8100:8000` for the `kong` service, and add the local site's address to `CORS_ORIGINS`.

A dump only restores into a database with the same migrations as the one it came from. If the source is behind, bring it up to date before dumping.
