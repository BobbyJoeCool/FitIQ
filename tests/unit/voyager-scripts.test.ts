// @vitest-environment node
/**
 * Safety tests for the Voyager shell scripts. `docker` and `npx` are replaced by
 * stand-ins that only record how they were called, so no database is involved.
 */
import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createServer, type AddressInfo, type Server } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const DB_PASSWORD = 'database-password-for-tests'
const SERVICE_KEY = 'service-role-key-for-tests'
const DUMP = `COPY "auth"."users" ("id") FROM stdin;\n1\n\\.\n-- PostgreSQL database dump complete\n`

let dir: string
let tunnel: Server

/**
 * Writes an executable stand-in that logs its arguments, then runs `body`.
 *
 * @param name - Command to replace.
 * @param body - Bash to run after logging.
 */
function stub(name: string, body = '') {
  const path = join(dir, 'bin', name)
  writeFileSync(path, `#!/usr/bin/env bash\necho "${name} $*" >> "${dir}/calls.log"\n${body}\n`)
  chmodSync(path, 0o755)
}

/**
 * Runs a script from the temporary copy of the repo.
 *
 * @param script - Path of the script, relative to the copy.
 * @param args - Its arguments.
 * @param input - What to type on standard input.
 * @returns The exit code and everything it printed.
 */
function run(script: string, args: string[], input = '') {
  const result = spawnSync('bash', [join(dir, script), ...args], {
    input,
    encoding: 'utf8',
    env: { ...process.env, PATH: `${join(dir, 'bin')}:${process.env.PATH}` },
  })
  return { status: result.status, output: result.stdout + result.stderr }
}

/** Returns every recorded call to `docker` and `npx`, or '' when there were none. */
function calls() {
  const log = join(dir, 'calls.log')
  return existsSync(log) ? readFileSync(log, 'utf8') : ''
}

/**
 * Writes the laptop's settings file.
 *
 * @param port - Port the scripts should look for the tunnel on.
 */
function writeLocalEnv(port: number) {
  writeFileSync(
    join(dir, 'deploy/voyager/local.env'),
    `VOYAGER_DB_PORT=${port}\nVOYAGER_DB_PASSWORD=${DB_PASSWORD}\n`,
  )
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'fitiq-voyager-'))
  for (const folder of ['bin', 'supabase', 'deploy/voyager', 'backups/good']) {
    mkdirSync(join(dir, folder), { recursive: true })
  }
  cpSync('scripts', join(dir, 'scripts'), { recursive: true })
  cpSync('supabase/config.toml', join(dir, 'supabase/config.toml'))
  cpSync('deploy/voyager/compose.yaml', join(dir, 'deploy/voyager/compose.yaml'))
  writeFileSync(join(dir, 'backups/good/data.sql'), DUMP)
  writeFileSync(join(dir, 'scripts/.env'), `SERVICE_ROLE_KEY=${SERVICE_KEY}\n`)
  stub('docker')
  stub('npx')
  // Something must be listening for the scripts to believe the tunnel is open.
  tunnel = createServer((socket) => socket.destroy())
  await new Promise<void>((resolve) => tunnel.listen(0, '127.0.0.1', resolve))
  writeLocalEnv((tunnel.address() as AddressInfo).port)
})

afterEach(async () => {
  await new Promise((resolve) => tunnel.close(resolve))
  rmSync(dir, { recursive: true, force: true })
})

describe('backup.sh restore-voyager', () => {
  it.each(['', '\n', 'y\n', 'yes\n', 'Voyager\n', 'voyager please\n'])(
    'changes nothing when the answer is %j',
    (answer) => {
      const result = run('scripts/backup.sh', ['restore-voyager', 'backups/good'], answer)
      expect(result.status).toBe(1)
      expect(result.output).toContain('Nothing was changed')
      expect(calls()).toBe('')
    },
  )

  it('refuses a missing or unfinished dump', () => {
    mkdirSync(join(dir, 'backups/bad.incomplete'))
    writeFileSync(join(dir, 'backups/bad.incomplete/data.sql'), DUMP)
    for (const folder of ['backups/none', 'backups/bad.incomplete']) {
      const result = run('scripts/backup.sh', ['restore-voyager', folder], 'voyager\n')
      expect(result.status).toBe(1)
      expect(result.output).toContain('No finished dump')
    }
    expect(calls()).toBe('')
  })

  it('refuses a dump that was cut short after its rows', () => {
    writeFileSync(join(dir, 'backups/good/data.sql'), DUMP.split('-- PostgreSQL')[0])
    for (const command of ['restore-voyager', 'restore-local']) {
      const result = run('scripts/backup.sh', [command, 'backups/good'], 'voyager\n')
      expect(result.status).toBe(1)
      expect(result.output).toContain('cut short')
    }
    expect(calls()).toBe('')
  })

  it('replaces nothing when a table is missing from the dump', () => {
    const result = run('scripts/backup.sh', ['restore-voyager', 'backups/good'], 'voyager\n')
    expect(result.status).toBe(1)
    expect(result.output).toContain("doesn't hold every table")
    expect(calls()).not.toContain('--single-transaction')
  })

  it('stops before replacing anything when the columns differ', () => {
    stub('docker', 'echo "profiles.a_new_column"')
    const result = run('scripts/backup.sh', ['restore-voyager', 'backups/good'], 'voyager\n')
    expect(result.status).toBe(1)
    expect(result.output).toContain('> profiles.a_new_column')
    expect(result.output).toContain('Nothing was replaced')
    expect(calls()).not.toContain('--single-transaction')
  })

  it('keeps the database password off every command line', () => {
    run('scripts/backup.sh', ['restore-voyager', 'backups/good'], 'voyager\n')
    expect(calls()).toContain('npx supabase db push')
    expect(calls()).toContain('docker run')
    expect(calls()).not.toContain(DB_PASSWORD)
  })
})

