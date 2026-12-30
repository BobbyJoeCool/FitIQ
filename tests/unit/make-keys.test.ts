// @vitest-environment node
/** Tests for deploy/voyager/make-keys.mjs, the server's key generator. */
import { spawnSync } from 'node:child_process'
import { createHmac } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fillEnv, makeKeys } from '../../deploy/voyager/make-keys.mjs'
import { isSecretKey, readSupabaseConfig } from '../../src/lib/supabase'

const SCRIPT = resolve('deploy/voyager/make-keys.mjs')
const EXAMPLE = readFileSync('deploy/voyager/.env.example', 'utf8')

/**
 * Checks a token's signature independently of the script's own signing code.
 *
 * @param token - The JWT to check.
 * @param secret - The secret it should be signed with.
 * @returns The token's claims.
 * @throws If the signature doesn't match.
 */
function verify(token: string, secret: string) {
  const [header, payload, signature] = token.split('.')
  const expected = createHmac('sha256', secret).update(`${header}.${payload}`).digest('base64url')
  if (signature !== expected) throw new Error('Bad signature')
  expect(JSON.parse(Buffer.from(header, 'base64url').toString())).toEqual({
    alg: 'HS256',
    typ: 'JWT',
  })
  return JSON.parse(Buffer.from(payload, 'base64url').toString())
}

/**
 * Reads one setting out of .env text.
 *
 * @param text - Contents of a .env file.
 * @param name - The setting's name.
 * @returns Its value, or undefined when the setting is missing.
 */
function setting(text: string, name: string) {
  return text.match(new RegExp(`^${name}=(.*)$`, 'm'))?.[1]
}

describe('makeKeys', () => {
  it('signs both keys with the secret, with the right roles and a 10-year life', () => {
    const now = 1_800_000_000
    const keys = makeKeys(now)
    const exp = now + 10 * 365 * 24 * 60 * 60
    expect(verify(keys.ANON_KEY, keys.JWT_SECRET)).toMatchObject({ role: 'anon', iat: now, exp })
    expect(verify(keys.SERVICE_ROLE_KEY, keys.JWT_SECRET)).toMatchObject({
      role: 'service_role',
      exp,
    })
    expect(() => verify(keys.ANON_KEY, 'another secret')).toThrow('Bad signature')
  })

  it('makes a new secret every time', () => {
    expect(makeKeys().JWT_SECRET).not.toBe(makeKeys().JWT_SECRET)
  })

  it('makes an anon key the frontend accepts and a service key it refuses', () => {
    const keys = makeKeys()
    const url = 'https://fitiq-api.example.com'
    expect(
      readSupabaseConfig({ VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: keys.ANON_KEY }),
    ).toEqual({ ok: true, url, publishableKey: keys.ANON_KEY })
    expect(isSecretKey(keys.SERVICE_ROLE_KEY)).toBe(true)
  })
})

describe('fillEnv', () => {
  const keys = { JWT_SECRET: 'new-secret', ANON_KEY: 'new-anon', SERVICE_ROLE_KEY: 'new-service' }

  it('fills in .env.example and changes nothing else', () => {
    const filled = fillEnv(EXAMPLE, keys)
    for (const [name, value] of Object.entries(keys)) expect(setting(filled, name)).toBe(value)
    const others = (text: string) =>
      text.split('\n').filter((line) => !/^(JWT_SECRET|ANON_KEY|SERVICE_ROLE_KEY)=/.test(line))
    expect(others(filled)).toEqual(others(EXAMPLE))
  })

  it('adds missing settings, even without a final line break', () => {
    expect(fillEnv('A=1', keys)).toBe(
      'A=1\nJWT_SECRET=new-secret\nANON_KEY=new-anon\nSERVICE_ROLE_KEY=new-service\n',
    )
  })

  it('fills in an empty database password but keeps one that is already set', () => {
    const all = { POSTGRES_PASSWORD: 'new-password', ...keys }
    expect(setting(fillEnv(EXAMPLE, all), 'POSTGRES_PASSWORD')).toBe('new-password')
    const kept = fillEnv('POSTGRES_PASSWORD=in-use\nJWT_SECRET=\n', all)
    expect(kept).not.toContain('new-password')
    expect(setting(kept, 'POSTGRES_PASSWORD')).toBe('in-use')
    expect(setting(kept, 'JWT_SECRET')).toBe('new-secret')
  })

  it.each([
    'JWT_SECRET=old',
    'JWT_SECRET="old"',
    'JWT_SECRET = old',
    'export JWT_SECRET=old',
    'JWT_SECRET=\nANON_KEY=old',
    'SERVICE_ROLE_KEY=old',
  ])('refuses to overwrite an existing value: %j', (text) => {
    expect(() => fillEnv(text, keys)).toThrow(/already set/)
  })
})

describe('running the script', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'fitiq-keys-'))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('fills the file once, prints no secrets, and leaves it alone the second time', () => {
    const path = join(dir, '.env')
    writeFileSync(path, EXAMPLE, { mode: 0o600 })

    const first = spawnSync(process.execPath, [SCRIPT, path], { encoding: 'utf8' })
    expect(first.status).toBe(0)
    const filled = readFileSync(path, 'utf8')
    const secret = setting(filled, 'JWT_SECRET')!
    expect(verify(setting(filled, 'ANON_KEY')!, secret).role).toBe('anon')
    // Only hex, since it goes inside connection URLs.
    expect(setting(filled, 'POSTGRES_PASSWORD')).toMatch(/^[0-9a-f]{48}$/)
    expect(first.stdout).not.toContain(setting(filled, 'POSTGRES_PASSWORD'))
    expect(first.stdout).not.toContain(secret)
    expect(first.stdout).not.toContain(setting(filled, 'SERVICE_ROLE_KEY'))
    expect(statSync(path).mode & 0o777).toBe(0o600)

    const second = spawnSync(process.execPath, [SCRIPT, path], { encoding: 'utf8' })
    expect(second.status).toBe(1)
    expect(second.stderr).toMatch(/already set/)
    expect(readFileSync(path, 'utf8')).toBe(filled)
  })

  it('fails clearly when the file is missing', () => {
    const run = spawnSync(process.execPath, [SCRIPT, join(dir, 'nope')], { encoding: 'utf8' })
    expect(run.status).toBe(1)
    expect(run.stderr).toMatch(/make-keys: ENOENT/)
  })
})
