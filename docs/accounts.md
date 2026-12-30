# Accounts: invite, reset, and remove

The owner's runbook for FitIQ accounts (steps 2.4 and 8.3). Everything here is done with `voyager-user.sh` on the home server, so the service-role key never leaves it. Public signups are off (plan.md section 6): an account exists only if the owner creates it.

**Real family accounts only after the RLS test passes against the server** (`npm run test:rls`; see README).

Run the commands on the server:

```sh
ssh voyager
cd ~/apps/fitiq
```

Until the cutover to the server in 1.6.0 (#89), live accounts are still in the hosted Supabase project: use **Authentication → Users** in its dashboard instead.

## Email: none, on purpose

FitIQ sends no email. With 2 to 4 people, the owner creates each account with a temporary password and passes it on in person.

The app already supports invite and reset links, so an email sender can be added later: see [FV-9](future-versions.md#fv-9-email-sender-on-bobbyjoecooldev). **Settings → Change password** works either way.

## Add a family member

1. Create the account:

   ```sh
   ./voyager-user.sh add person@example.com
   ```

   It prints a temporary password once. To choose the password yourself (10 or more characters), add `--ask`.
2. Tell them the temporary password in person, not by text or email.
3. They sign in at <https://fitiq.bobbyjoecool.dev>, then go to **Settings → Change password** and choose their own.

A profile row is created automatically with imperial units (lb, in). They can change units and their display name in **Settings**.

## Forgotten password

They ask you, because "Forgot your password?" on the sign-in screen needs an email sender. Set a new temporary password, tell them in person, and have them change it in Settings:

```sh
./voyager-user.sh reset person@example.com
```

This also signs them out on every device. `--ask` works here too.

## Remove someone

Deleting an account deletes **everything they own**. Every table cascades from `auth.users` ([ADR 0001](adr/0001-delete-behavior.md)). There's no undo, so first ask whether they want their data: they can download it from **Settings** (CSV export, step 8.2).

```sh
./voyager-user.sh remove person@example.com
```

It shows how many rows they own and whether they asked for this in the app, then waits for you to type their email. Afterward it checks that nothing of theirs is left. Older backups still contain their data until you delete those.

### Deletion requests from the app

People can ask for their account to be deleted from **Settings → Delete my account** (step 8.3). That doesn't delete anything by itself: it records the request time on their profile, and they can cancel it until you act. To see pending requests, look at the `asked_to_be_deleted` column:

```sh
./voyager-user.sh list
```

Then follow **Remove someone** above, and let them know when it's done.

## The public demo account (step 9.1)

The README links to <https://fitiq.bobbyjoecool.dev/demo>, and the sign-in screen has a **Try the demo** button. Both sign visitors in to one shared account. It's an ordinary account with made-up data, and RLS keeps it out of every family account, just as for anyone else.

**Set up once:**

1. On the server, run `./voyager-user.sh add demo@bobbyjoecool.dev --ask` and type the password `try-fitiq-demo`. The app signs in with exactly these (`src/features/auth/demo.ts`), so they're public on purpose. Never reuse that password anywhere.
2. Seed it from your machine: copy `scripts/demo.env.example` to `scripts/demo.env`, fill in the API URL, publishable key, and the demo login, then run `npm run seed:demo`. It refuses any email without "demo" in it.
3. Optional, to reset it weekly: in **Settings → Secrets and variables → Actions**, add the variable `DEMO_EMAIL` and the secret `DEMO_PASSWORD`. The **Reseed demo account** workflow then runs every Monday, or on demand from the Actions tab.

**What a visitor can and can't do:** they see only the demo account's data. The app hides Change password and the deletion request for it, but someone could still change its password through the API. If the demo stops opening, run `./voyager-user.sh reset demo@bobbyjoecool.dev --ask` with the password above, then reseed. To take the demo down, remove the account.
