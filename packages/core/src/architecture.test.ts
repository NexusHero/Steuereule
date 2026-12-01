import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * The dependency rules of `@steuereule/core`, checked on every test run (ADR-0102).
 *
 * The folders are layers, lowest first: math → common → domains → engine → interview. A folder
 * imports only from the folders below it, so there is no cycle between folders. What is enforced:
 *   1. the allowed directions between folders (`ALLOWED`), with no exceptions,
 *   2. no cycle of value imports between files, and no cycle at all, type imports included, through
 *      the advisor files (`interview/advisor*.ts`, `interview/ki-port.ts`): they share their types
 *      through `interview/advisor-types.ts`, which imports none of them,
 *   3. no tax year as a bare literal in a comparison outside `math/tax-parameters.ts`: a rule that
 *      changes with the year names that year there (`RULE_CHANGE_YEARS`, the `*_STEPS` tables),
 *   4. no `Math.floor` / `Math.trunc` / `Math.ceil` on an expression with a euro amount (a name with
 *      `Eur`) outside `common/cents.ts`: the float noise of a difference such as 223,01 − 123,01 =
 *      99,99999999999999 puts the result on the wrong side of the boundary. Round in cents
 *      (`centsFromEuro`, `floorToUnit`, `floorShare`). The few existing calls on a raw input or on
 *      whole euros are listed in `ROUNDING_BASELINE`, which may only shrink.
 *   5. no numeric literal of 100 or more in `domains/` and `engine/` (generated tables aside): a euro
 *      amount, limit or cap of a rule lives in `math/tax-parameters.ts` with its norm, per year. The
 *      literals still there (rounding units, Kennzahlen, amounts not moved yet) are counted per file in
 *      `AMOUNT_LITERAL_BASELINE`, which may only shrink.
 * Each rule is also shown to fail on a constructed violation (ADR-0021).
 */

const SRC = path.dirname(fileURLToPath(import.meta.url))
const LAYERS = ['math', 'common', 'domains', 'engine', 'interview'] as const
type Layer = (typeof LAYERS)[number]

/** Each folder may import the folders below it, never one above. */
const ALLOWED: Record<Layer, readonly Layer[]> = {
  math: [],
  common: ['math'],
  domains: ['math', 'common'],
  engine: ['math', 'common', 'domains'],
  interview: ['math', 'common', 'domains', 'engine'],
}

/** The one file where a year may be compared with a literal. */
const YEAR_PARAMETERS_FILE = 'math/tax-parameters.ts'

interface Import {
  readonly from: string
  readonly to: string
  readonly typeOnly: boolean
}

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return sourceFiles(full)
    const isSource = entry.name.endsWith('.ts') && !/\.(test|bench|d)\.ts$/.test(entry.name)
    return isSource ? [full] : []
  })
}

const rel = (file: string): string => path.relative(SRC, file).split(path.sep).join('/')
const layerOf = (file: string): Layer | null => {
  const top = file.split('/')[0] as Layer
  return LAYERS.includes(top) ? top : null
}

function resolveImport(fromFile: string, specifier: string): string | null {
  const base = path.resolve(path.dirname(fromFile), specifier)
  for (const candidate of [`${base}.ts`, path.join(base, 'index.ts'), base]) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate
  }
  return null
}

/** Static `import`/`export … from` statements with a relative specifier. The clause may span lines. */
const IMPORT = /^(?:import|export)\s+(type\s+)?(?:[\w*{}\s,$]+?\s+from\s+)?['"](\.{1,2}\/[^'"]+)['"]/gm

function scanImports(): Import[] {
  return LAYERS.flatMap((layer) =>
    sourceFiles(path.join(SRC, layer)).flatMap((file) => {
      const found: Import[] = []
      for (const match of fs.readFileSync(file, 'utf8').matchAll(IMPORT)) {
        const target = resolveImport(file, match[2]!)
        if (target) found.push({ from: rel(file), to: rel(target), typeOnly: match[1] !== undefined })
      }
      return found
    }),
  )
}

