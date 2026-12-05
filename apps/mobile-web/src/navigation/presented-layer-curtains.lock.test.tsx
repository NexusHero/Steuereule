// ADR-0122 rule 5 lock: a route presented as a modal sits above the root view on iOS, where the app's biometric lock
// and gates are drawn. Every navigator group that presents its routes so must draw them over itself
// (`screenLayout={guardedSheetRoute}`), or an open sheet would stay readable and usable over a locked app.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = join(__dirname, '..')

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) return sourceFiles(full)
    return /\.tsx?$/.test(full) && !/\.test\.tsx?$/.test(full) ? [full] : []
  })
}

const MODAL = /presentation:\s*'(?:modal|transparentModal|containedModal|containedTransparentModal|fullScreenModal|formSheet|pageSheet)'/

/** Each opening `<X.Group …>`, `<X.Screen …>` or `<X.Navigator …>` tag that presents its routes as a modal. */
export function modalTags(text: string): string[] {
  return [...text.matchAll(/<\w+\.(?:Group|Screen|Navigator)\b([\s\S]*?)>\s*\n/g)].map((match) => match[0]).filter((tag) => MODAL.test(tag))
}

describe('every modal presentation draws the lock over itself (ADR-0122 rule 5)', () => {
  const tags = sourceFiles(SRC).flatMap((file) => modalTags(readFileSync(file, 'utf8')).map((tag) => ({ file: relative(SRC, file), tag })))

  it('finds the cockpit sheets', () => {
    expect(tags.some(({ file }) => file.endsWith('CockpitStack.tsx'))).toBe(true)
  })

  it('each one has screenLayout={guardedSheetRoute}', () => {
    expect(tags.filter(({ tag }) => !/screenLayout=\{guardedSheetRoute\}/.test(tag)).map(({ file }) => file)).toEqual([])
  })

  it('the rule sees a modal group without it', () => {
    expect(modalTags("<Stack.Group screenOptions={{ presentation: 'transparentModal' }}>\n")).toHaveLength(1)
    expect(modalTags("<Stack.Group screenOptions={{ presentation: 'transparentModal' }} screenLayout={guardedSheetRoute}>\n").every((tag) => /guardedSheetRoute/.test(tag))).toBe(true)
  })
})
