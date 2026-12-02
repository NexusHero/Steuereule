// Has the BMF published a new or changed Programmablaufplan pseudocode? (workflow `BMF PAP watch`, weekly)
// Reads the index of the BMF Steuerrechner, fetches every pseudocode it lists and compares it with the copies in
// packages/tarif/src/__fixtures__/bmf-pap-xml/ (manifest.json): a name not known yet is a new year to add to the
// core, a known name with other bytes is a changed PAP (a new Stand) to check. The job only reports: changing the
// core and the fixtures stays a reviewed change.
//
// Exit 0: nothing new. Exit 1: a new or changed pseudocode (report written). Exit 2: the BMF site could not be read.
// The report goes to $BMF_PAP_WATCH_REPORT (Markdown).
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const INDEX = 'https://www.bmf-steuerrechner.de/interface/pseudocodes.xhtml'
const FILE = (name) => `https://www.bmf-steuerrechner.de/javax.faces.resource/daten/xmls/${name}.xml.xhtml`
const MANIFEST = new URL('../../packages/tarif/src/__fixtures__/bmf-pap-xml/manifest.json', import.meta.url)
// Only names of this form are fetched; the URL is built from the name, never taken from the page.
const NAME = /daten\/xmls\/(Lohnsteuer\d{4}[A-Za-z]*)\.xml\.xhtml/g

/** The pseudocode names the index page links to, in order of first appearance. */
export function listedPseudocodes(html) {
  return [...new Set([...html.matchAll(NAME)].map((m) => m[1]))]
}

/** New names, changed files and unreadable ones, against the known copies. */
export function compare(known, listed, fetched) {
  const byName = new Map(known.map((entry) => [entry.name, entry]))
  const result = { added: [], changed: [], unreachable: [] }
  for (const name of listed) {
    const got = fetched[name]
    if (!got) {
      result.unreachable.push(name)
      continue
    }
    const mine = byName.get(name)
    if (!mine) result.added.push({ name, stand: got.stand })
    else if (mine.sha256 !== got.sha256) result.changed.push({ name, stand: got.stand, knownStand: mine.stand })
  }
  return result
}

export function report({ added, changed, unreachable }) {
  const lines = ['## BMF Programmablaufplan: new or changed pseudocode', '']
  if (added.length > 0) {
    lines.push('**New:**', ...added.map((a) => `- ${a.name} (Stand ${a.stand ?? 'unknown'}): ${FILE(a.name)}`), '')
    lines.push(
      'For a new tax year: add its coefficients to `packages/tarif/src/tax-years.ts` and `packages/core/src/math/tax-parameters.ts`, its',
      'transcription to `__fixtures__/bmf-pap.ts`, the file and its manifest entry to `__fixtures__/bmf-pap-xml/`, and',
      'literal BMF Steuerrechner values to `__fixtures__/bmf-reference.<year>.json`; `pap-xml.test.ts` then compares them.',
      'For the wage tax: run `node packages/tarif/scripts/generate-wage-tax.mjs`, add the year to `WAGE_TAX_YEARS` in',
      '`packages/tarif/src/wage-tax/wage-tax.ts` and fetch its values with `node scripts/tax-reference/fetch-bmf-lst.mjs <year>`.',
      '',
    )
  }
  if (changed.length > 0) {
    lines.push('**Changed** (the file the BMF publishes now differs from the copy in the repository):')
    lines.push(...changed.map((c) => `- ${c.name}: Stand ${c.knownStand ?? 'unknown'} in the repository, Stand ${c.stand ?? 'unknown'} now`), '')
    lines.push(
      'Replace the copy, update its manifest entry, regenerate the wage tax (`node packages/tarif/scripts/generate-wage-tax.mjs`)',
      'and refetch its BMF values (`node scripts/tax-reference/fetch-bmf-lst.mjs <year>`); `pap-xml.test.ts` says whether a coefficient moved.',
      '',
    )
  }
  if (unreachable.length > 0) lines.push(`Could not be read this time: ${unreachable.join(', ')}`, '')
  return lines.join('\n')
}

async function fetchText(url) {
  const response = await fetch(url, { headers: { 'User-Agent': 'SteuerEule-CI (BMF PAP watch)' }, signal: AbortSignal.timeout(30_000) })
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`)
  return Buffer.from(await response.arrayBuffer())
}

async function main() {
  const out = process.env.BMF_PAP_WATCH_REPORT ?? 'bmf-pap-watch.md'
  const known = JSON.parse(readFileSync(MANIFEST, 'utf8')).pseudocodes
  let listed
  try {
    listed = listedPseudocodes((await fetchText(INDEX)).toString('utf8'))
  } catch (error) {
    // The report becomes an issue: it carries a fixed sentence, not text from the network; the details go to the log.
    writeFileSync(out, 'The BMF index of pseudocodes could not be read; see the job log.\n')
    console.log(`BMF index not readable: ${String(error)}`)
    process.exit(2)
  }
  const fetched = {}
  for (const name of listed) {
    try {
      const bytes = await fetchText(FILE(name))
      // Only a value of the exact form YYYY-MM-DD HH:MM reaches the report (it becomes an issue).
      const stand = /Stand:\s*(\d{4}-\d{2}-\d{2} \d{2}:\d{2})\b/.exec(bytes.toString('utf8'))?.[1]
      fetched[name] = { sha256: createHash('sha256').update(bytes).digest('hex'), stand }
    } catch {
      // reported as unreachable by compare()
    }
  }
  const result = compare(known, listed, fetched)
  const text = report(result)
  writeFileSync(out, text)
  console.log(text)
  if (result.added.length > 0 || result.changed.length > 0) process.exit(1)
  if (result.unreachable.length > 0) process.exit(2)
  console.log(`BMF PAP watch: ${listed.join(', ')} unchanged`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main()
