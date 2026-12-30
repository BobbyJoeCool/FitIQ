# Architecture

FitIQ is a static React app on GitHub Pages that talks straight to a self-hosted Supabase (Auth and Postgres) on the home server over HTTPS. There is no custom app server: privacy is enforced in the database with Row Level Security. The design comes from [plan.md](../plan.md). [Future versions](future-versions.md) covers what comes later.

The backend moves to the home server with version 1.6.0 ([ADR 0002](adr/0002-self-hosted-backend-on-voyager.md)). Until that cutover (#89), the live site still uses a hosted Supabase project with the same schema and API.

```mermaid
flowchart LR
  subgraph Phone["Phone or desktop browser"]
    UI["React app (Vite build)<br/>features → src/lib/data"]
    SW["Service worker<br/>app shell + catalog cache"]
  end
  Pages["GitHub Pages<br/>fitiq.bobbyjoecool.dev<br/>static files only"]
  CDN["jsDelivr<br/>Free Exercise DB<br/>pinned commit, public domain"]
  Tunnel["Cloudflare Tunnel<br/>fitiq-api.bobbyjoecool.dev"]
  subgraph Voyager["Home server (Voyager), Docker"]
    Kong["Kong<br/>gateway: key check, CORS"]
    Auth["GoTrue<br/>sign-in, no public signups"]
    API["PostgREST API"]
    DB[("Postgres<br/>RLS on every user table")]
  end
  CI["GitHub Actions<br/>CI · E2E · deploy"]

  Pages -- HTML, JS, CSS --> UI
  UI <--> SW
  SW -- exercises.json, images --> CDN
  UI -- "sign-in, and queries with the user's JWT<br/>(publishable key)" --> Tunnel
  Tunnel --> Kong
  Kong -- "/auth/v1" --> Auth
  Kong -- "/rest/v1" --> API
  Auth --> DB
  API --> DB
  CI -- build and publish --> Pages
```

## Frontend

- **React 19, TypeScript, Vite**, built to static files and served by **GitHub Pages**. `404.html` is a copy of `index.html`, so deep links work. The base path comes from the Pages settings (`/` on the custom domain, `/FitIQ/` before it).
- **Routing:** React Router. Screens live in `src/features/<area>/`: dashboard, exercises, workout-plans, workout-sessions, progress, cardio, settings, auth. Shared pieces live in `src/components/` and `src/hooks/`.
- **Phone first:** a bottom tab bar on phones and a sidebar on desktop. Controls are at least 44 px. The workout screen is built for one hand: −/+ steppers, a big Complete set button, rest and hold timers, and the screen kept awake.
- **PWA:** a manifest and a hand-written service worker (`public/sw.js`). The app shell is network-first with an offline fallback; the pinned catalog and images are cache-first. Data is never cached. Offline, an offline banner shows and saves are blocked rather than lost (plan.md section 10).
- **Charts:** two small SVG components (`src/components/charts/`), with hover and keyboard read-outs and a table view. There's no chart library.

## Data layer

**Every Supabase call lives in `src/lib/data/`**, and an oxlint rule stops components from importing Supabase. Each module maps rows to app types and turns errors into `DataError`s with messages a person can read:

| Module | Covers |
| --- | --- |
| `auth.ts` | Sign in and out, the session, invite and reset links, password change |
| `profiles.ts` | Display name, units, deletion request |
| `catalog.ts`, `exercises.ts` | The Free Exercise DB, fetched from jsDelivr at a pinned commit and merged with custom exercises |
| `customExercises.ts` | Your own exercises |
| `plans.ts` | Plans, their exercises and targets, reorder |
| `sessions.ts` | Starting, logging, and finishing workouts; history; per-exercise history |
| `tracking.ts` | Weigh-ins, measurements, cardio, progress queries, export |

Unit preferences come from a profile context. Every stored value keeps its own unit (each set, weigh-in, and measurement), and conversion happens only for display (`src/lib/units.ts`). Changing a preference never rewrites history.

## Auth and accounts

- **Supabase Auth** (GoTrue), email and password. **Public signups are off**: the owner creates each account ([accounts.md](accounts.md)).
- The browser holds only the **publishable key**. The app refuses to start with a secret key. The service-role key and database password never reach the frontend or the repo.
- The owner manages accounts with `scripts/voyager-user.sh` on the server. No email is sent: new accounts and forgotten passwords get a temporary password. The app's `/auth/confirm` screen handles invite and reset links if an email sender is added later (FV-9).
- Account deletion is a request flag. The owner deletes the auth user, and every row cascades with it.

## Database and RLS

- **Schema as SQL migrations** in `supabase/migrations/`, applied with the Supabase CLI. There are no hand-made edits.
- **Tables:** `profiles`, `custom_exercises`, `workout_plans`, `workout_plan_exercises`, `workout_sessions`, `workout_session_exercises`, `workout_sets`, `weight_history`, `body_measurements`, `cardio_sessions`.
- **The catalog isn't in the database.** Plans and sessions store the dataset's text ID (`catalog_exercise_id`) or a `custom_exercise_id`, with a CHECK that exactly one is set. Sessions copy the exercise name and targets when the workout starts, so editing a plan or changing the catalog never rewrites history.
- **Privacy:** every user-owned table has `user_id`, RLS enabled, and owner-only policies (`auth.uid() = user_id`). Column grants stop `user_id` and parent IDs being changed. **Ownership triggers** make sure a child row's parents (plan, session, exercise) belong to the same user, which RLS alone can't check.
- **Delete behavior** is per relationship ([ADR 0001](adr/0001-delete-behavior.md)). Plans and custom exercises are archive-only; history records can be deleted by their owner; everything cascades from the auth user.
- **Two functions:** `start_workout` copies a plan into a new session in one transaction, and `reorder_plan_exercises` saves a new order atomically. Both are security invoker, so RLS still applies.

## Testing

| Layer | What | Where |
| --- | --- | --- |
| Unit | Units, validation, workout and progress math, CSV, scales | `src/**/*.test.ts` (Vitest) |
| Component | Every screen's main flows, errors, loading, empty states | `src/**/*.test.tsx` (Testing Library) |
| RLS | Two accounts, every table: read, update, delete, insert-as-other, cross-parent pointers, signed out | `tests/rls/rls-test.mjs`, run against the server before rollouts |
| End to end | Sign in, plan, workout, history, weigh-in, and a second user who sees none of it | `tests/e2e/` (Playwright), run in CI against a local Supabase stack and a throwaway copy of the server's stack |

## Deploy and operations

- **CI** (`ci.yml`): lint, format, typecheck, unit and component tests, and a build; plus Playwright against `supabase start` and against a throwaway copy of the server's stack.
- **Deploy** (`deploy.yml`): every push to `main` builds and publishes to Pages. Migrations are pushed separately with `npm run db:push:voyager`, over an SSH tunnel, so the database changes only when the owner says so.
- **Keep-alive** (`keepalive.yml`): a tiny `keepalive()` RPC, three calls in one daily run, so the hosted free project isn't paused. It's deleted after the cutover (#89).
- **Demo data** (`demo-reseed.yml`, optional): reseeds the public demo account weekly.
- **Backups:** the server backs itself up nightly, and copies go to the laptop. `scripts/backup.sh` takes a dump by hand and restores one to the server or the local stack ([backup-restore.md](backup-restore.md)).

## The server

The stack is four containers, defined in [`deploy/voyager/`](../deploy/voyager/README.md) with its runbook. [ADR 0002](adr/0002-self-hosted-backend-on-voyager.md) has the reasons and the alternatives.

- **One way in.** Only Kong has a public route, through the Cloudflare Tunnel. It accepts only the publishable key, answers only the site's own pages (CORS), and blocks GoTrue's account administration. The database listens on the server's loopback address, so the owner reaches it through an SSH tunnel.
- **Secrets stay on the server**, in a `.env` file created there. The service-role key is used only by `voyager-user.sh`, inside the Docker network.
- **Sign-in attempts are rate-limited** per visitor address by GoTrue.
- **Pinned images.** Updates are deliberate, with a backup first.

## Portability

What made the move to the server small also keeps the next one small:

- No Supabase-only features: no Edge Functions, Storage, or Realtime. Only Auth, PostgREST, and Postgres.
- Plain SQL migrations and a tested dump and restore.
- One data-access layer: moving to a new address changes only the two `VITE_SUPABASE_*` values. Moving to new hardware behind the same address changes nothing in the frontend.
- The backend must be reachable over public HTTPS, because family members use the app outside the house.
