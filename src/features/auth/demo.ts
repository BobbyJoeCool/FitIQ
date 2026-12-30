/**
 * The shared public demo account (step 9.1). Its login is public on purpose: it's
 * an ordinary account with made-up data, and row-level security keeps it out of
 * everyone else's. docs/accounts.md covers setting it up and resetting it.
 */
export const DEMO_LOGIN = { email: 'demo@bobbyjoecool.dev', password: 'try-fitiq-demo' }

/** Shown when the demo can't be opened, whatever the reason. */
export const DEMO_ERROR = "The demo isn't available right now. Try again in a few minutes."

/**
 * Checks whether an account is the shared demo.
 *
 * @param email - The account's email, if anyone is signed in.
 * @returns True for the demo account.
 */
export function isDemoAccount(email: string | undefined): boolean {
  return email?.toLowerCase() === DEMO_LOGIN.email
}
