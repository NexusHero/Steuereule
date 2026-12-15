import { asCents, roundHalfUp, WHOLE_EURO, type Cents } from '../common/cents'
import { isWithheldCapitalTax, type CapitalFieldId } from './capital'
import { documentLines, documentYear, printedAmountsCents } from './document-amounts'

/**
 * The bank's Steuerbescheinigung for private customers (Jahressteuerbescheinigung, BMF-Schreiben vom
 * 15.12.2017, Muster I zu § 45a Abs. 2 EStG): its rows read deterministically into the capital mask.
 * A row the reader does not find stays absent, never 0. The „davon“ rows split a total and are skipped.
 */
const TITLE = /(?:jahres)?steuerbescheinigung|bescheinigung\s+(?:ü|ue)ber\s+kapitalertr/i
const MARKERS = [/kapitalertr(?:ä|ae)ge/i, /kapitalertragsteuer/i, /sparer-?pauschbetrag/i]

/** @pure-helper — a Steuerbescheinigung, told by its title and two of the rows every one prints. */
export function looksLikeCapitalCertificate(text: string): boolean {
  if (!text || !TITLE.test(text)) return false
  return MARKERS.filter((re) => re.test(text)).length >= 2
}

export interface CapitalCertificateRead {
  readonly taxYear: number | null
  /** Cents, retaining both fractional digits for taxes withheld; absent = not read. */
  readonly fields: Partial<Record<CapitalFieldId, Cents>>
}

/** A row that splits the total above it: it starts with „davon“. */
const SPLIT_ROW = /^davon\b/i
/** Foreign, creditable, refunded or loss rows: anywhere on the line. */
const NOT_DOMESTIC_ROW = /ausl(?:ä|ae)ndische|anrechenbar|erstattet|noch\s+nicht\s+angerechnet|verlust/i

/** In the order Muster I prints them; the first rule that matches a line reads its last amount. */
const RULES: readonly { readonly field: CapitalFieldId; readonly match: RegExp }[] = [
  { field: 'sparerPauschbetrag', match: /sparer-?pauschbetrag/i },
  { field: 'kirchensteuer', match: /kirchensteuer/i },
  { field: 'solidaritaetszuschlag', match: /solidarit(?:ä|ae)tszuschlag/i },
  { field: 'kapitalertragsteuer', match: /kapitalertragsteuer/i },
  { field: 'kapitalertraege', match: /h(?:ö|oe)he\s+der\s+kapitalertr(?:ä|ae)ge|^kapitalertr(?:ä|ae)ge\b/i },
]

/** § 45a Abs. 2 EStG: the Steuerbescheinigung's figures for the Anlage KAP. */
export function parseCapitalCertificate(text: string): CapitalCertificateRead {
  const fields: Partial<Record<CapitalFieldId, Cents>> = {}
  for (const line of documentLines(text)) {
    // „davon …“ splits a total (Aktienveräußerungen, Termingeschäfte); „anrechenbar“ is foreign tax.
    if (SPLIT_ROW.test(line) || NOT_DOMESTIC_ROW.test(line)) continue
    const rule = RULES.find((r) => r.match.test(line))
    if (rule === undefined || fields[rule.field] !== undefined) continue
    const amounts = printedAmountsCents(line).filter((a) => a >= 0)
    const last = amounts.at(-1)
    if (last === undefined) continue
    const amount = asCents(last)
    fields[rule.field] = isWithheldCapitalTax(rule.field) ? amount : roundHalfUp(amount, WHOLE_EURO)
  }
  return { taxYear: documentYear(text), fields }
}
