import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

/**
 * The dependency rules of the web app's screens, checked on every test run (like the rules of
 * packages/core and apps/api, ADR-0102).
 *
 * `src/screens/<area>/` is one area of the app (receipts, business, advisor, …). An area may use what
 * every area may use (`screens/shared`, `navigation`, `config`, `lib`, `i18n` and the other folders outside
 * `screens`), but not the files of another area. What is enforced:
 *   1. an import from one area into another area's files is in the baseline below, and the baseline
 *      lists only imports that still exist (shrink-only: a removed import is struck from it, a new one
 *      fails here),
 *   2. no cycle between areas, counting every import (a type-only import also ties two areas together).
 * Each rule is also shown to fail on a constructed violation (ADR-0021). The rule that packages/ui does not
 * import from the apps lives in ui-package.architecture.test.tsx.
 */

const SRC = __dirname
const APP_ROOT = path.dirname(SRC)
const SCREENS = 'src/screens/'
/** The folder in `screens/` every area may import. */
const SHARED_AREA = 'shared'

interface Import {
  readonly from: string
  readonly to: string
}

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return sourceFiles(full)
    const isSource = /\.tsx?$/.test(entry.name) && !/\.(test|d)\.tsx?$/.test(entry.name)
    return isSource ? [full] : []
  })
}

const rel = (file: string): string => path.relative(APP_ROOT, file).split(path.sep).join('/')

