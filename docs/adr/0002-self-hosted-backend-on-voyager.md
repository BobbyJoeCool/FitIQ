# 2. Self-hosted backend on Voyager

- **Status:** Accepted, 2026-12-02 (FV-3, #84). Takes effect with the cutover in 1.6.0 (#89).
- **Context:** v1 ran on a hosted Supabase project on the Free plan. That plan pauses projects with little activity, has quotas, and has no backups to download. In late November 2026 the project was paused and the app was down until it was resumed. plan.md section 5 kept the backend portable for this move, and there is now a home server (Voyager) to move to.

## Decision

Run a trimmed self-hosted Supabase on Voyager, with four containers:

| Container | Job |
| --- | --- |
| `supabase/postgres` | The database, with Supabase's roles and `auth` schema |
| `supabase/gotrue` | Sign-in, sessions, password changes |
| `postgrest/postgrest` | The REST API that `src/lib/data/` calls |
| `kong/kong` | The gateway, and the only container reachable from outside |

- The frontend stays on GitHub Pages. Browsers reach the gateway at `https://fitiq-api.bobbyjoecool.dev` through a Cloudflare Tunnel, so the home router has no open ports.
- The database has no public route. The owner reaches it through an SSH tunnel.
- Studio, Realtime, Storage, Edge Functions and analytics are left out, because FitIQ uses none of them.
- There's no email sender. The owner creates accounts and resets passwords with `scripts/voyager-user.sh`.
- Image versions are pinned. Postgres and GoTrue match the hosted project, so its data restores unchanged and passwords keep working.

The files and the runbook are in [`deploy/voyager/`](../../deploy/voyager/README.md).

## Options considered

| Option | Why not |
| --- | --- |
| Stay on the Free plan | Pausing and quotas remain, and backups stay manual |
| Pay for the Pro plan | Never pauses and has daily backups, but breaks the $0 a month goal |
| Supabase's full self-hosted stack | About a dozen containers for the four FitIQ needs, and each extra one is something to patch on a server that faces the internet |
| Plain Postgres with a hand-written API and sign-in | Means rewriting `src/lib/data/`, the sign-in flows, and every policy that uses `auth.uid()`: weeks of work and new security risk, with no gain for the household |

## Consequences

- **The app's code doesn't change.** Only the two `VITE_SUPABASE_*` values do. RLS, the migrations, and the RLS test carry over as they are.
- **Everyone signs in once more after the move**, because the server signs sessions with a new key. Passwords stay the same.
- **Patching is the owner's job.** Updates are deliberate: back up, then change the pinned version. GoTrue can't go back to an older version.
- **Backups are the owner's job.** The server backs itself up nightly, and copies go to another machine ([backup and restore](../backup-restore.md)).
- **There's one machine.** If its disk, power, or internet connection fails, the app is down until it's fixed. The stack can be rebuilt on any Docker host from this repo, the saved `.env`, and one dump.
- **There's no dashboard.** Account and database work happens with scripts and `psql`.
- **The rule against Supabase-only features stays.** It's what keeps the stack this small, and a later move this simple.
