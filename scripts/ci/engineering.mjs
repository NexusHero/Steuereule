import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { realpathSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { relative, isAbsolute, sep } from 'node:path'
import { checkLayers } from './layers.mjs'
import { checkBundle } from './web-budget.mjs'

export function regressions(baseline, current) {
  return Object.keys(current).filter(key => current[key].some((value, i) => value > (baseline[key]?.[i] ?? 0)))
}

export function reductions(baseline, current) {
  return regressions(current, baseline)
}

function measurementRoot(directory) {
  const resolved = realpathSync(directory)
  for (const allowed of [new URL('../../', import.meta.url), tmpdir()]) {
    const child = relative(realpathSync(allowed), resolved)
    if (child && !isAbsolute(child) && child !== '..' && !child.startsWith('..' + sep)) return resolved
  }
  throw new Error('Expected a directory inside the checkout or temporary directory')
}

export function complexity(directory) {
  const sources = ['apps/api/src', 'apps/mobile-web/src', 'packages/core/src', 'packages/tarif/src']
  const root = new URL('../../', import.meta.url)
  const cli = fileURLToPath(new URL('node_modules/oxlint/bin/oxlint', root))
  const config = fileURLToPath(new URL('./complexity.json', import.meta.url))
  const result = spawnSync(process.execPath, [cli, '-c', config, '-f', 'json', ...(directory ? ['.'] : sources)], {
    cwd: directory ? measurementRoot(directory) : root, encoding: 'utf8',
  })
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
  return Object.fromEntries(Object.keys(counts).sort((a, b) => a.localeCompare(b, 'en')).map(key => [key, counts[key].sort((a,b) => b-a)]))
}

if (import.meta.main) {
  const mode = process.argv[2]
  if (mode === 'bundle') checkBundle()
  else if (mode === 'measure') {
    if (process.argv.length !== 3) {
      console.error('measure does not accept a directory')
      process.exit(1)
    }
    console.log(JSON.stringify(complexity(), null, 2))
  }
  else if (mode === 'check') {
    try {
      const problems = checkLayers()
      if (problems.length) {
        console.error(problems.join('\n'))
        process.exit(1)
      }
    } catch (error) {
      console.error(error.message)
      process.exit(1)
    }
    const baseline = JSON.parse(readFileSync(new URL('./complexity-baseline.json', import.meta.url)))
    const current = complexity()
    const failures = regressions(baseline, current)
    if (failures.length) throw new Error(failures.map(key => key + ' ' + current[key]).join('\n'))
    const improved = reductions(baseline, current)
    if (improved.length) {
      throw new Error('Tighten the baseline with node scripts/ci/engineering.mjs measure for ' + improved.join(', '))
    }
    console.log('No new complexity or function length violations')
  } else throw new Error('Expected check, measure or bundle')
}