function resolveImport(fromFile: string, specifier: string): string | null {
  const base = path.resolve(path.dirname(fromFile), specifier)
  for (const candidate of [`${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx'), base]) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate
  }
  return null
}

/** Static `import`/`export … from` statements and dynamic `import()` with a relative specifier. */
const IMPORT = /(?:^(?:import|export)\s+(?:type\s+)?(?:[\w*{}\s,$]+?\s+from\s+)?|\bimport\(\s*)['"](\.{1,2}\/[^'"]+)['"]/gm

function scanImports(): Import[] {
  return [...sourceFiles(SRC), path.join(APP_ROOT, 'App.tsx')].flatMap((file) =>
    [...fs.readFileSync(file, 'utf8').matchAll(IMPORT)].flatMap((match) => {
      const target = resolveImport(file, match[1]!)
      return target ? [{ from: rel(file), to: rel(target) }] : []
    }),
  )
}

/** The screen area a file belongs to, or null outside `src/screens`. */
function areaOf(file: string): string | null {
  if (!file.startsWith(SCREENS)) return null
  const rest = file.slice(SCREENS.length).split('/')
  if (rest.length > 1) return rest[0]!
  // A file directly in `screens/`: `LoginScreen.tsx` belongs to the folder `login/` that holds its parts;
  // one without such a folder (`SplashScreen.tsx`) is an area of its own.
  const name = rest[0]!.replace(/\.tsx?$/, '')
  const folder = name.replace(/Screen$/, '').replace(/^./, (first) => first.toLowerCase())
  return fs.existsSync(path.join(SRC, 'screens', folder)) ? folder : name
}

/** Imports from one area into another area's files (`screens/shared` is open to every area). */
function crossAreaImports(imports: readonly Import[]): string[] {
  return imports
    .filter(({ from, to }) => {
      const source = areaOf(from)
      const target = areaOf(to)
      return source !== null && target !== null && target !== source && target !== SHARED_AREA
    })
    .map(({ from, to }) => `${from} -> ${to}`)
    .sort()
}

/** Groups of areas that import each other round in a circle (Tarjan's strongly connected components). */
function areaCycles(imports: readonly Import[]): string[][] {
  const graph = new Map<string, Set<string>>()
  for (const { from, to } of imports) {
    const source = areaOf(from)
    const target = areaOf(to)
    if (source === null || target === null || source === target) continue
    graph.set(source, (graph.get(source) ?? new Set()).add(target))
    if (!graph.has(target)) graph.set(target, new Set())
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
  for (const node of [...graph.keys()].sort()) if (!index.has(node)) visit(node)
  return found.sort((a, b) => a[0]!.localeCompare(b[0]!))
}

/**
 * Imports between areas that existed when the rule came in (architecture-area-imports.json). Shrink-only:
 * move what two areas share to `screens/shared` (or `config`, `lib`, packages/ui) and strike the line; a
 * new import between areas fails here, and so does a line whose import is gone.
 */
const CROSS_AREA_BASELINE = JSON.parse(fs.readFileSync(path.join(SRC, 'architecture-area-imports.json'), 'utf8')) as string[]

/**
 * The areas that still import each other round in a circle. Shrink-only like the baseline above: an area that
 * leaves the circle is struck from here, and no area may join it. The advisor shows the masks inline
 * (OwlInlineMask), the cockpit shows the advisor's card, and the strom plan and the cockpit tiles read each other.
 */
const AREAS_ON_A_CYCLE: readonly string[] = ['advisor', 'assessment', 'capital', 'cockpit', 'history', 'strom']

function baselineDiff(actual: readonly string[], baseline: readonly string[]): { added: string[]; removed: string[] } {
  return { added: actual.filter((entry) => !baseline.includes(entry)), removed: baseline.filter((entry) => !actual.includes(entry)) }
}

describe('web app screen area rules', () => {
  const imports = scanImports()

  it('finds the source files, subfolders and App.tsx included', () => {
    expect(imports.length).toBeGreaterThan(1000)
    expect(imports.some((imp) => imp.from.startsWith('src/screens/advisor/chat/'))).toBe(true)
    expect(imports.some((imp) => imp.from === 'App.tsx')).toBe(true)
  })

  it('an area imports another area only where the baseline still lists it', () => {
    expect(baselineDiff(crossAreaImports(imports), CROSS_AREA_BASELINE)).toEqual({ added: [], removed: [] })
  })

  it('a constructed new import into another area fails the baseline, a struck one too', () => {
    const imp = { from: 'src/screens/workdays/WorkdaysScreen.tsx', to: 'src/screens/receipts/ReceiptsScreen.tsx' }
    const edge = `${imp.from} -> ${imp.to}`
    expect(crossAreaImports([imp])).toEqual([edge])
    expect(baselineDiff([...CROSS_AREA_BASELINE, edge], CROSS_AREA_BASELINE).added).toEqual([edge])
    expect(baselineDiff(CROSS_AREA_BASELINE.slice(1), CROSS_AREA_BASELINE).removed).toEqual([CROSS_AREA_BASELINE[0]])
  })

  it.each([
    ['src/screens/receipts/ReceiptsScreen.tsx', 'src/screens/shared/ScreenState.tsx'],
    ['src/screens/receipts/ReceiptsScreen.tsx', 'src/config/features.ts'],
    ['src/screens/receipts/ReceiptsScreen.tsx', 'src/screens/receipts/ReceiptRow.tsx'],
    ['src/navigation/AppTabs.tsx', 'src/screens/receipts/ReceiptsScreen.tsx'],
    ['App.tsx', 'src/screens/LoginScreen.tsx'],
    ['src/screens/LoginScreen.tsx', 'src/screens/login/DeviceQrColumn.tsx'],
  ])('an allowed import %s -> %s is not reported', (from, to) => {
    expect(crossAreaImports([{ from, to }])).toEqual([])
  })

  it('screens/shared importing an area is reported', () => {
    expect(crossAreaImports([{ from: 'src/screens/shared/CalendarEntryButton.tsx', to: 'src/screens/privacy/exportDownload.ts' }])).toHaveLength(1)
  })

  it('a file directly in screens/ without a folder of its own is an area of its own', () => {
    expect(crossAreaImports([{ from: 'src/screens/RegistrationScreen.tsx', to: 'src/screens/legal/LegalLinks.tsx' }])).toHaveLength(1)
  })

  it('only the listed areas are on a cycle, and each listed area still is', () => {
    expect(baselineDiff(areaCycles(imports).flat().sort(), AREAS_ON_A_CYCLE)).toEqual({ added: [], removed: [] })
  })

  it('a constructed cycle of three areas is found, and it fails the cycle list', () => {
    const constructed = [
      { from: 'src/screens/advisor/Chat.tsx', to: 'src/screens/receipts/Card.tsx' },
      { from: 'src/screens/receipts/Receipts.tsx', to: 'src/screens/business/Upload.tsx' },
      { from: 'src/screens/business/Upload.tsx', to: 'src/screens/advisor/Draft.tsx' },
      { from: 'src/screens/business/Upload.tsx', to: 'src/screens/shared/Notice.tsx' },
    ]
    expect(areaCycles(constructed)).toEqual([['advisor', 'business', 'receipts']])
    expect(baselineDiff(areaCycles([...imports, ...constructed]).flat().sort(), AREAS_ON_A_CYCLE).added).toEqual(['business', 'receipts'])
  })

  it('imports through screens/shared do not make a cycle', () => {
    const constructed = [
      { from: 'src/screens/advisor/Chat.tsx', to: 'src/screens/shared/Card.tsx' },
      { from: 'src/screens/shared/Card.tsx', to: 'src/lib/receipts.ts' },
      { from: 'src/screens/business/Upload.tsx', to: 'src/screens/shared/Card.tsx' },
    ]
    expect(areaCycles(constructed)).toEqual([])
  })
})