/** Strongly connected components with more than one file (Tarjan). */
function cycles(edges: readonly Import[]): string[][] {
  const graph = new Map<string, string[]>()
  for (const { from, to } of edges) {
    graph.set(from, [...(graph.get(from) ?? []), to])
    if (!graph.has(to)) graph.set(to, [])
  }
  const index = new Map<string, number>()
  const low = new Map<string, number>()
  const stack: string[] = []
  const onStack = new Set<string>()
  const found: string[][] = []
  const visit = (node: string): void => {
    index.set(node, index.size)
    low.set(node, index.get(node)!)
    stack.push(node)
    onStack.add(node)
    for (const next of graph.get(node)!) {
      if (!index.has(next)) {
        visit(next)
        low.set(node, Math.min(low.get(node)!, low.get(next)!))
      } else if (onStack.has(next)) {
        low.set(node, Math.min(low.get(node)!, index.get(next)!))
      }
    }
    if (low.get(node) !== index.get(node)) return
    const component: string[] = []
    let member: string
    do {
      member = stack.pop()!
      onStack.delete(member)
      component.push(member)
    } while (member !== node)
    if (component.length > 1) found.push(component.sort())
  }
  for (const node of graph.keys()) if (!index.has(node)) visit(node)
  return found
}

/** The advisor files, which must not reach each other in a cycle even through type imports. */
const isAdvisorFile = (file: string): boolean => /^interview\/(?:advisor(?:-[\w-]+)?|ki-port)\.ts$/.test(file)

/** Cycles, type imports included, with at least one advisor file in them. */
function advisorCycles(edges: readonly Import[]): string[][] {
  return cycles(edges).filter((component) => component.some(isAdvisorFile))
}

interface CrossLayerImport extends Import {
  readonly source: Layer
  readonly target: Layer
}

function crossLayerImports(imports: readonly Import[]): CrossLayerImport[] {
  return imports
    .map((imp) => ({ ...imp, source: layerOf(imp.from), target: layerOf(imp.to) }))
    .filter((imp): imp is CrossLayerImport => imp.source !== null && imp.target !== null && imp.target !== imp.source)
}

function folderViolations(imports: readonly Import[]): string[] {
  return crossLayerImports(imports)
    .filter((imp) => !ALLOWED[imp.source].includes(imp.target))
    .map((imp) => `${imp.from} -> ${imp.to}`)
}

/** A comparison operator (not the arrow `=>`) next to a four-digit year from 1900 to 2099. */
const YEAR_COMPARISON = /(?<![=!<>])(?:[<>]=?|[!=]==?)\s*\(?\s*(?:19|20)\d{2}\b(?![\d_.])|(?<![\d_.])\b(?:19|20)\d{2}\s*\)?\s*(?:[<>]=?|[!=]==?)(?![=>])/

/** Comments and quoted strings hold years as text; they are not code. Template literals stay, their `${…}` is code. */
function codeOf(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"/g, (match) => match.replace(/[^\n]/g, ' '))
}

function yearComparisons(file: string, source: string): string[] {
  if (file === YEAR_PARAMETERS_FILE) return []
  return codeOf(source)
    .split('\n')
    .flatMap((line, index) => (YEAR_COMPARISON.test(line) ? [`${file}:${index + 1}: ${line.trim()}`] : []))
}

/** The one file where euro amounts are rounded with `Math.floor` and its kin. */
const CENTS_FILE = 'common/cents.ts'

/**
 * Calls rule 4 still finds, per file: each rounds a raw input or whole euros, so float noise cannot move it. This
 * list only shrinks: a file that loses its calls is taken out, a new call is written in cents instead.
 */
const ROUNDING_BASELINE: Readonly<Record<string, number>> = {
  // Math.ceil of whole euros (Math.round'ed above) times the deductible share of the year.
  'domains/provision.ts': 1,
  // Math.floor of the § 32b input, no arithmetic before it.
  'engine/married-estimate.ts': 1,
  // § 32d: Math.floor of the capital income and of the flat tax as given, then integer arithmetic; math/ cannot import common/.
  'math/tarif.ts': 4,
}

