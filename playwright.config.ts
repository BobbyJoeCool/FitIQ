import { execSync } from 'node:child_process'
import { defineConfig, devices } from '@playwright/test'

/**
 * End-to-end tests (step 8.1) against the LOCAL Supabase stack only, built
 * from the migrations. No real data: the suite creates its own test users.
 * Start the stack first: `npm run db:start`.
 *
 * `npm run test:e2e:voyager` runs the same tests against a throwaway copy of the
 * server's stack, by setting E2E_API_URL, E2E_PUBLISHABLE_KEY and E2E_PORT.
 */

/**
 * Reads the Supabase CLI stack's address and keys. Runs `supabase status`.
 *
 * @returns The settings it prints, by name.
 * @throws If the stack isn't running.
 */
function localStack(): Record<string, string> {
  let out: string
  try {
    out = execSync('npx supabase status -o env', {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
  } catch {
    throw new Error('The local Supabase stack is not running. Start it with `npm run db:start`.')
  }
  return Object.fromEntries(
    out
      .split('\n')
      .map((line) => line.match(/^([A-Z_]+)="?(.*?)"?$/))
      .filter((m): m is RegExpMatchArray => m !== null)
      .map((m) => [m[1], m[2]]),
  )
}

// With an address already given, there's no CLI stack to ask. That also leaves
// E2E_SECRET_KEY unset, so global setup doesn't try to create the users.
const stack: Record<string, string | undefined> = process.env.E2E_API_URL
  ? { API_URL: process.env.E2E_API_URL, PUBLISHABLE_KEY: process.env.E2E_PUBLISHABLE_KEY }
  : localStack()
if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(stack.API_URL ?? '')) {
  throw new Error('E2E tests only run against a local stack.')
}
process.env.E2E_API_URL = stack.API_URL
process.env.E2E_PUBLISHABLE_KEY = stack.PUBLISHABLE_KEY ?? stack.ANON_KEY
// Local-only admin key, used by global setup to create the test users. Set only
// when there is one: Node turns undefined into the text "undefined".
const secretKey = stack.SECRET_KEY ?? stack.SERVICE_ROLE_KEY
if (secretKey) process.env.E2E_SECRET_KEY = secretKey

const PORT = Number(process.env.E2E_PORT ?? 4174)

export default defineConfig({
  testDir: 'tests/e2e',
  globalSetup: './tests/e2e/global-setup.ts',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    ...devices['Pixel 7'],
    // Let page.route() see every request (the service worker would hide them).
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `npx vite build --outDir dist-e2e --emptyOutDir && npx vite preview --outDir dist-e2e --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      VITE_SUPABASE_URL: process.env.E2E_API_URL,
      VITE_SUPABASE_PUBLISHABLE_KEY: process.env.E2E_PUBLISHABLE_KEY,
      BASE_PATH: '/',
    },
  },
})
