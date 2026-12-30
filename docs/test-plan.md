# Test Plan — FitIQ

**Issue:** #93 · **Status:** planned · **Written:** 2026-11-18

## Where things stand

FitIQ already has the testing pieces in place; this plan fills the gaps.

- **Unit tests (Vitest + Testing Library):** 35 test files covering auth, the app shell, exercises (filtering, detail, history, custom exercises, video), plans (format, plan files, import, starter plans), workouts (set fields, timer steps, workout math), progress math and pages, settings (CSV export, sound), and `lib/` (CSV, units, validation, entry validation, rest, sound, the catalog, data errors, the Supabase client).
- **RLS test:** `npm run test:rls` checks two accounts can't see each other's rows.
- **E2E (Playwright, local Supabase stack only):** `tests/e2e/v1.spec.ts` has two tests: user A plans, logs and finishes a workout, then logs a weigh-in; user B can't see any of it.

## Gaps

**Unit:**

- `src/lib/data/` (the only layer allowed to call Supabase): `auth`, `customExercises`, `exercises`, `health`, `plans`, `profiles`, `sessions`, `tracking`, `exerciseTypes` have no tests.
- Hooks: `useAsync`, `useCountdown`, `useInstallPrompt`, `useMediaQuery`, `useOnlineStatus`, `useReturnTo`, `useWakeLock`.
- Charts: `LineChart`, `ColumnChart`, `useWidth` (only `scale.ts` is tested).
- Pages with no test of their own: `DashboardPage`, `CardioPage`, `WeightPage`, `MeasurementsPage`, `HistoryPage`, `SessionDetailPage`, `StartWorkout`/`useStartWorkout`, `ActiveWorkout`, `NotFoundPage`, `OfflineBanner`.
- `lib/`: `cardioActivities`, `download`, `exerciseVocabulary`, `measurementTypes`.

**E2E:** the two tests cover one happy path and data isolation. Most screens have no E2E: sign-in errors and password reset, exercise browsing and filters, custom exercises, starter plans, plan import, plan editing, workout history and session detail, cardio, measurements, exercise progress, settings (units, sound, CSV export, delete account), offline banner, and the phone layout.

## Tooling

No new tools. Unit tests stay in Vitest next to their modules (`npm test`); E2E stays in Playwright under `tests/e2e/` against the local Supabase stack (`npm run db:start`, then `npm run test:e2e`).

## Unit tests to write

1. `lib/data/*`: with the Supabase client mocked, each function calls the right table and filters, maps rows to app types, and turns Supabase errors into the app's error type (`errors.ts`). `sessions` and `tracking` get the most cases (start, log set, finish, delete).
2. Hooks: `useCountdown` with fake timers (start, pause, finish, reset); `useOnlineStatus` reacting to online/offline events; `useWakeLock` when the API is missing; `useInstallPrompt` with a fake `beforeinstallprompt`; `useReturnTo` keeping a safe in-app path and rejecting outside URLs; `useAsync` loading, success, error and stale-response handling.
3. Charts: render with no data, one point and many points; axis labels; resize via `useWidth`.
4. Pages (with `renderRoute` and the data layer mocked): Dashboard summary cards; Cardio log and validation; Weight and Measurements entry with unit conversion and validation; History list and empty state; Session Detail; Start/Active Workout (rest timer, finish, discard); 404.
5. `lib/` helpers: `cardioActivities`, `measurementTypes` and `exerciseVocabulary` lookups; `download` builds the right file name and type.

## E2E tests to write

Split `v1.spec.ts` into one spec per area as it grows. New specs, each using the existing test users:

1. `auth.spec.ts`: wrong password message; forgot-password flow up to the email step (local Supabase's Inbucket/Mailpit catches the email; the Voyager stack sends none, so there the test stops at the on-screen message); sign out.
2. `exercises.spec.ts`: search and filter the catalog; open an exercise; create and edit a custom exercise; archive it, which hides it from normal search, and restore it (custom exercises can't be deleted, see ADR 0001).
3. `plans.spec.ts`: copy a starter plan; import a plan file (fixture), including an invalid file; edit, reorder and delete plan exercises; delete a plan.
4. `workout.spec.ts`: start from a plan and empty; log weighted, bodyweight and timed sets; rest timer; discard a workout; history and session detail.
5. `cardio.spec.ts`: log a cardio activity; it appears on the dashboard and in progress.
6. `progress.spec.ts`: weigh-ins and measurements with unit switching; exercise progress chart after two sessions.
7. `settings.spec.ts`: change units and sound settings; export CSV (check the download); request account deletion.
8. `offline.spec.ts`: go offline (Playwright `context.setOffline`) and see the banner; coming back online clears it.
9. `mobile.spec.ts`: the main screens at a phone viewport, including the active workout.

## Order of work

1. Claude writes the `lib/data` tests.
2. Claude writes the hook and chart tests.
3. Claude writes the page tests for the screens listed above.
4. Claude writes the E2E specs in the order above, splitting `v1.spec.ts` as it goes.
5. Claude updates `CLAUDE.md` if any command changes.

## Done when

- `npm test`, `npm run test:rls` and `npm run test:e2e` pass.
- Every route in `src/app/routes.tsx` is reached by at least one E2E test.
