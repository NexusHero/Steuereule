import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Traceability ratchet: every exported function in `engine/` and `domains/` names the source of the rule it
 * implements in its doc comment, so a reviewer can check it against the law.
 *
 * A doc comment cites a source when it names a norm or an official text: `§`, `Abs.`, `Art.`, an EStR/EStH or
 * LStR/LStH entry (`R 9.4`, `H 32b`), `BMF`, `BFH`, `BVerfG`, `BGBl`, `BStBl`, or a law abbreviation (EStG, AO,
 * UStG, GewStG, SolZG, ErbStG, LStDV and the others in `LAW`). Only the comment directly above the function counts:
 * a file header that names one norm does not say which function implements it.
 * A function that implements no tax rule (formatting, parsing, sorting, a lookup) says so with the tag
 * `@pure-helper` and a reason instead of a citation.
 *
 * The functions that cite nothing yet are listed in `traceability-baseline.json`. The list may only shrink: a new
 * uncited export fails, and an entry that has since been cited, renamed or removed fails until it is deleted from
 * the list. The rule is also shown to fail on a constructed violation (ADR-0021).
 */

const SRC = path.dirname(fileURLToPath(import.meta.url))
const FOLDERS = ['engine', 'domains'] as const
const BASELINE_FILE = path.join(SRC, 'traceability-baseline.json')

const LAW = ['EStG', 'EStDV', 'EStR', 'EStH', 'LStR', 'LStH', 'LStDV', 'AO', 'AEAO', 'UStG', 'UStDV', 'UStAE', 'GewStG', 'GewStDV', 'SolZG', 'ErbStG', 'ErbStDV', 'KStG', 'BewG', 'GrEStG', 'InvStG', 'AltZertG', 'KiStG', 'SGB', 'BGB', 'HGB', 'GoBD', 'DBA', 'StBerG', 'FGO', 'ZPO', 'EGAO', 'BKGG', 'BEEG', 'WoPG', 'VermBG']
const CITATION = new RegExp(String.raw`§|\bAbs\.|\bArt\.|\b[RH] \d|\bBMF\b|\bBFH\b|\bBVerfG\b|\bBGBl\b|\bBStBl\b|\b(?:${LAW.join('|')})\b`)
const PURE_HELPER = /@pure-helper\b/

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return sourceFiles(full)
    const isSource = entry.name.endsWith('.ts') && !/\.(test|bench|d|generated)\.ts$/.test(entry.name)
    return isSource ? [full] : []
  })
}

const rel = (file: string): string => path.relative(SRC, file).split(path.sep).join('/')

/** An exported function declaration or an exported const bound to an arrow or function expression. */
const EXPORTED_FUNCTION = /^export\s+(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)|^export\s+const\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s+)?(?:function\b|\([^)]*\)\s*(?::[^=]+)?=>|[A-Za-z_$][\w$]*\s*=>)/

