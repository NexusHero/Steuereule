import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'

export function regressions(baseline, current) {
  return Object.keys(current).filter(key => current[key].some((value, i) => value > (baseline[key]?.[i] ?? 0)))
}

function complexity() {
  const sources = ['apps/api/src', 'apps/mobile-web/src', 'packages/core/src', 'packages/tarif/src']
  const result = spawnSync('node_modules/.bin/oxlint', ['-c', 'scripts/ci/complexity.json', '-f', 'json', ...sources], { encoding: 'utf8' })
  if (![0, 1].includes(result.status)) throw result.error ?? new Error(result.stderr)
  const { diagnostics, number_of_files: files } = JSON.parse(result.stdout)
  if (!Number.isInteger(files) || files <= 0 || (result.status && !diagnostics.length)) throw new Error('Empty lint result')
  const counts = {}
  for (const { filename, code, message } of diagnostics) {
    if (/\.(test|spec)\./.test(filename)) continue
    const match = /complexity of (\d+)|too many lines \((\d+)\)/.exec(message)
    if (!match) throw new Error(message)
    const key = filename + ' ' + code
    counts[key] ??= []
    counts[key].push(Number(match[1] ?? match[2]))
  }
  return Object.fromEntries(Object.keys(counts).sort().map(key => [key, counts[key].sort((a,b) => b-a)]))
}

export function initialScripts(html) {
  const scripts = [...html.matchAll(/<script\b[^>]*\bsrc=["']\/?([^"']+)["']/gi)].map(match => match[1])
  if (!scripts.length) throw new Error('Missing web entry point')
  return scripts
}

function checkBundle() {
  const root = 'apps/mobile-web/dist/'
  const scripts = initialScripts(readFileSync(root + 'index.html', 'utf8'))
  const size = scripts.reduce((sum, path) => sum + gzipSync(readFileSync(root + path)).length, 0)
  console.log('Initial JS (gzip bytes)', size)
  if (size > 1351000) throw new Error('Initial JavaScript exceeds 1,351,000 bytes')
}

if (import.meta.main) {
  const mode = process.argv[2]
  if (mode === 'bundle') checkBundle()
  else if (mode === 'measure') console.log(JSON.stringify(complexity(), null, 2))
  else if (mode === 'check') {
    const baseline = JSON.parse(readFileSync(new URL('./complexity-baseline.json', import.meta.url)))
    const current = complexity()
    const failures = regressions(baseline, current)
    if (failures.length) throw new Error(failures.map(key => key + ' ' + current[key]).join('\n'))
    console.log('No new complexity or function length violations')
  } else throw new Error('Expected check, measure or bundle')
}
