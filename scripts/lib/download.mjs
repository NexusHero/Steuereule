// What the data scripts (Hebesätze, Finanzämter, ELSTER lines, BMF reference values) share when they
// download an official file and write what they read from it (CodeQL #135-143):
// - they ask only hosts they name, over https, and refuse a redirect to any other host;
// - they write atomically (a temp file in the target directory, then a rename), so a failed run never
//   leaves half a file, and never follow a name someone else placed there;
// - a cache lives in a directory of the user, never under a fixed name in the shared temp directory.
import { randomUUID } from 'node:crypto'
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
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
    return parsed.protocol === 'https:' && parsed.username === '' && parsed.password === '' && hosts.includes(parsed.hostname)
  }
  if (!allowed(url)) throw new Error(`${url} is not an allowed source (https on ${hosts.join(', ')})`)
  const res = await fetchImpl(url, init)
  if (res.url && !allowed(res.url)) throw new Error(`${url} redirected to ${res.url}, which is not an allowed source`)
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
  return res
}

/** Writes `data` to `file` through a temp file in the same directory and a rename. */
export function writeFileAtomic(file, data) {
  mkdirSync(path.dirname(file), { recursive: true })
  const temp = path.join(path.dirname(file), `.${path.basename(file)}.${randomUUID()}.tmp`)
  try {
    // `wx`: the temp name is new; an existing file of that name (or a link) is never written through.
    writeFileSync(temp, data, { flag: 'wx', mode: 0o644 })
    renameSync(temp, file)
  } catch (error) {
    rmSync(temp, { force: true })
    throw error
  }
}

/** `$XDG_CACHE_HOME/steuereule/<name>` (default `~/.cache/…`), created for this user only. */
export function userCacheDir(name, env = process.env) {
  const dir = path.join(env.XDG_CACHE_HOME || path.join(homedir(), '.cache'), 'steuereule', name)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  return dir
}
