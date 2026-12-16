// Mutation testing of a pull request's own change (Quality job `correctness: mutation testing (changed core lines)`):
// Stryker mutates only the lines the pull request added to packages/core/src, and every mutant no test kills is
// shown as a warning on that line of the pull request. Advisory, like a review comment: the gate on the score is the
// job `correctness: mutation testing (core tariff + estimate)`.
//
//   git diff -U0 <base>...HEAD -- packages/core/src | node scripts/ci/mutation-diff.mjs ranges
//       prints the Stryker mutate ranges (comma-separated), or nothing
//   node scripts/ci/mutation-diff.mjs annotate < mutation.json
//       prints one ::warning per surviving or uncovered mutant
// Both read stdin: the script starts no command and opens no path it is given.
import { appendFileSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const CORE = 'packages/core/'
/** Source files Stryker may mutate: TypeScript under src, no tests, benchmarks or test fixtures. */
const MUTABLE = /^packages\/core\/src\/(?!.*__fixtures__\/).*(?<!\.test|\.bench|\.d)\.ts$/

/** Stryker `file:start-end` ranges (relative to packages/core) of the lines a unified diff with -U0 adds. */
export function mutateRanges(diff) {
  const ranges = []
  let file = null
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ ')) {
      const path = line.slice(4).replace(/^b\//, '')
      file = MUTABLE.test(path) ? path.slice(CORE.length) : null
      continue
    }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line)
    if (hunk && file) {
      const start = Number(hunk[1])
      const count = hunk[2] === undefined ? 1 : Number(hunk[2])
      if (count > 0) ranges.push(`${file}:${start}-${start + count - 1}`)
    }
  }
  return ranges
}

// Keep all ranges of a file together so Stryker sees the same multiline mutations. Large
// diffs run on independent checkouts, with the largest files assigned first. The number of
// changed lines is a scheduling hint only. No ranges or static mutants are dropped.
export function mutationMatrix(ranges) {
  if (ranges.length === 0) return { include: [] }
  const files = new Map()
  let total = 0
  for (const range of ranges) {
    const match = /^(.+):(\d+)-(\d+)$/.exec(range)
    const start = Number(match?.[2])
    const end = Number(match?.[3])
    if (!match || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || end < start) {
      throw new RangeError('Invalid mutation range: ' + range)
    }
    const name = match[1]
    const file = files.get(name) ?? { lines: 0, ranges: [] }
    const lines = end - start + 1
    file.lines += lines
    file.ranges.push(range)
    files.set(name, file)
    total += lines
  }
  const count = Math.min(6, files.size, Math.ceil(total / 600))
  if (count === 1) return { include: [{ suffix: '', ranges: ranges.join(',') }] }
  const groups = Array.from({ length: count }, () => ({ lines: 0, ranges: [] }))
  for (const file of [...files.values()].sort((a, b) => b.lines - a.lines)) {
    const next = groups.reduce((a, b) => a.lines <= b.lines ? a : b, groups[0])
    next.lines += file.lines
    next.ranges.push(...file.ranges)
  }
  return { include: groups.map((group, i) => ({
    suffix: ` [${i + 1}/${count}]`, ranges: group.ranges.join(','),
  })) }
}

const escape = (text) => String(text).replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')

/** The same mutants as a Markdown table, for the step summary: GitHub shows only the first annotations of a step. */
export function summaryTable(report) {
  const rows = []
  for (const [file, { mutants }] of Object.entries(report.files ?? {})) {
    for (const m of mutants) {
      if (m.status !== 'Survived' && m.status !== 'NoCoverage') continue
      const replacement = String(m.replacement).replaceAll('|', '\\|').replaceAll('\n', ' ')
      rows.push(`| \`${CORE}${file}:${m.location.start.line}\` | ${m.status} | ${m.mutatorName} | \`${replacement}\` |`)
    }
  }
  if (rows.length === 0) return '### Mutation testing of the changed lines\n\nEvery mutant on the changed lines is killed.\n'
  return ['### Mutation testing of the changed lines', '', '| Line | Status | Mutator | Changed to |', '| --- | --- | --- | --- |', ...rows, ''].join('\n')
}

/** GitHub workflow warnings for the mutants of a Stryker JSON report that no test killed. */
export function annotations(report) {
  const out = []
  for (const [file, { mutants }] of Object.entries(report.files ?? {})) {
    for (const m of mutants) {
      if (m.status !== 'Survived' && m.status !== 'NoCoverage') continue
      const where = `file=${CORE}${file},line=${m.location.start.line},col=${m.location.start.column}`
      const message =
        m.status === 'Survived'
          ? `title=Surviving mutant (${m.mutatorName})::No test fails when this is changed to: ${escape(m.replacement)}`
          : `title=Mutant without coverage (${m.mutatorName})::No test runs this line; changed to: ${escape(m.replacement)}`
      out.push(`::warning ${where},${message}`)
    }
  }
  return out
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command] = process.argv.slice(2)
  const input = () => readFileSync(0, 'utf8')
  if (command === 'ranges') {
    process.stdout.write(mutateRanges(input()).join(','))
  } else if (command === 'matrix') {
    const matrix = mutationMatrix(mutateRanges(input()))
    if (matrix.include.length) process.stdout.write(JSON.stringify(matrix))
  } else if (command === 'annotate') {
    const report = JSON.parse(input())
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summaryTable(report))
    const lines = annotations(report)
    for (const line of lines) console.log(line)
    console.log(`${lines.length} mutant(s) on the changed lines that no test kills`)
  } else {
    console.error('usage: git diff -U0 … | mutation-diff.mjs ranges|matrix, or mutation-diff.mjs annotate < report.json')
    process.exit(2)
  }
}