const ROUNDING_CALL = /Math\.(?:floor|trunc|ceil)\(/g
/** A euro amount by its name: `profitEur`, `lossUsedEur`, `TRADE_TAX_ALLOWANCE_EUR`; not `Europe`. */
const EURO_NAME = /Eur(?![a-z])|EUR\b/

/** Every `Math.floor(…)`, `Math.trunc(…)`, `Math.ceil(…)` whose argument, nested parentheses and line breaks included, names a euro amount. */
function euroRoundings(file: string, source: string): string[] {
  if (file === CENTS_FILE) return []
  const code = codeOf(source)
  const found: string[] = []
  for (const match of code.matchAll(ROUNDING_CALL)) {
    const start = match.index + match[0].length
    let depth = 1
    let end = start
    while (end < code.length && depth > 0) {
      if (code[end] === '(') depth++
      else if (code[end] === ')') depth--
      end++
    }
    const argument = code.slice(start, end - 1)
    if (EURO_NAME.test(argument)) found.push(`${file}:${code.slice(0, match.index).split('\n').length}: ${match[0]}${argument.replace(/\s+/g, ' ').trim()})`)
  }
  return found
}

/** The folders whose rules must take their amounts from `math/tax-parameters.ts`, not type them in. */
const AMOUNT_LAYERS = ['domains', 'engine'] as const
/** Generated tables (ELSTER line catalogue) and bundled data files hold numbers by nature. */
const GENERATED_FILE = /\.(generated|data)\.ts$/

/**
 * Numeric literals of 100 and more per file in `domains/` and `engine/` that rule 5 still finds: rounding
 * units (100 cents, 10.000 for a share in basis points), Kennzahlen, line numbers, day counts, and the
 * amounts not yet moved into `math/tax-parameters.ts`. This list only shrinks: a file that loses literals
 * lowers its count in the same change, a new amount goes into the tax parameters with its norm.
 */
const AMOUNT_LITERAL_BASELINE: Readonly<Record<string, number>> = {
  'domains/assessment.ts': 7,
  'domains/business-taxes.ts': 6,
  'domains/business/company-car.ts': 7,
  'domains/business/depreciation.ts': 9,
  'domains/business/elster-lines/catalogue.ts': 42,
  'domains/business/elster-lines/types.ts': 5,
  'domains/business/input-vat-correction.ts': 3,
  'domains/business/losses.ts': 3,
  'domains/business/payroll.ts': 11,
  'domains/business/special-tariffs.ts': 6,
  'domains/business/trade-tax.ts': 8,
  'domains/business/vat-prepayment.ts': 4,
  'domains/ch-insurance-letters.ts': 1,
  'domains/ch-salary-certificate-parser.ts': 1,
  'domains/childcare-notice.ts': 7,
  'domains/church-tax.ts': 3,
  'domains/craftsman-invoice.ts': 4,
  'domains/cross-border.ts': 2,
  'domains/deadlines.ts': 10,
  'domains/document-kind.ts': 1,
  'domains/donation-receipt.ts': 1,
  'domains/exchange-rate.ts': 11,
  'domains/extraordinary-burdens.ts': 6,
  'domains/filing-type-comparison.ts': 2,
  'domains/gift-tax.ts': 21,
  'domains/history-documents.ts': 1,
  'domains/history-groups.ts': 6,
  'domains/history-years.ts': 1,
  'domains/household-services.ts': 6,
  'domains/ledger/bank-import.ts': 2,
  'domains/ledger/e-bilanz.ts': 2,
  'domains/ledger/gobd.ts': 4,
  'domains/ledger/journal.ts': 2,
  'domains/ledger/xml.ts': 2,
  'domains/lstb-parser.ts': 13,
  'domains/medical-invoice.ts': 1,
  'domains/most-favourable-check.ts': 4,
  'domains/n-gre.ts': 9,
  'domains/pension.ts': 5,
  'domains/provision.ts': 4,
  'domains/receipt-processing.ts': 2,
  'domains/rental-repairs.ts': 2,
  'domains/rental.ts': 1,
  'domains/year-history.ts': 3,
  'engine/business-income.ts': 2,
  'engine/married-estimate.ts': 1,
}

/** A decimal literal whose value is at least 100: `1260`, `1_000`, `2000.5`; not `99`, `0.91`, `0x100`, `1e3`, `ROW_100`. */
const NUMERIC_LITERAL = /(?<![\w$.])(\d[\d_]*)(?:\.\d+)?(?![\w$])/g

function amountLiterals(file: string, source: string): string[] {
  if (GENERATED_FILE.test(file)) return []
  return codeOf(source)
    .split('\n')
    .flatMap((line, index) =>
      [...line.matchAll(NUMERIC_LITERAL)].filter((m) => Number(m[1]!.replace(/_/g, '')) >= 100).map((m) => `${file}:${index + 1}: ${m[0]} in ${line.trim()}`),
    )
}

function countByFile(findings: readonly string[]): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const finding of findings) {
    const file = finding.slice(0, finding.indexOf(':'))
    counts[file] = (counts[file] ?? 0) + 1
  }
  return counts
}

