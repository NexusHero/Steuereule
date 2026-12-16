import { toWireAmount, type MoneyUnit, type WireMoney } from '../common/cents'

type InvoiceMoney = { kind: 'none' | 'review' } | { kind: 'exact'; amount: WireMoney }

const TOTAL = /\b(?:rechnungsbetrag|gesamtbetrag|endbetrag|zu zahlen|gesamtsumme|summe|endsumme|gesamt|total|betrag der zuwendung)\b/i
const CURRENCY = /€|(?<![\p{L}_])(?:eur(?:o)?|chf|sfr\.?|fr\.|franken)(?![\p{L}_])/giu
/** Currency markers also protect the chat from silently taking one of several amounts. */
export function currencyCount(text: string): number {
  return text.match(CURRENCY)?.length ?? 0
}

export function hasNonEuroCurrency(text: string): boolean {
  return OTHER_CURRENCY.test(text) || /(?<![\p{L}_])(?:chf|sfr\.?|fr\.|franken)(?![\p{L}_])/iu.test(text)
}

const OTHER_CURRENCY = /[$£¥]|(?<![\p{L}_])(?:usd|gbp|cad|aud|pln|czk|sek|nok|dkk|jpy)(?![\p{L}_])/iu
const REVIEW = { kind: 'review' } as const

/** Parse the amount directly adjacent to a currency. No Number, parseFloat, guess by country or FX. */
function adjacent(text: string, before: boolean): string | null {
  if (before && /(?:[-−+][ \t]+|\d[ \t]+)\d[\d.,'’]{0,28}$/.test(text.trimEnd())) return null
  if (!before && /^\d{1,3}[ \t]+\d{3}(?!\d)/.test(text.trimStart())) return null
  const match = before
    ? /(?:^|[^\d.,'’+−-])(\d[\d.,'’–-]{0,28})$/.exec(text.trimEnd())
    : /^(\d[\d.,'’–-]{0,28})(?![\d.,'’])/.exec(text.trimStart())
  return match?.[1] ?? null
}

function amountOf(raw: string, unit: MoneyUnit): WireMoney | null {
  let token = raw.replace(/[’]/g, "'")
  if (unit === 'rappen') token = token.replace(/\.[–-]$/, '.00')
  // A single, unqualified three-place fraction is ambiguous. Grouping dots need a decimal comma.
  if (/^\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(token)) token = token.replaceAll('.', '')
  if (unit === 'rappen' && /^\d{1,3}(?:'\d{3})+(?:[.,]\d{1,2})?$/.test(token)) token = token.replaceAll("'", '')
  if (!/^\d+(?:[.,]\d{1,2})?$/.test(token)) return null
  try {
    return toWireAmount(unit, token.replace(',', '.'))
  } catch {
    return null
  }
}

/** Generic invoices only. Certificates with a fixed currency have separate, typed readers. */
export function invoiceMoney(text: string, businessTotal?: (line: string) => boolean): InvoiceMoney {
  if (OTHER_CURRENCY.test(text)) return REVIEW
  const lines = text.replace(/\bin EUR[ \t]{1,5}(\d[\d.,]{0,20})[ \t]{1,5}EUR\b/gi, '$1 EUR').replace(/(?<=\d)[\u00a0\u202f](?=\d)/g, '').split(/\r?\n/)
  const isTotal = businessTotal ?? ((line: string) => TOTAL.test(line))
  const totals = lines.filter(line => isTotal(line) && /\d/.test(line))
  if (businessTotal && !totals.length) return REVIEW
  const currencies = new Set<MoneyUnit>()
  let candidate: WireMoney | undefined
  for (const rawLine of lines) {
    // Business receipts also print groups with ordinary spaces. Only join complete decimal amounts.
    const line = businessTotal ? rawLine.replace(/(?<![\d.,'’])(\d{1,3}(?: \d{3}){1,3},\d{2})(?!\d)/g, token => token.replaceAll(' ', '')) : rawLine
    const relevant = !totals.length || isTotal(line)
    let matched = false
    for (const mark of line.matchAll(CURRENCY)) {
      const unit = /^(?:€|eur)/i.test(mark[0]) ? 'cent' : 'rappen'
      currencies.add(unit)
      if (!relevant) continue
      const start = mark.index
      const left = adjacent(line.slice(Math.max(0, start - 34), start), true)
      const right = adjacent(line.slice(start + mark[0].length, start + mark[0].length + 34), false)
      // A receipt date after the currency does not constitute a second amount.
      if (left && right && !/^\d{1,2}\.\d{1,2}\.\d{4}$/.test(right)) return REVIEW
      const raw = left ?? right
      if (!raw) continue
      const value = amountOf(raw, unit)
      if (!value) return REVIEW
      // Only collapse repeated totals, never two unlabelled items at the same price.
      if (candidate && (!totals.length || JSON.stringify(candidate) !== JSON.stringify(value))) return REVIEW
      candidate = value
      matched = true
    }
    if (businessTotal && relevant && !matched && /\d/.test(line)) return REVIEW
  }
  if (currencies.size > 1) return REVIEW
  if (candidate) return { kind: 'exact', amount: candidate }
  if (currencies.size || totals.length || (/\b(?:rechnung|invoice)\b/i.test(text) && /\d/.test(text))) return REVIEW
  return { kind: 'none' }
}
