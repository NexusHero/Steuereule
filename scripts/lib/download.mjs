// What the data scripts (Hebesätze, Finanzämter, ELSTER lines, BMF reference values) share when they
// download an official file and write what they read from it (CodeQL #135-143):
// - they ask only hosts they name, over https, and refuse a redirect to any other host;
// - they write atomically (a temp file in the target directory, then a rename), so a failed run never
//   leaves half a file, and never follow a name someone else placed there;
// - a cache lives in a directory of the user, never under a fixed name in the shared temp directory.
import { mkdirSync } from 'node:fs'
export { readBounded } from './read-bounded.mjs'
export { writeFileAtomic } from './write-file-atomic.mjs'
import { homedir } from 'node:os'
import path from 'node:path'

/**
 * `fetch` limited to `https://` URLs on one of `hosts`, before and after redirects.
 * @param {string | URL} url
 * @param {{ hosts: readonly string[], init?: RequestInit, fetchImpl?: typeof fetch }} options
 * @returns {Promise<Response>} an ok response
 */
export async function fetchAllowed(url, { hosts, init = {}, fetchImpl = fetch }) {
  const allowed = (candidate) => {
    const parsed = new URL(candidate)
    return parsed.protocol === 'https:' && parsed.username === '' && parsed.password === '' && !parsed.port && hosts.includes(parsed.hostname)
  }
  if (!allowed(url)) throw new Error(`${url} is not an allowed source (https on ${hosts.join(', ')})`)
  let current = new URL(url)
  let headers = new Headers(init.headers)
  for (let hop = 0; hop <= 5; hop++) {
    // Check each destination before making the request. The final response URL alone
    // cannot tell us whether an intermediate host received a request or a cookie.
    const res = await fetchImpl(current.href, { ...init, headers, redirect: 'manual' })
    if (res.url && !allowed(res.url)) throw new Error(`${url} redirected to ${res.url}, which is not an allowed source`)
    if (res.ok) return res
    await res.body?.cancel()
    const location = res.headers.get('location')
    if (![301, 302, 303, 307, 308].includes(res.status) || !location || !['GET', 'HEAD'].includes((init.method ?? 'GET').toUpperCase())) {
      throw new Error(`${url}: HTTP ${res.status}`)
    }
    const next = new URL(location, current)
    if (!allowed(next)) throw new Error(`${url} redirected to ${next}, which is not an allowed source`)
    if (next.origin !== current.origin) {
      // Only public request metadata may cross origins. Custom API keys must stay on the original host.
      const clean = new Headers()
      for (const name of ['user-agent', 'accept', 'accept-language']) {
        const value = headers.get(name)
        if (value !== null) clean.set(name, value)
      }
      headers = clean
    }
    current = next
  }
  throw new Error(`${url}: too many redirects`)
}

/** `$XDG_CACHE_HOME/steuereule/<name>` (default `~/.cache/…`), created for this user only. */
export function userCacheDir(name, env = process.env) {
  const dir = path.join(env.XDG_CACHE_HOME || path.join(homedir(), '.cache'), 'steuereule', name)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  return dir
}
