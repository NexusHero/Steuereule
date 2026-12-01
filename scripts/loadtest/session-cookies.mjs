// The session cookies of the many-user load test (CodeQL #125). They come from a file that
// apps/api/scripts/loadtest-seed.ts writes for a throwaway database, and are sent as Cookie headers:
// each line must be exactly one cookie (RFC 6265 name and value, no separators, no line break), and
// they go only to an API on this machine.

const COOKIE = /^[A-Za-z0-9!#$&'*+.^_`|~-]+=[\x21\x23-\x2B\x2D-\x3A\x3C-\x5B\x5D-\x7E]+$/
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

/** One cookie per non-empty line; throws on a line that is not exactly one cookie. */
export function readSessionCookies(text) {
  const lines = text.split('\n')
  const cookies = []
  lines.forEach((line, index) => {
    if (line === '') return
    if (!COOKIE.test(line)) throw new Error(`cookie file, line ${index + 1}: not a single name=value cookie`)
    cookies.push(line)
  })
  return cookies
}

/** Throws unless `url` is an http(s) address of this machine. */
export function assertLocalTarget(url) {
  const parsed = URL.canParse(url) ? new URL(url) : null
  if (!parsed || !['http:', 'https:'].includes(parsed.protocol) || !LOCAL_HOSTS.has(parsed.hostname)) {
    throw new Error(`--url ${url}: the seeded sessions are sent only to an API on this machine (localhost, 127.0.0.1, [::1])`)
  }
}
