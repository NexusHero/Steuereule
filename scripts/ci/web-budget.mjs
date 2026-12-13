import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'

// 2026-12-13: 1,350,510 gzip bytes on the review baseline, rounded up to 1 kB.
// ADR-0131 tracks the next reduction independently of the current guard.
const MAX_INITIAL_BYTES = 1_351_000

export function initialScripts(html) {
  const scripts = [...html.matchAll(/<script\b[^>]*\bsrc=["']\/?([^"']+)["']/gi)].map(match => match[1])
  if (!scripts.length) throw new Error('Missing web entry point')
  return scripts
}

export function checkBundle() {
  const root = 'apps/mobile-web/dist/'
  const scripts = initialScripts(readFileSync(root + 'index.html', 'utf8'))
  const size = scripts.reduce((sum, path) => sum + gzipSync(readFileSync(root + path)).length, 0)
  console.log('Initial JS (gzip bytes)', size)
  if (size > MAX_INITIAL_BYTES) throw new Error('Initial JavaScript exceeds 1,351,000 bytes')
}
