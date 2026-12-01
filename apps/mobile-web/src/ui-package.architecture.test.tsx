import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

/**
 * The dependency rule of `@steuereule/ui`, checked on every test run (like packages/core, ADR-0102): the design
 * system sits below the apps. It may import its own files and the packages it lists in package.json, never an
 * app — not by package name (`@steuereule/mobile-web`, `@steuereule/api`) and not by a relative path that
 * leaves the package. The rule is also shown to fail on a constructed violation (ADR-0021).
 *
 * It runs in the web app's suite because packages/ui has no Node types for reading files; the files it reads
 * are packages/ui's own.
 */

const SRC = path.resolve(__dirname, '../../../packages/ui/src')
const PACKAGE_ROOT = path.dirname(SRC)
const APP_PACKAGES = ['@steuereule/mobile-web', '@steuereule/api']

interface Import {
  readonly file: string
  readonly specifier: string
}

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return sourceFiles(full)
    return /\.tsx?$/.test(entry.name) && !entry.name.endsWith('.d.ts') ? [full] : []
  })
}

/** Static `import`/`export … from`, dynamic `import()`, `require()` and `vi.mock()` specifiers. */
const IMPORT = /(?:^(?:import|export)\s+(?:type\s+)?(?:[\w*{}\s,$]+?\s+from\s+)?|\b(?:import|require|vi\.mock)\(\s*)['"]([^'"]+)['"]/gm

function scanImports(): Import[] {
  return sourceFiles(SRC).flatMap((file) =>
    [...fs.readFileSync(file, 'utf8').matchAll(IMPORT)].map((match) => ({
      file: path.relative(PACKAGE_ROOT, file).split(path.sep).join('/'),
      specifier: match[1]!,
    })),
  )
}

/** An import of an app, by package name or by a relative path out of packages/ui. */
function appImports(imports: readonly Import[]): string[] {
  return imports
    .filter(({ file, specifier }) => {
      if (APP_PACKAGES.some((app) => specifier === app || specifier.startsWith(`${app}/`))) return true
      if (!specifier.startsWith('.')) return false
      const target = path.resolve(PACKAGE_ROOT, path.dirname(file), specifier)
      return path.relative(PACKAGE_ROOT, target).startsWith('..')
    })
    .map(({ file, specifier }) => `${file} -> ${specifier}`)
}

describe('@steuereule/ui dependency rule', () => {
  const imports = scanImports()

  it('finds the source files, subfolders included', () => {
    expect(imports.length).toBeGreaterThan(200)
    expect(imports.some((imp) => imp.file.startsWith('src/components/'))).toBe(true)
  })

  it('imports no app', () => {
    expect(appImports(imports)).toEqual([])
  })

  it.each([
    ['src/components/Button.tsx', '@steuereule/mobile-web'],
    ['src/components/Button.tsx', '@steuereule/mobile-web/src/i18n/resources'],
    ['src/components/Button.tsx', '@steuereule/api'],
    ['src/components/Button.tsx', '../../../apps/mobile-web/src/screens/shared/tr'],
    ['src/index.ts', '../../core/src/index'],
  ])('a constructed import %s -> %s is reported', (file, specifier) => {
    expect(appImports([{ file, specifier }])).toEqual([`${file} -> ${specifier}`])
  })

  it.each([
    ['src/components/Button.tsx', '../theme/roles'],
    ['src/components/Button.tsx', '@steuereule/tokens'],
    ['src/components/Button.tsx', '@steuereule/core/common'],
    ['src/components/Button.tsx', 'react-native'],
  ])('an allowed import %s -> %s is not reported', (file, specifier) => {
    expect(appImports([{ file, specifier }])).toEqual([])
  })
})
