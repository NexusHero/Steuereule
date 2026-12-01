// The text of an HTML page for the data scripts that read official pages (BMF, ELSTER) and for the docs
// checks. A scanner, not a regex replacement: every `<` starts markup and is consumed with it, so nothing
// that could be a tag survives, however tags are nested or broken (CodeQL #117-122). Comments and the
// bodies of <script> and <style> go entirely; an end tag counts in any case and with any spacing
// (`</SCRIPT >`), as browsers read it. Entities are left as they are, for the caller to decode.

const RAW_TEXT_ELEMENTS = new Set(['script', 'style'])

/**
 * @param {string} html
 * @param {{ tagSeparator?: string }} [options] what replaces each tag (default: nothing)
 * @returns {string}
 */
export function htmlText(html, { tagSeparator = '' } = {}) {
  const lower = html.toLowerCase()
  let out = ''
  let at = 0
  while (at < html.length) {
    const open = html.indexOf('<', at)
    if (open === -1) {
      out += html.slice(at)
      break
    }
    out += html.slice(at, open)
    if (html.startsWith('<!--', open)) {
      // A comment ends at the first `-->` or `--!>`; an unterminated one runs to the end.
      const ends = [lower.indexOf('-->', open + 4), lower.indexOf('--!>', open + 4)].filter((i) => i !== -1)
      if (ends.length === 0) break
      const end = Math.min(...ends)
      at = end + (lower.startsWith('-->', end) ? 3 : 4)
      out += tagSeparator
      continue
    }
    const close = html.indexOf('>', open + 1)
    if (close === -1) break
    const name = /^[a-z][a-z0-9-]*/.exec(lower.slice(open + 1, close))?.[0]
    at = close + 1
    out += tagSeparator
    if (name !== undefined && RAW_TEXT_ELEMENTS.has(name)) {
      // Raw text up to the matching end tag: `</script` followed by whitespace, `/` or `>`.
      const endTag = new RegExp(`</${name}[\\s/>]`, 'g')
      endTag.lastIndex = at
      const end = endTag.exec(lower)
      if (end === null) break
      const endClose = html.indexOf('>', end.index)
      if (endClose === -1) break
      at = endClose + 1
      out += tagSeparator
    }
  }
  return out
}
