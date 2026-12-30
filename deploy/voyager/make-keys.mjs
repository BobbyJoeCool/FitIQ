#!/usr/bin/env node
/**
 * Generates the database password, signing secret and API keys for FitIQ's
 * self-hosted backend.
 *
 *   node make-keys.mjs [path/to/.env]     (default: .env in the current folder)
 *
 * Fills in POSTGRES_PASSWORD, JWT_SECRET, ANON_KEY and SERVICE_ROLE_KEY in an
 * existing .env file. A database password that's already there is kept.
 * Run it on the server, so the secrets are created there and go nowhere else.
 * It never prints them, and it refuses to touch a file that already has a
 * signing secret or API key. Uses only Node's standard library, so there's nothing to install.
 */
import { createHmac, randomBytes } from 'node:crypto'
import { readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/** The settings that must never be replaced once they have a value. */
const KEY_NAMES = ['JWT_SECRET', 'ANON_KEY', 'SERVICE_ROLE_KEY']

/** How long the API keys last. Replacing them means redeploying the site, so: 10 years. */
const KEY_LIFETIME_SECONDS = 10 * 365 * 24 * 60 * 60

/**
 * Signs a JSON Web Token with HS256.
 *
 * @param {object} payload - Claims to put in the token.
 * @param {string} secret - Shared signing secret.
 * @returns {string} The token, as `header.payload.signature`.
 */
export function signJwt(payload, secret) {
  /**
   * Encodes an object the way a JWT stores its parts.
   *
   * @param {object} part - Header or payload.
   * @returns {string} Base64url-encoded JSON.
   */
  const encode = (part) => Buffer.from(JSON.stringify(part)).toString('base64url')
  const body = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(payload)}`
  return `${body}.${createHmac('sha256', secret).update(body).digest('base64url')}`
}

/**
 * Creates a new secret and the two API keys signed with it.
 *
 * @param {number} [now] - Issue time in seconds since 1970. Defaults to the current time.
 * @returns {{ JWT_SECRET: string, ANON_KEY: string, SERVICE_ROLE_KEY: string }} The new values.
 */
export function makeKeys(now = Math.floor(Date.now() / 1000)) {
  const secret = randomBytes(48).toString('hex')
  const claims = { iss: 'fitiq', iat: now, exp: now + KEY_LIFETIME_SECONDS }
  return {
    JWT_SECRET: secret,
    ANON_KEY: signJwt({ role: 'anon', ...claims }, secret),
    SERVICE_ROLE_KEY: signJwt({ role: 'service_role', ...claims }, secret),
  }
}

/**
 * Checks whether a setting has a value.
 *
 * @param {string} text - Contents of a .env file.
 * @param {string} name - The setting's name.
 * @returns {boolean} False when it's missing or empty.
 */
function isSet(text, name) {
  // [ \t] instead of \s: \s also matches line breaks, which would make an empty
  // setting look like it holds the next line's text.
  return new RegExp(`^[ \\t]*(?:export[ \\t]+)?${name}[ \\t]*=[ \\t]*[^\\s#]`, 'm').test(text)
}

/**
 * Puts the keys into the text of a .env file, leaving every other line alone.
 *
 * @param {string} text - Current contents of the file.
 * @param {Record<string, string>} keys - Values from {@link makeKeys}, and optionally
 *   POSTGRES_PASSWORD, which is skipped if the file already has one.
 * @returns {string} The new contents. Settings missing from the file are added at the end.
 * @throws {Error} If the signing secret or an API key already has a value.
 */
export function fillEnv(text, keys) {
  const taken = KEY_NAMES.filter((name) => isSet(text, name))
  if (taken.length) {
    throw new Error(
      `${taken.join(', ')} already set. Nothing was changed: new keys would sign everyone out and break the live site.`,
    )
  }
  let result = text
  for (const name of Object.keys(keys)) {
    // Only the database password can still be set here, and it stays: Postgres
    // may already be using it.
    if (isSet(text, name)) continue
    const line = `${name}=${keys[name]}`
    const empty = new RegExp(`^[ \\t]*(?:export[ \\t]+)?${name}[ \\t]*=.*$`, 'm')
    if (empty.test(result)) {
      result = result.replace(empty, line)
    } else {
      if (result && !result.endsWith('\n')) result += '\n'
      result += `${line}\n`
    }
  }
  return result
}

/**
 * Fills in the password and keys in a .env file. Reads and rewrites the file.
 *
 * @param {string} path - The .env file to update. It must already exist.
 * @returns {void}
 * @throws {Error} If the file can't be read or written, or already has keys.
 */
export function updateEnvFile(path) {
  // Written in place, not through a temporary file, so the file keeps its owner
  // and its private permissions even when this runs as root in a container.
  // The password is hex because it goes inside connection URLs.
  const password = randomBytes(24).toString('hex')
  const text = readFileSync(path, 'utf8')
  writeFileSync(path, fillEnv(text, { POSTGRES_PASSWORD: password, ...makeKeys() }))
}

// Run only when started directly, not when the tests import this file.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const path = process.argv[2] ?? '.env'
  try {
    updateEnvFile(path)
    console.log(`Filled in the secrets in ${path}. Save a copy in your password manager.`)
  } catch (error) {
    console.error(`make-keys: ${error.message}`)
    process.exitCode = 1
  }
}