describe('@steuereule/core dependency rules', () => {
  const imports = scanImports()

  it('finds the source files, subfolders included', () => {
    expect(imports.length).toBeGreaterThan(300)
    expect(imports.some((imp) => imp.from.startsWith('domains/business/'))).toBe(true)
  })

  it('each folder imports only the folders below it', () => {
    expect(folderViolations(imports)).toEqual([])
  })

  it('the allowed directions form a strict order, so no folders can import each other', () => {
    for (const [index, layer] of LAYERS.entries()) {
      expect(ALLOWED[layer].every((target) => LAYERS.indexOf(target) < index)).toBe(true)
    }
  })

  it.each([
    ['domains/rental.ts', 'engine/tax-estimate.ts'],
    ['domains/employee.ts', 'interview/interview.ts'],
    ['engine/tax-estimate.ts', 'interview/cockpit.ts'],
    ['common/dates.ts', 'domains/children.ts'],
    ['math/tarif.ts', 'common/dates.ts'],
  ])('a constructed upward import %s -> %s is reported', (from, to) => {
    expect(folderViolations([{ from, to, typeOnly: true }])).toEqual([`${from} -> ${to}`])
  })

  it('a downward import is not reported', () => {
    expect(folderViolations([{ from: 'engine/tax-estimate.ts', to: 'domains/children.ts', typeOnly: false }])).toEqual([])
  })

  it('no cycle of value imports between files', () => {
    expect(cycles(imports.filter((imp) => !imp.typeOnly))).toEqual([])
  })

  it('a constructed cycle is found', () => {
    const edge = (from: string, to: string): Import => ({ from, to, typeOnly: false })
    expect(cycles([edge('domains/a.ts', 'domains/b.ts'), edge('domains/b.ts', 'domains/a.ts')])).toEqual([['domains/a.ts', 'domains/b.ts']])
  })

  it('no cycle through the advisor files, type imports included', () => {
    expect(advisorCycles(imports)).toEqual([])
  })

  const typeEdge = (from: string, to: string): Import => ({ from, to, typeOnly: true })

  it.each([
    [['interview/advisor-types.ts', 'interview/advisor-topic.ts']],
    [['interview/advisor-thought.ts', 'interview/ki-port.ts', 'interview/advisor-types.ts']],
    [['interview/advisor.ts', 'interview/marking.ts']],
  ])('a constructed type-only cycle through advisor files is found: %j', (files) => {
    const edges = files.map((from, index) => typeEdge(from, files[(index + 1) % files.length]!))
    expect(advisorCycles(edges)).toEqual([[...files].sort()])
  })

  it('a type-only import chain without a way back is not a cycle', () => {
    const edges = [typeEdge('interview/advisor-topic.ts', 'interview/advisor-types.ts'), typeEdge('interview/ki-port.ts', 'interview/advisor-types.ts')]
    expect(advisorCycles(edges)).toEqual([])
  })

  it.each(['interview/advisor.ts', 'interview/advisor-types.ts', 'interview/ki-port.ts'])('%s counts as an advisor file', (file) => {
    expect(isAdvisorFile(file)).toBe(true)
  })

  it.each(['interview/marking.ts', 'interview/advisors.ts', 'domains/advisor-types.ts'])('%s does not count as an advisor file', (file) => {
    expect(isAdvisorFile(file)).toBe(false)
  })

  it(`no year is compared with a bare literal outside ${YEAR_PARAMETERS_FILE}`, () => {
    const found = LAYERS.flatMap((layer) =>
      sourceFiles(path.join(SRC, layer)).flatMap((file) => yearComparisons(rel(file), fs.readFileSync(file, 'utf8'))),
    )
    expect(found).toEqual([])
  })

  it.each([
    'if (year >= 2025) return 0',
    'const fromNewRule = input.year < 2025',
    'return 2024 === year',
    'if ((input.year ?? 2026) >= 2023) put()',
    'const old = baujahr <= 1924',
    'const text = `${taxYear >= 2025 ? "a" : "b"}`',
  ])('a constructed year comparison is reported: %s', (line) => {
    expect(yearComparisons('domains/example.ts', line)).toHaveLength(1)
  })

  it.each([
    'const steps = [{ from: 2024, value: 1000 }]',
    'const pick = (year: number) => 2024',
    'if (amount >= 20_000) return',
    'if (amount > 2000.5) return',
    'if (appliesFrom(\'smallBusinessReform\', year)) return',
    '// until 2024: year <= 2024',
    "throw new RangeError('from 2023 a study counts only when year >= 2023')",
  ])('a line without a year comparison is not reported: %s', (line) => {
    expect(yearComparisons('domains/example.ts', line)).toEqual([])
  })

  it(`${YEAR_PARAMETERS_FILE} itself may compare years`, () => {
    expect(yearComparisons(YEAR_PARAMETERS_FILE, 'return year >= 2025')).toEqual([])
  })

  it(`no euro amount is rounded with Math.floor, Math.trunc or Math.ceil outside ${CENTS_FILE}, beyond the baseline`, () => {
    const found = LAYERS.flatMap((layer) =>
      sourceFiles(path.join(SRC, layer)).flatMap((file) => euroRoundings(rel(file), fs.readFileSync(file, 'utf8'))),
    )
    // Equal, not at most: a file below its baseline has to lower the baseline in the same change.
    expect(countByFile(found), found.join('\n')).toEqual(ROUNDING_BASELINE)
  })

  it.each([
    'const rounded = Math.max(0, Math.floor((positive - lossUsedEur) / 100) * 100)',
    'const whole = Math.trunc(amountEur * 0.19)',
    'const upper = Math.ceil(input.totalEur)',
    'const base = Math.floor(Math.max(0, (profitEur - 1)) / 2)',
    'const allowance = Math.floor(TRADE_TAX_ALLOWANCE_EUR * share)',
    'const tax = Math.floor(\n  (input.profitEur - deductions) / 100,\n)',
  ])('a constructed euro rounding is reported: %s', (line) => {
    expect(euroRoundings('domains/example.ts', line)).toHaveLength(1)
  })

  it.each([
    'const days = Math.floor(input.days)',
    'const tenths = Math.floor(europe * 10)',
    'const rounded = floorToUnit(centsFromEuro(profitEur - lossEur), HUNDRED_EUROS)',
    'const months = Math.ceil(monthsActive) + profitEur',
    '// Math.floor(profitEur / 100)',
    "throw new RangeError('Math.floor(profitEur) is not allowed')",
  ])('a line without a euro rounding is not reported: %s', (line) => {
    expect(euroRoundings('domains/example.ts', line)).toEqual([])
  })

  it(`${CENTS_FILE} itself may round euro amounts`, () => {
    expect(euroRoundings(CENTS_FILE, 'return Math.floor(amountEur * 100)')).toEqual([])
  })

  it('the baseline only lists files the rule still finds something in', () => {
    expect(Object.values(ROUNDING_BASELINE).every((count) => count > 0)).toBe(true)
  })

  it('no numeric literal of 100 or more in domains/ and engine/ beyond the baseline: amounts come from math/tax-parameters.ts', () => {
    const found = AMOUNT_LAYERS.flatMap((layer) =>
      sourceFiles(path.join(SRC, layer)).flatMap((file) => amountLiterals(rel(file), fs.readFileSync(file, 'utf8'))),
    )
    // Equal, not at most: a file below its baseline has to lower the baseline in the same change.
    expect(countByFile(found), found.join('\n')).toEqual(AMOUNT_LITERAL_BASELINE)
  })

  it.each([
    'const ROOM_LUMP_SUM_EUR = 1260',
    'const bea = 2928',
    'return Math.min(costsEur, 1_250)',
    'if (gdeEur > 15340.5) return',
    'const cap = input.capEur ?? 4000',
    'const text = `${amount ?? 1200} €`',
  ])('a constructed amount literal is reported: %s', (line) => {
    expect(amountLiterals('domains/example.ts', line)).toHaveLength(1)
  })

  it.each([
    'const share = 0.91',
    'const days = 99',
    'const mask = 0x100',
    'const big = 1e3',
    'const key = ROW_100',
    '// the 1.260 € Jahrespauschale (1260)',
    "throw new RangeError('at most 1200 €')",
    'const pension = params.lumpSums.pension',
  ])('a line without an amount literal is not reported: %s', (line) => {
    expect(amountLiterals('domains/example.ts', line)).toEqual([])
  })

  it('generated tables are not counted', () => {
    expect(amountLiterals('domains/business/elster-lines/lines.generated.ts', 'export const L = 1260')).toEqual([])
  })

  it('the amount baseline only lists files the rule still finds something in', () => {
    expect(Object.values(AMOUNT_LITERAL_BASELINE).every((count) => count > 0)).toBe(true)
  })
})
