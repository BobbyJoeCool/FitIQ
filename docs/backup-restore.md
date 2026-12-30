# Backup and restore

How to back up FitIQ's database and get it back. The database runs on the home server, Voyager ([ADR 0002](adr/0002-self-hosted-backend-on-voyager.md)), from version 1.6.0. Before that it was a [hosted Supabase project](#the-hosted-supabase-project-before-160).

## The three copies

| Copy | How it's made | Used for |
| --- | --- | --- |
| Nightly, on the server | The server's own backup job dumps every app's database | A quick way back after a mistake |
| Nightly dumps, copied to the laptop | The owner copies the server's backup folder over with `rsync` | The server's disk failing |
| `dump voyager`, on the laptop | `scripts/backup.sh`, by hand | Before a risky change, and for moving to another server |

A backup on the server alone doesn't survive the server, so copy the dumps to the laptop regularly.

**Take a `dump voyager` before any risky change:** a new migration, a big import, an image update. Keep the last few somewhere private, like an encrypted drive. **Never commit a dump:** it contains everyone's data and password hashes. `backups/` is gitignored for that reason.

**Keep a copy of the server's `.env` in the password manager.** It isn't in any dump. Without it, a rebuilt server needs new keys, so everyone has to sign in again and the site has to be redeployed.

People can also download their own data any time from **Settings → Download your data** (CSV). That's a per-person copy, not a restorable backup.

## Before running the commands

They run on the laptop, from the root of this repo, and need:

- Docker Desktop running
- the SSH tunnel open in another terminal: `ssh -N -L 15434:localhost:5434 voyager`
- `deploy/voyager/local.env` filled in ([runbook, step 5](../deploy/voyager/README.md#5-create-fitiqs-tables))

## Back up the server

```sh
scripts/backup.sh dump voyager
```

It writes three files to `backups/<timestamp>-voyager/` and prints how many rows each table has:

| File | Contents | Used for |
| --- | --- | --- |
| `data.sql` | Every row in the `public` schema (FitIQ's tables) and the `auth` schema (accounts, password hashes, sessions) | Restoring |
| `schema.sql` | Tables, policies, functions, triggers | Reference |
| `roles.sql` | Database roles | Reference |

The schema is also in Git (`supabase/migrations/`), so a restore loads only `data.sql`.

Until a dump is finished, its folder name ends in `.incomplete`. The restore commands refuse such a folder, and any `data.sql` that was cut short, for example by an interrupted copy.

## Restore onto the server

**This replaces everything in FitIQ's production database, accounts included.**

```sh
scripts/backup.sh restore-voyager backups/<folder>
```

What it does:

1. Asks for the word `voyager`.
2. Applies any of this repo's migrations that the server is missing.
3. Checks that the dump and the server have the same tables and columns. If they don't, it stops and replaces nothing.
4. Swaps the data in one transaction, with triggers and foreign-key checks off while it loads.
5. Compares every row count with the dump, in the same transaction. If a count differs or anything else fails, the old data is still there.

**Everyone has to sign in again after a restore**, with the password they had when the dump was made. Sessions are left out on purpose, so one that was ended since the dump can't come back to life.

A dump therefore only restores into a database with the same migrations. If the source is behind, bring it up to date before dumping it.

This works on a brand-new server too: follow the [runbook](../deploy/voyager/README.md) through step 5, then restore.

The nightly dumps are made by the server's own backup job in a different format, so `restore-voyager` can't read them.

## Restore into the local stack

A safe way to check a dump, or to look at old data. It replaces everything in the **local** Docker stack and touches nothing else, so the SSH tunnel isn't needed.

```sh
npm run db:start                        # if the local stack isn't running
scripts/backup.sh restore-local backups/<folder>
```

It rebuilds the local database from the migrations, loads `data.sql`, and prints row counts.

## Check a restore

```sh
scripts/backup.sh counts voyager    # the server
scripts/backup.sh counts            # the local stack
```

The numbers match the ones `dump` printed, as long as nobody has logged anything since. To check end to end, sign in with a real account and look at its history. For the local stack, point `.env` at it (`npx supabase status` prints the values) and run `npm run dev` first.

**Tested:**

- 2026-11-09, local stack: dump, reset, restore. All 11 counts matched, and restored accounts signed in with their original passwords.
- 2026-12-29, a copy of the server's stack on the laptop: restores over damaged data and onto an empty server matched on every count, and a corrupted dump left the old data in place.

## If something goes wrong on the server

1. Don't panic, and don't run more migrations.
2. Take a dump right away, even of the broken state.
3. Restore the last good dump into the local stack and check it.
4. If everything should go back to that dump, use `restore-voyager`. Anything logged since the dump is lost.
5. If only some rows are damaged, load just those from the good `data.sql` with `psql`, one table at a time.

If the server itself is gone, set up the stack on another machine with the [runbook](../deploy/voyager/README.md), using the saved `.env` instead of making new keys, then restore the latest dump and point the tunnel's route at the new machine. The website doesn't need to change.

## The hosted Supabase project (before 1.6.0)

Before 1.6.0, FitIQ's data lived in a hosted Supabase project on the Free plan, which has no backups to download. The project is kept as a fallback for 30 days after the move, then paused and deleted (#89). Nothing logged since the move is in it.

To go back to it, resume the project in the Supabase dashboard if it's paused, and wait until it answers. Only then set the two `VITE_SUPABASE_*` repo variables to its URL and publishable key, and run the deploy workflow.

```sh
scripts/backup.sh dump remote    # needs the Supabase CLI linked to the project
```

That dump restores with the same two commands as any other. To check its counts against the live project, run the count query in the dashboard's **SQL Editor**:

```sql
select 'auth.users' as table_name, count(*) from auth.users
union all select 'profiles', count(*) from public.profiles
union all select 'custom_exercises', count(*) from public.custom_exercises
union all select 'workout_plans', count(*) from public.workout_plans
union all select 'workout_plan_exercises', count(*) from public.workout_plan_exercises
union all select 'workout_sessions', count(*) from public.workout_sessions
union all select 'workout_session_exercises', count(*) from public.workout_session_exercises
union all select 'workout_sets', count(*) from public.workout_sets
union all select 'weight_history', count(*) from public.weight_history
union all select 'body_measurements', count(*) from public.body_measurements
union all select 'cardio_sessions', count(*) from public.cardio_sessions;
```