/** The comment block (`/** … *\/` or a run of `//` lines) ending directly above `lineIndex`, decorators skipped. */
function commentAbove(lines: readonly string[], lineIndex: number): string {
  let i = lineIndex - 1
  while (i >= 0 && /^\s*@/.test(lines[i]!)) i--
  if (i < 0) return ''
  if (/\*\/\s*$/.test(lines[i]!)) {
    const end = i
    while (i >= 0 && !/\/\*\*?/.test(lines[i]!)) i--
    return lines.slice(Math.max(0, i), end + 1).join('\n')
  }
  const end = i
  while (i >= 0 && /^\s*\/\//.test(lines[i]!)) i--
  return lines.slice(i + 1, end + 1).join('\n')
}

interface UncitedExport {
  readonly file: string
  readonly name: string
}

/** The exported functions of one source text whose doc comment cites no source and is not tagged. */
function uncitedExports(file: string, source: string): UncitedExport[] {
  const lines = source.split('\n')
  const found: UncitedExport[] = []
  lines.forEach((line, index) => {
    const match = EXPORTED_FUNCTION.exec(line)
    if (!match) return
    const name = (match[1] ?? match[2])!
    // An overload signature directly above is the same function: its doc comment sits above the first signature.
    let first = index
    while (first > 0 && EXPORTED_FUNCTION.exec(lines[first - 1]!)?.[1] === name) first--
    const doc = commentAbove(lines, first)
    if (PURE_HELPER.test(doc) || CITATION.test(doc)) return
    found.push({ file, name })
  })
  return found
}

function scan(): string[] {
  return FOLDERS.flatMap((folder) => sourceFiles(path.join(SRC, folder)))
    .flatMap((file) => uncitedExports(rel(file), fs.readFileSync(file, 'utf8')))
    .map(({ file, name }) => `${file}#${name}`)
    .sort()
}

const baseline = (): string[] => JSON.parse(fs.readFileSync(BASELINE_FILE, 'utf8')) as string[]

describe('traceability: every exported rule in engine/ and domains/ cites its source', () => {
  it('no exported function without a citation beyond the baseline', () => {
    const allowed = new Set(baseline())
    const added = scan().filter((entry) => !allowed.has(entry))
    expect(added, 'cite the norm in the doc comment, or tag a pure helper with @pure-helper and a reason').toEqual([])
  })

  it('the baseline only shrinks: entries that cite a source now, or no longer exist, are removed from it', () => {
    const current = new Set(scan())
    const stale = baseline().filter((entry) => !current.has(entry))
    expect(stale, 'delete these from traceability-baseline.json').toEqual([])
  })

  it('the baseline is sorted and has no duplicates', () => {
    const list = baseline()
    expect(list).toEqual([...new Set(list)].sort())
  })

  it('fails on a constructed new export without a citation (ADR-0021)', () => {
    const source = ['/** Adds the allowance. */', 'export function newAllowance(x: number): number {', '  return x + 1', '}'].join('\n')
    expect(uncitedExports('domains/new-rule.ts', source)).toEqual([{ file: 'domains/new-rule.ts', name: 'newAllowance' }])
    const arrow = ['// Halves it.', 'export const halve = (x: number): number => x / 2'].join('\n')
    expect(uncitedExports('engine/new.ts', arrow)).toEqual([{ file: 'engine/new.ts', name: 'halve' }])
    expect(uncitedExports('domains/bare.ts', 'export function bare() {}')).toEqual([{ file: 'domains/bare.ts', name: 'bare' }])
  })

  it('accepts a citation or the pure-helper tag, but not a citation in the file header alone', () => {
    const cited = ['/** § 9a Satz 1 Nr. 1 Buchst. a EStG: the Arbeitnehmer-Pauschbetrag. */', 'export function lumpSum(): number {', '  return 1230', '}'].join('\n')
    expect(uncitedExports('domains/a.ts', cited)).toEqual([])
    const ruling = ['/** BFH 25.9.2014, III R 61/12. */', 'export const rule = (x: number) => x'].join('\n')
    expect(uncitedExports('domains/b.ts', ruling)).toEqual([])
    const header = ['/**', ' * Kindergeld (§ 66 EStG).', ' */', "import { x } from './x'", '', 'export function monthly(): number {', '  return 255', '}'].join('\n')
    expect(uncitedExports('domains/c.ts', header)).toEqual([{ file: 'domains/c.ts', name: 'monthly' }])
    const helper = ['/** @pure-helper — formats a euro amount for display. */', 'export function formatEuro(x: number): string {', "  return String(x)", '}'].join('\n')
    expect(uncitedExports('domains/d.ts', helper)).toEqual([])
  })

  it('reads the doc comment of overloads above the first signature, and still fails an uncited one', () => {
    const cited = ['/** § 35a EStG: the reduction. */', 'export function reduce(x: 1): number', 'export function reduce(x: number): number | null', 'export function reduce(x: number): number | null {', '  return x', '}'].join('\n')
    expect(uncitedExports('domains/f.ts', cited)).toEqual([])
    const uncited = ['/** Reduces it. */', 'export function reduce(x: 1): number', 'export function reduce(x: number): number {', '  return x', '}'].join('\n')
    expect(uncitedExports('domains/g.ts', uncited)).toEqual([
      { file: 'domains/g.ts', name: 'reduce' },
      { file: 'domains/g.ts', name: 'reduce' },
    ])
  })

  it('does not take a word that only contains a law abbreviation as a citation', () => {
    const source = ['/** Reads the AOK letter and the ZAO field. */', 'export function readLetter(): void {}'].join('\n')
    expect(uncitedExports('domains/e.ts', source)).toEqual([{ file: 'domains/e.ts', name: 'readLetter' }])
  })
})
