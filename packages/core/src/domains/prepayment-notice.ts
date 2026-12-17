import type { Cents } from '../common/cents'
import { documentLines, documentYear, printedAmountsCents, printedDates } from './document-amounts'

/**
 * The Finanzamt's Vorauszahlungsbescheid (§ 37 Abs. 3 EStG): the four due dates of the income tax
 * prepayments (10.3., 10.6., 10.9., 10.12.) and their amounts, read deterministically. A date the reader
 * does not find stays null, never 0; the user fills or confirms it in the prepayment panel.
 */
/** The fields of the draft screen `vorauszahlung`: the notice date and the four amounts, 10.3. to 10.12. */
export const PREPAYMENT_NOTICE_FIELDS = ['noticeDate', 'amount1', 'amount2', 'amount3', 'amount4'] as const
export type PrepaymentNoticeField = (typeof PREPAYMENT_NOTICE_FIELDS)[number]

const TITLE = /vorauszahlungsbescheid|bescheid\s+(?:ü|ue)ber\s+(?:die\s+)?(?:festsetzung\s+der\s+)?vorauszahlungen|festsetzung\s+der\s+vorauszahlungen/i
const QUARTER_DAYS = ['03-10', '06-10', '09-10', '12-10'] as const
/** The head line with the notice's own date: „Datum …“, „vom …“, or a place line ending in its date. */
const NOTICE_DATE_LINE = /(?:datum|vom\s+\d|,\s*\d{1,2}\.\d{1,2}\.\d{4}\s*$)/i
const PRINTED_DATE = /\b\d{1,2}\.\d{1,2}\.\d{4}\b/g

/** @pure-helper — a Vorauszahlungsbescheid, told by its title and one of its due dates. */
export function looksLikePrepaymentNotice(text: string): boolean {
  if (!text || !TITLE.test(text)) return false
  return /10\.0?(?:3|6|9)\.|10\.12\./.test(text)
}

export interface PrepaymentNoticeRead {
  readonly taxYear: number | null
  /** The date printed on the notice (ISO), or null. */
  readonly noticeDate: string | null
  /** Einkommensteuer per due date in cents as printed, 10.3. to 10.12.; null where not read. */
  readonly amountsCent: readonly [Cents | null, Cents | null, Cents | null, Cents | null]
}

/** § 37 Abs. 1 EStG: the four income tax prepayments the notice sets for the year. */
export function parsePrepaymentNotice(text: string): PrepaymentNoticeRead {
  const lines = documentLines(text)
  const year = documentYear(text)
  const amounts: [Cents | null, Cents | null, Cents | null, Cents | null] = [null, null, null, null]
  let noticeDate: string | null = null
  for (const line of lines) {
    const dates = printedDates(line)
    // The notice's own date stands in its head, before any due date: „Datum 14.02.2025“ or a dated place line.
    if (noticeDate === null && NOTICE_DATE_LINE.test(line) && dates.length === 1 && !QUARTER_DAYS.some((q) => dates[0]!.endsWith(q))) noticeDate = dates[0]!
    // Solidaritätszuschlag and Kirchensteuer have their own columns or lines; only the income tax is read.
    if (/solidarit|kirchensteuer|zinsen|s(?:ä|ae)umnis/i.test(line) && !/einkommensteuer/i.test(line)) continue
    const printed = [...line.matchAll(PRINTED_DATE)]
    printed.forEach((match, i) => {
      const date = printedDates(match[0])[0]
      const quarter = date === undefined ? -1 : QUARTER_DAYS.findIndex((q) => date.endsWith(q))
      if (quarter < 0 || (year !== null && Number(date!.slice(0, 4)) !== year) || amounts[quarter] !== null) return
      // The first amount after the date, before the next one, is the Einkommensteuer (the notice's first column).
      const after = line.slice(match.index + match[0].length, printed[i + 1]?.index ?? line.length)
      const value = printedAmountsCents(after).find((a) => a >= 0)
      if (value !== undefined) amounts[quarter] = value
    })
  }
  return { taxYear: year, noticeDate, amountsCent: amounts }
}
