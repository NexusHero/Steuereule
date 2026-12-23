import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { findGermanCopy, readsGerman, type GermanCopyFinding } from '../../test/germanCopy'
import baseline from './germanCopy.baseline.json'

// UI copy lives in locales/de.json with its English in locales/en.json, never in a screen (WEB-17): a German
// text written into a screen shows in German to an English user too. This test finds such text in
// the UI folders listed in SCANNED (see test/germanCopy.ts for what counts).
//
// Two kinds of German stay in code on purpose and are not reported:
//   - DELIBERATELY_GERMAN: modules whose German is the point (an official form's printed line titles, the
//     legal texts that are binding in German only). Each says why at its top.
//   - germanCopy.baseline.json: German strings that are data, not copy, per file: interview answer values
//     the core matches on ('Selbstständig', 'Nur in der Schweiz'), an assessment status ('geprüft'), a printed
//     line text the viewer compares with, test-kit data. Shrink-only: a string that goes is struck from it,
//     and a new German text fails here; real copy goes to the translation files instead.

const SRC = path.resolve(__dirname, '..')
const SCANNED = ['screens', 'navigation', 'routing', 'chat', 'forms', 'household', 'documents']

/** Modules that are German by design, with the reason. Each file says so in its own header too. */
const DELIBERATELY_GERMAN: Readonly<Record<string, string>> = {
  'screens/legal/texts.ts': 'Impressum, Datenschutzerklärung and AGB are published and binding in German only; the legal screen shows them as they are.',
  'documents/officialFormNames.ts': 'the names of the official BMF Vordrucke as the printed forms carry them; the tax office only knows the German forms.',
  'documents/formLineMapping.ts': 'the official Vordruck names and line/Kennziffer references a field lands on, as printed on the German forms.',
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return sourceFiles(full)
    return /\.tsx?$/.test(entry.name) && !/\.(test|d)\.tsx?$/.test(entry.name) ? [full] : []
  })
}

const describeFinding = ({ kind, text }: GermanCopyFinding): string => `${kind}: ${text}`

function scan(): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  const files = SCANNED.flatMap((dir) => sourceFiles(path.join(SRC, dir)))
  files.push(path.join(SRC, 'icons/Glyphs.tsx'))
  for (const file of files) {
    const relative = path.relative(SRC, file).split(path.sep).join('/')
    if (relative in DELIBERATELY_GERMAN) continue
    const found = findGermanCopy(readFileSync(file, 'utf8'), file.endsWith('.tsx')).map(describeFinding)
    if (found.length > 0) out[relative] = found.sort()
  }
  return out
}

/** What is found beyond the baseline, and what the baseline lists that is no longer there. */
function againstBaseline(actual: Record<string, string[]>, listed: Record<string, string[]>) {
  const minus = (a: Record<string, string[]>, b: Record<string, string[]>) =>
    Object.entries(a).flatMap(([file, texts]) => {
      const rest = [...(b[file] ?? [])]
      return texts.filter((text) => {
        const at = rest.indexOf(text)
        if (at === -1) return true
        rest.splice(at, 1)
        return false
      }).map((text) => `${file}: ${text}`)
    })
  return { added: minus(actual, listed), removed: minus(listed, actual) }
}

describe('German UI copy stays in the translation files', () => {
  it('no screen holds German copy beyond the shrink-only baseline, and the baseline lists only what is still there', () => {
    expect(againstBaseline(scan(), baseline as Record<string, string[]>)).toEqual({ added: [], removed: [] })
  })

  it('every deliberately German module still exists and says why at its top', () => {
    for (const file of Object.keys(DELIBERATELY_GERMAN)) {
      expect(readFileSync(path.join(SRC, file), 'utf8').slice(0, 800), file).toMatch(/German/)
    }
  })

  it.each([
    ['<Text style={styles.title}>Deine Belege</Text>', 'jsx-text: Deine Belege'],
    ['<Text>\n  Speichern\n</Text>', 'jsx-text: Speichern'],
    ["const hint = 'Bitte gib eine gültige Zahl ein.'", 'string: Bitte gib eine gültige Zahl ein.'],
    ['const hint = "Das ist noch nicht gespeichert"', 'string: Das ist noch nicht gespeichert'],
    ['const label = `Zurück zu ${name}`', 'string: Zurück zu ${name}'],
    ['<Pressable accessibilityLabel="Schließen" />', 'string: Schließen'],
    ['<Pressable accessibilityLabel="Verwerfen" />', 'string: Verwerfen'],
    ["tr('advisor.chat.applyButton', 'Jetzt übernehmen')", 'inline-default: Jetzt übernehmen'],
    ["tr('advisor.chat.dismissButton', 'Verwerfen')", 'inline-default: Verwerfen'],
  ])('a constructed violation is found: %s', (source, expected) => {
    expect(findGermanCopy(source, true).map(describeFinding)).toEqual([expected])
  })

  it('a constructed violation fails the baseline', () => {
    const constructed = { 'screens/workdays/WorkdaysScreen.tsx': ['jsx-text: Speichern'] }
    expect(againstBaseline(constructed, {}).added).toEqual(['screens/workdays/WorkdaysScreen.tsx: jsx-text: Speichern'])
    expect(againstBaseline({}, constructed).removed).toEqual(['screens/workdays/WorkdaysScreen.tsx: jsx-text: Speichern'])
  })

  it.each([
    "<Text style={styles.title}>{tr('belege.titel')}</Text>",
    "import { ReceiptsScreen } from '../receipts/ReceiptsScreen'",
    "const testID = 'beleg-zuordnung-fehler'",
    "// Bitte nicht löschen: der Kommentar ist kein Text",
    "/* Die Erklärung für das Feld */ const x = 1",
    'const ok = items.filter((item) => item.count > 0 && item.name < limit)',
    'const list: Array<Receipt> = []',
    "const sentence = 'Please enter a valid number'",
    "<Text>{count}</Text>",
    "const unit = '€'",
    "const CODE = /(`+)([\\s\\S]*?)\\1/g\n// it's the code span, not a string`",
    "{isStandard ? <Text>{a}</Text> : measured ? <Text>{b}</Text> : null}",
    '<View>{items.map((item) => <Row key={item.id} />)}</View>',
  ])('is not reported: %s', (source) => {
    expect(findGermanCopy(source, true)).toEqual([])
  })

  it('reads a sentence as German by its words, a key or an English sentence not', () => {
    expect(readsGerman('Das geht nur mit Konto')).toBe(true)
    expect(readsGerman('ausdruck.direkteingabe.gespeichert')).toBe(false)
    expect(readsGerman('The receipt is saved')).toBe(false)
  })
})