describe('backup.sh dump', () => {
  // Finds the -f argument and writes a finished dump there, as the CLI would.
  const writeDump = `while [[ $# -gt 0 ]]; do [[ "$1" == -f ]] && printf '%s' '${DUMP}' > "$2"; shift; done`

  it('names the folder as a backup only when the dump is complete', () => {
    stub('npx', writeDump)
    const result = run('scripts/backup.sh', ['dump', 'voyager'])
    expect(result.status).toBe(0)
    expect(result.output).toContain('auth.users 1')
    expect(readdirSync(join(dir, 'backups'))).toContainEqual(expect.stringMatching(/-voyager$/))
    expect(calls()).not.toContain(DB_PASSWORD)
  })

  it.each([
    ['the CLI fails', 'exit 1'],
    ['the file is cut short', `${writeDump.replace('dump complete', 'dump')}`],
  ])('says it is not a backup when %s', (_, body) => {
    stub('npx', body)
    const result = run('scripts/backup.sh', ['dump', 'remote'])
    expect(result.status).not.toBe(0)
    expect(result.output).toContain('This is not a backup')
    expect(readdirSync(join(dir, 'backups'))).not.toContainEqual(expect.stringMatching(/-remote$/))
  })
})

describe('db-push-voyager.sh', () => {
  it('targets the tunnel and keeps the password off the command line', () => {
    expect(run('scripts/db-push-voyager.sh', ['--dry-run']).status).toBe(0)
    expect(calls()).toMatch(
      /npx supabase db push --remote=postgresql:\/\/postgres@127\.0\.0\.1:\d+/,
    )
    expect(calls()).toContain('--dry-run')
    expect(calls()).not.toContain(DB_PASSWORD)
  })

  it('explains a missing settings file and a closed tunnel', async () => {
    const { port } = tunnel.address() as AddressInfo
    await new Promise((resolve) => tunnel.close(resolve))
    expect(run('scripts/db-push-voyager.sh', []).output).toContain(`ssh -N -L ${port}:`)
    rmSync(join(dir, 'deploy/voyager/local.env'))
    expect(run('scripts/db-push-voyager.sh', []).output).toContain(
      'Missing deploy/voyager/local.env',
    )
    expect(calls()).toBe('')
  })
})

describe('voyager-user.sh', () => {
  it.each(['', 'someone', 'a b@example.com', `x'--@example.com`, 'a"@example.com'])(
    'refuses %j as an email',
    (email) => {
      const result = run('scripts/voyager-user.sh', ['add', email])
      expect(result.status).toBe(1)
      expect(result.output).toContain("isn't an email address")
      expect(calls()).toBe('')
    },
  )

  it('adds an account without putting the key or password on a command line', () => {
    // Answers "docker compose ps" with a container ID and the API call with 200.
    stub('docker', 'case "$*" in *"ps -q"*) echo abc ;; run*) cat > /dev/null; printf 200 ;; esac')
    const result = run('scripts/voyager-user.sh', ['add', 'New.Person@Example.com'])
    expect(result.status).toBe(0)
    expect(result.output).toContain('Added new.person@example.com')
    const password = result.output.match(/Temporary password: (\S+)/)![1]
    expect(password).toMatch(/^[a-z2-9]{16}$/)
    expect(calls()).not.toContain(password)
    expect(calls()).not.toContain(SERVICE_KEY)
  })

  it('keeps spaces at either end of a typed password', () => {
    // Saves what's sent to the auth service, so the password in it can be checked.
    stub(
      'docker',
      `case "$*" in *"ps -q"*) echo abc ;; run*) cat > "${dir}/request"; printf 200 ;; esac`,
    )
    const args = ['add', 'a@example.com', '--ask']
    expect(run('scripts/voyager-user.sh', args, '  spaced password  \n').status).toBe(0)
    expect(readFileSync(join(dir, 'request'), 'utf8')).toContain('  spaced password  ')
  })

  it('refuses a short password', () => {
    const result = run('scripts/voyager-user.sh', ['add', 'a@example.com', '--ask'], 'short\n')
    expect(result.status).toBe(1)
    expect(result.output).toContain('at least 10')
    expect(calls()).not.toContain('docker run')
  })

  it('deletes nothing unless the email is typed again', () => {
    stub('docker', 'echo some-id')
    const result = run('scripts/voyager-user.sh', ['remove', 'a@example.com'], 'yes\n')
    expect(result.status).toBe(1)
    expect(result.output).toContain('Nothing was deleted')
    expect(calls()).not.toContain('docker run')
  })
})
