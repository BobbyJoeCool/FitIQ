// @vitest-environment node
/** Tests for public/sw.js, run in a sandbox with stand-ins for the browser's caches. */
import { readFileSync } from 'node:fs'
import { createContext, runInContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

const SCOPE = 'https://fitiq.example.com/'

/**
 * Loads the service worker with some caches already on the device.
 *
 * @param existing - Names of the caches an earlier version left behind.
 * @returns The names of the caches now, the requests it saved while installing,
 *   and a function that fires one of its events and waits for it to finish.
 */
function loadWorker(existing: string[]) {
  const names = new Set(existing)
  const saved: Request[] = []
  const listeners: Record<string, (event: unknown) => void> = {}
  const caches = {
    open: async (name: string) => {
      names.add(name)
      return { addAll: async (requests: Request[]) => void saved.push(...requests) }
    },
    keys: async () => [...names],
    delete: async (name: string) => names.delete(name),
  }
  const self = {
    registration: { scope: SCOPE },
    addEventListener: (type: string, listener: (event: unknown) => void) => {
      listeners[type] = listener
    },
    skipWaiting: async () => undefined,
    clients: { claim: async () => undefined },
  }
  runInContext(
    readFileSync('public/sw.js', 'utf8'),
    createContext({ self, caches, URL, Request, Response, fetch }),
  )
  const fire = async (type: string) => {
    let done: unknown
    listeners[type]({ waitUntil: (work: unknown) => (done = work) })
    await done
  }
  return { names, saved, fire }
}

describe('service worker update', () => {
  it('drops the old shell but keeps the built files an offline launch needs', async () => {
    const worker = loadWorker(['fitiq-shell-v2', 'fitiq-assets-v2', 'fitiq-catalog-v1'])
    await worker.fire('install')
    await worker.fire('activate')
    expect([...worker.names].sort()).toEqual([
      'fitiq-assets-v2',
      'fitiq-catalog-v1',
      'fitiq-shell-v3',
    ])
  })

  it("fetches the page and icons fresh, not from the browser's own cache", async () => {
    const worker = loadWorker([])
    await worker.fire('install')
    expect(worker.saved.map((request) => request.url)).toEqual([
      SCOPE,
      `${SCOPE}manifest.webmanifest`,
      `${SCOPE}favicon.svg`,
      `${SCOPE}icons/icon-192.png`,
    ])
    expect(worker.saved.every((request) => request.cache === 'reload')).toBe(true)
  })
})
