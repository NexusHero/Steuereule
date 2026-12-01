// One home for Intl locales: a number, an amount or a date the app writes goes through
// i18n/localeFormat.ts, which takes the language the user chose. A `'de-DE'` written into a screen
// showed German figures in the English app. This test fails with the line to fix when a locale literal
// appears anywhere else in the app's source.
//
// Files that may still name a locale are listed with their reason; a listed file that no longer names
// one fails too, so the list only shrinks.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { formatDateIn, formatMoneyIn, formatNumberIn, intlLocale } from './i18n/localeFormat'

const SRC = join(__dirname)
const HOME = join('i18n', 'localeFormat.ts')

/** A string literal naming an Intl locale of the app (the formatter's two). */
const LOCALE_LITERAL = /(['"`])(de-DE|en-GB)\1/

/**
 * Files outside this change's scope that still name a locale. The reason is the review record.
 */
const ALLOWED: Readonly<Record<string, string>> = {
  [join('screens', 'advisor', 'AdvisorChatQuickChips.tsx')]: 'owl area, migrated separately; still German in English',
  [join('screens', 'advisor', 'chat', 'ConversationSearch.tsx')]: 'owl area, migrated separately; already follows the language',
  [join('screens', 'advisor', 'chat', 'ConversationList.tsx')]: 'owl area, migrated separately; already follows the language',
  [join('screens', 'advisor', 'chat', 'ConnectionStatus.tsx')]: 'owl area, migrated separately; already follows the language',
}

function sourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path))
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !name.startsWith('test-')) out.push(path)
  }
  return out
}

/** The 1-based lines of `source` that name a locale in code (comment lines are skipped). */
export function localeLiteralLines(source: string): number[] {
  const lines: number[] = []
  source.split('\n').forEach((line, i) => {
    if (/^\s*(\/\/|\*|\/\*)/.test(line)) return
    if (LOCALE_LITERAL.test(line)) lines.push(i + 1)
  })
  return lines
}

describe('one home for Intl locales', () => {
  it('finds a locale literal in code, in any quote, and not in a comment', () => {
    const constructed = [
      "const a = n.toLocaleString('de-DE')",
      '// the old code said toLocaleString(\'de-DE\')',
      'const b = new Intl.NumberFormat("en-GB").format(n)',
      ' * a doc line naming `de-DE`',
      'const c = date.toLocaleDateString(`de-DE`)',
      "const d = n.toLocaleString('de')",
    ].join('\n')
    expect(localeLiteralLines(constructed)).toEqual([1, 3, 5])
  })

  it('names a locale nowhere in the app source but the formatter module', () => {
    const found: string[] = []
    const allowedSeen = new Set<string>()
    for (const file of sourceFiles(SRC)) {
      const rel = relative(SRC, file)
      if (rel === HOME) continue
      const lines = localeLiteralLines(readFileSync(file, 'utf8'))
      if (lines.length === 0) continue
      if (ALLOWED[rel] !== undefined) allowedSeen.add(rel)
      else for (const line of lines) found.push(`${rel}:${line} — format through i18n/localeFormat.ts with the app language`)
    }
    expect(found).toEqual([])
    expect([...allowedSeen].sort(), 'a listed file no longer names a locale: remove it from ALLOWED').toEqual(Object.keys(ALLOWED).sort())
  })
})

describe('the formatter module', () => {
  it('writes figures in the app language, German by default', () => {
    expect(intlLocale('de')).toBe('de-DE')
    expect(intlLocale('en')).toBe('en-GB')
    expect(intlLocale('fr')).toBe('de-DE')
    expect(formatNumberIn('de', 1234.5)).toBe('1.234,5')
    expect(formatNumberIn('en', 1234.5)).toBe('1,234.5')
    expect(formatNumberIn('en', 0.93127, { maximumFractionDigits: 4 })).toBe('0.9313')
    expect(formatMoneyIn('de', 34.99, 'eur')).toBe('34,99 €')
    expect(formatMoneyIn('en', 34.99, 'EUR')).toBe('€34.99')
    const date = new Date(Date.UTC(2026, 11, 31, 12))
    expect(formatDateIn('de', date, { timeZone: 'UTC' })).toBe('31.12.2026')
    expect(formatDateIn('en', date, { timeZone: 'UTC' })).toBe('31/12/2026')
  })
})
