// Stryker for the changed lines of a pull request (scripts/ci/mutation-diff.mjs, Quality job
// `correctness: mutation testing (changed core lines)`): the settings of stryker.config.json, with `mutate` taken from
// STRYKER_MUTATE (comma-separated `file:start-end` ranges), no score threshold (the result is shown as warnings on the
// lines, not as a gate) and a report of its own.
import { readFileSync } from 'node:fs'

const base = JSON.parse(readFileSync(new URL('./stryker.config.json', import.meta.url), 'utf8'))
const ranges = (process.env.STRYKER_MUTATE ?? '').split(',').filter(Boolean)
if (ranges.length === 0) throw new Error('STRYKER_MUTATE is empty: no changed lines to mutate')

delete base.$schema
delete base._comment
export default {
  ...base,
  mutate: ranges,
  reporters: ['clear-text', 'json'],
  jsonReporter: { fileName: 'reports/mutation-diff/mutation.json' },
  thresholds: { ...base.thresholds, break: null },
}
