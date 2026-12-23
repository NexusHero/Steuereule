/**
 * Finds German UI copy written into source code instead of the translation files (used by
 * germanCopy.test.tsx). Text an English user would otherwise see in German, found in three forms:
 *   - a JSX text node with letters (`<Text>Speichern</Text>`),
 *   - a string literal that reads as German: it has a German letter or quote (ä ö ü ß „ “), or a space and
 *     at least two common German words; a label attribute (`accessibilityLabel="…"`, `placeholder`, `title`,
 *     `label`, `accessibilityHint`) with any letters counts too,
 *   - an inline default of a translation call (`tr('key', 'Text')`): the key exists in both languages
 *     (usedKeys.test.tsx), so the default only ever repeats the German text.
 * It reads the source as text (the repository's TypeScript 7 has no stable parser API), so it is strict on
 * purpose and blind to a single plain word in a string literal such as 'Speichern'; JSX text and label
 * attributes catch those where they are shown.
 */

export interface GermanCopyFinding {
  readonly kind: 'jsx-text' | 'string' | 'inline-default'
  readonly text: string
}

const GERMAN_LETTER = /[äöüÄÖÜß„“]/
const GERMAN_WORDS = new Set([
  'und', 'oder', 'nicht', 'der', 'die', 'das', 'ist', 'für', 'mit', 'sie', 'ein', 'eine', 'einen', 'wird', 'werden',
  'bitte', 'noch', 'auf', 'zu', 'von', 'im', 'den', 'dem', 'des', 'sind', 'kein', 'keine', 'nur', 'auch', 'wenn',
  'hier', 'jetzt', 'aus', 'bei', 'nach', 'zum', 'zur', 'ihr', 'ihre', 'dein', 'deine', 'du', 'wir', 'es', 'kann',
  'können', 'hat', 'haben', 'als', 'wie', 'was', 'mehr', 'schon', 'alle', 'diese', 'dieser', 'dieses', 'erst',
])
// Linear: the regexes take the quoted content as a whole; whether it holds two letters is tested apart (Sonar S8786).
const LABEL_ATTRIBUTE = /\b(?:accessibilityLabel|accessibilityHint|placeholder|title|label)=(?:"([^"\n]*)"|'([^'\n]*)')/g
const TWO_LETTERS = /[A-Za-z]{2,}/
const TWO_GERMAN_LETTERS = /[A-Za-zÄÖÜäöüß]{2,}/

/** Where a `/` starts a regular expression literal rather than a division: after an operator or a bracket. */
const BEFORE_REGEX = /(?:[=(,:[!&|?{;]|\breturn)\s*$/

/** The index just past a quoted string (or template) that opens at `start`. */
function endOfString(source: string, start: number): number {
  const quote = source[start]
  for (let at = start + 1; at < source.length; at += 1) {
    const char = source[at]
    if (char === '\\') at += 1
    else if (char === quote || (quote !== '`' && char === '\n')) return at + 1
  }
  return source.length
}

/** The index just past a regular expression literal that opens at `start` (a `/` inside `[…]` does not close it). */
function endOfRegex(source: string, start: number): number {
  let inClass = false
  for (let at = start + 1; at < source.length; at += 1) {
    const char = source[at]
    if (char === '\\') at += 1
    else if (char === '\n') return at
    else if (char === '[') inClass = true
    else if (char === ']') inClass = false
    else if (char === '/' && !inClass) return at + 1
  }
  return source.length
}

const blank = (text: string): string => text.replace(/[^\n]/g, ' ')

/** Blanks out comments and regular expression literals so their text is not read as code; strings stay. */
function withoutComments(source: string): string {
  let out = ''
  let index = 0
  while (index < source.length) {
    const char = source[index]!
    const next = source[index + 1]
    if (char === '/' && next === '/') {
      const end = source.indexOf('\n', index)
      const stop = end === -1 ? source.length : end
      out += ' '.repeat(stop - index)
      index = stop
    } else if (char === '/' && next === '*') {
      const end = source.indexOf('*/', index + 2)
      const stop = end === -1 ? source.length : end + 2
      out += blank(source.slice(index, stop))
      index = stop
    } else if (char === '/' && BEFORE_REGEX.test(out.slice(-40))) {
      const stop = endOfRegex(source, index)
      out += blank(source.slice(index, stop))
      index = stop
    } else if (char === "'" || char === '"' || char === '`') {
      const stop = endOfString(source, index)
      out += source.slice(index, stop)
      index = stop
    } else {
      out += char
      index += 1
    }
  }
  return out
}

/** True when a piece of text reads as German. */
export function readsGerman(text: string): boolean {
  if (GERMAN_LETTER.test(text)) return true
  if (!/\s/.test(text.trim())) return false
  const words = text.toLowerCase().match(/[a-zäöüß]+/g) ?? []
  return words.filter((word) => GERMAN_WORDS.has(word)).length >= 2
}

const STRING = /(['"])((?:\\.|(?!\1)[^\\\n])*)\1|`((?:\\.|[^\\`])*)`/g
const INLINE_DEFAULT = /\b(?:t|tr|translate)\(\s*(['"`])[A-Za-z0-9_.-]+\1\s*,\s*(['"`])((?:\\.|(?!\2)[^\\])*)\2/g
/** Text between a tag's `>` and the next `<` or `{`, on a line that is not an arrow (`=>`) or a comparison. */
const JSX_TEXT = /(?<![=-])>([^<>{}=;&|()]+)(?=[<{])/g
/** Code between a generic's `>` and the next `<` (`case 'x': return <Mask`, `Record<A, B>; interface …`) is no text. */
const CODE_WORD = /\b(?:case|return|readonly|interface|type|const|let|export|import|function|extends|default|as|typeof|keyof)\b/
/** `</Text> : measured ? <Text>`: the operators of a ternary between two elements, no text. */
const TERNARY = /^[?:]\s|\s[?:]$/

export function findGermanCopy(source: string, isTsx: boolean): GermanCopyFinding[] {
  const code = withoutComments(source)
  const found: GermanCopyFinding[] = []
  const defaults = new Set<number>()
  for (const match of code.matchAll(INLINE_DEFAULT)) {
    found.push({ kind: 'inline-default', text: match[3]! })
    defaults.add(match.index! + match[0].length - match[3]!.length - 2)
  }
  for (const match of code.matchAll(STRING)) {
    if (defaults.has(match.index!)) continue
    const text = match[2] ?? match[3] ?? ''
    if (/^\s*(?:import|export)\b[^\n]*\bfrom\s*$/.test(code.slice(code.lastIndexOf('\n', match.index!) + 1, match.index))) continue
    if (readsGerman(text)) found.push({ kind: 'string', text })
  }
  if (isTsx) {
    for (const match of code.matchAll(LABEL_ATTRIBUTE)) {
      const label = match[1] ?? match[2]!
      if (TWO_LETTERS.test(label) && !readsGerman(label)) found.push({ kind: 'string', text: label })
    }
    const strings = code.replace(STRING, (literal) => literal.replace(/[^\n]/g, ' '))
    for (const match of strings.matchAll(JSX_TEXT)) {
      if (!TWO_GERMAN_LETTERS.test(match[1]!)) continue
      const text = match[1]!.replace(/\s+/g, ' ').trim()
      if (text && !CODE_WORD.test(text) && !TERNARY.test(text)) found.push({ kind: 'jsx-text', text })
    }
  }
  return found
}
