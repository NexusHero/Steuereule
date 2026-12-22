import { exactCentsFromText, exactRappenFromText } from '@steuereule/core'

const values = /(?<![\d.,’'])(?:\d{1,3}(?:[.’' ]\d{3}){1,3}|\d{1,12})(?:[,.]\d{2})?(?![\d.,’'])/gu

function containsAmount(text: string, value: string, swiss: boolean) {
  const convert = swiss ? exactRappenFromText : exactCentsFromText
  if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(value)) return false
  return [...text.matchAll(values)].some(match => {
    const amount = match[0]
    const after = text.slice(match.index + amount.length)
    if (/^\s*%/.test(after) || /\b(?:USD|GBP|CAD|JPY)\b|[$£¥]/i.test(text)) return false
    if (/^(?:19|20)\d\d$/.test(amount) && !/^\s*(EUR|CHF|€)/i.test(after)) return false
    const fixed = amount.replace(/[’' ]/g, '').replace(/\.(?=\d{3}(?:[.,]|$))/g, '').replace(',', '.')
    return convert(fixed) === convert(value)
  })
}

/** Only present an unambiguous original, never the first matching number in a document. */
export function locateReceiptLine(pages: readonly string[], field: string, value: string, person?: 'A' | 'B') {
  const matches: { page: number; line: string }[] = []
  const swiss = field === 'bruttolohn-total'
  const label = swiss ? /bruttolohn|salaire brut|salario lordo/i : /spende|zuwendung|gesamtbetrag|gesamtsumme|geldbetrag/i
  let owner: string | undefined
  for (const [index, page] of pages.entries()) {
    for (const line of page.split(/\r?\n/)) {
      owner = /^\s*Person\s+([AB])\b/i.exec(line)?.[1]?.toUpperCase() ?? owner
      if (person && owner && owner !== person) continue
      if (!label.test(line) || (swiss ? /€|\bEUR\b/i : /\bCHF\b/i).test(line)) continue
      if (containsAmount(line.replace(/^\s*\d{1,2}\.\s+/, ''), value, swiss)) matches.push({ page: index + 1, line })
    }
  }
  if (matches.length === 1) return matches[0]!
  return new Set(matches.map(item => item.page)).size === 1 ? { page: matches[0]!.page } : null
}
