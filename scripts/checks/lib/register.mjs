// Parses the two pipe tables of the requirements register, as lib/html-doc.mjs reads them from
// docs/requirements/register.html (the summary table and the
// Traceability matrix) into structured rows, and extracts file-path citations from a cell.
//
// Deliberately hand-rolled rather than a Markdown-table library: the format here is one
// row per line (no multi-line cells), which a ~40-line parser handles completely, and a
// dependency buys nothing extra for that shape.

// `html` is the pages of docs/ themselves (ADR-0116): a citation of a document is checked like one of a test.
const KNOWN_EXTENSIONS = 'ts|tsx|mjs|md|html|puml|svg'

// Backtick-fenced path-like citation, with brace-expansion support
// (`apps/api/test/cockpit.{http,service,integration}.test.ts`) and an optional trailing
// `:123` / `:123-456` line locator.
const CITATION_RE = new RegExp('`([\\w{},./-]+\\.(?:' + KNOWN_EXTENSIONS + '))(:[\\d,-]+)?`', 'g')

/**
 * Bash-style single-level brace expansion: `a.{b,c}.d` -> ['a.b.d', 'a.c.d'].
 * @param {string} str
 * @returns {string[]}
 */
export function expandBraces(str) {
  const m = str.match(/\{([^{}]+)\}/)
  if (!m) return [str]
  const [full, inner] = m
  const options = inner.split(',')
  return options.flatMap((opt) => expandBraces(str.slice(0, m.index) + opt + str.slice(m.index + full.length)))
}

/**
 * @param {string} cellText
 * @returns {{raw: string, lineRange: string|undefined, paths: string[]}[]}
 */
export function extractCitations(cellText) {
  const out = []
  for (const match of cellText.matchAll(CITATION_RE)) {
    const [, rawPath, lineRange] = match
    out.push({ raw: rawPath, lineRange: lineRange?.slice(1), paths: expandBraces(rawPath) })
  }
  return out
}

// A cell can legitimately contain an escaped pipe (`` `${ip}\|${path}` `` — REQ-010's own
// traceability row, quoting better-auth's rate-limit key literally) to put a literal `|`
// character inside a Markdown table cell without ending it. A naive split on every `|`
// treats that as a column separator, shifting every later cell in the row left by one — for
// REQ-010 specifically, that misread the State column's text as the Location column's,
// which is how this bug was found running the #249 T1 pass (checks 4's German-word/`not met`
// rule then compared the wrong two cells and reported a mismatch that doesn't exist). Split
// only on an unescaped `|`, matching how Markdown itself reads the escape. html-doc.mjs escapes a
// cell's backslashes too (`\\`, CodeQL #119), so the escapes are read in pairs: `\\` is one
// backslash of the text, `\|` stays as it is (the cell text the checks compare has always
// carried a literal pipe that way).
function splitRow(line) {
  const body = line.trim().replace(/^\|/, '').replace(/\|$/, '')
  const cells = ['']
  for (let i = 0; i < body.length; i += 1) {
    const c = body[i]
    if (c === '\\' && i + 1 < body.length) {
      const next = body[i + 1]
      cells[cells.length - 1] += next === '\\' ? '\\' : c + next
      i += 1
    } else if (c === '|') cells.push('')
    else cells[cells.length - 1] += c
  }
  return cells.map((cell) => cell.trim())
}

/**
 * @param {string} text full register.html content
 * @returns {{name: string, headers: string[], rows: {lineNumber: number, cells: string[]}[]}[]}
 */
export function parseTables(text) {
  const lines = text.split('\n')
  const tables = []
  let current = null
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    if (/^\|\s*REQ\s*\|/.test(line)) {
      const sep = lines[i + 1] || ''
      if (!/^\|[\s:-]+\|/.test(sep)) continue
      const headers = splitRow(line)
      current = {
        name: headers.includes('Statement') ? 'summary' : 'traceability',
        headers,
        rows: [],
      }
      tables.push(current)
      i += 1
      continue
    }
    if (current && /^\|\s*REQ-\d{3}\b/.test(line)) {
      current.rows.push({ lineNumber: i + 1, cells: splitRow(line) })
    } else if (current && line.trim() === '') {
      current = null
    }
  }
  return tables
}

/**
 * The column each table uses for test citations, by convention (see register.html's own
 * headers): the summary table's "Acceptance test", the traceability table's "Location".
 */
export function citationColumnIndex(table) {
  const name = table.name === 'summary' ? 'Acceptance test' : 'Location'
  return table.headers.indexOf(name)
}

export function statusColumnIndex(table) {
  const name = table.name === 'summary' ? 'Status' : 'State'
  return table.headers.indexOf(name)
}

export function reqColumnIndex(table) {
  return table.headers.indexOf('REQ')
}
