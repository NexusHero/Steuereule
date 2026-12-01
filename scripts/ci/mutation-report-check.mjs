// After the Stryker gate (Quality job `correctness: mutation testing (core tariff + estimate)`): the report must hold
// every file stryker.config.json mutates, each with mutants. A renamed or moved file makes Stryker mutate nothing and
// still exit 0 with no score to fall below; this turns that into a failure.
// Usage: node scripts/ci/mutation-report-check.mjs < packages/core/reports/mutation/mutation.json
// The configuration is read from its fixed place; the script opens no path it is given.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/** The files of `mutate` that the report lacks or that have no mutants in it. */
export function missingMutants(config, report) {
  const files = report.files ?? {}
  return (config.mutate ?? []).filter((file) => !((files[file]?.mutants?.length ?? 0) > 0))
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const config = JSON.parse(readFileSync(new URL('../../packages/core/stryker.config.json', import.meta.url), 'utf8'))
  const missing = missingMutants(config, JSON.parse(readFileSync(0, 'utf8')))
  if (missing.length > 0) {
    console.log(`::error::Stryker mutated nothing in: ${missing.join(', ')} (renamed or moved? update stryker.config.json)`)
    process.exit(1)
  }
  console.log(`mutation report: every mutated file has mutants (${config.mutate.join(', ')})`)
}
