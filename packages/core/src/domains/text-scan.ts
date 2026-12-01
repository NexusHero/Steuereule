// Linear-time stand-ins for two regex shapes the OCR readers need. As regexes they are tried from every
// occurrence of the first word to the end of the line, quadratic in the length of a line that repeats
// that word (CodeQL #105-114; ADR-0106 D1). Both functions give the same answer as the regex they replace.

/** The line terminators of `.` in a regex without the `s` flag. */
const LINE_TERMINATOR = /[\n\r\u2028\u2029]/

/**
 * @pure-helper — a linear-time stand-in for a regex search in OCR text; no tax rule.
 * Whether `first` and, after it on the same line, `then` occur: `/first.*then/` without backtracking.
 * The earliest `first` of a line leaves the most room for `then`, so one search per line suffices.
 * Neither pattern may be global or sticky.
 */
export function occursInOrder(text: string, first: RegExp, then: RegExp): boolean {
  for (const line of text.split(LINE_TERMINATOR)) {
    const head = first.exec(line)
    if (head !== null && then.test(line.slice(head.index + head[0].length))) return true
  }
  return false
}

/**
 * @pure-helper — a linear-time stand-in for a regex search in OCR text; no tax rule.
 * Whether a whitespace-separated word matching `inWord` is directly followed by a word matching `nextWord`:
 * `/a\S*\s+b/` becomes `wordThenWord(text, /a/, /^b/)`. `\S*` can only end where its word ends, so the
 * regex says exactly this. Neither pattern may be global or sticky.
 */
export function wordThenWord(text: string, inWord: RegExp, nextWord: RegExp): boolean {
  const words = text.split(/\s+/)
  for (let i = 0; i + 1 < words.length; i += 1) {
    if (inWord.test(words[i]!) && nextWord.test(words[i + 1]!)) return true
  }
  return false
}
