import { asCents, type Cents, euroFromCents, roundHalfUp, WHOLE_EURO } from '../common/cents'
import { formatEuro } from '../common/format'
import { prepaymentMinimums, type PrepaymentAdjustment, type PrepaymentNotice } from './prepayment-adjustment'

/**
 * A first draft of the application to adjust the income tax prepayments (§ 37 Abs. 3 EStG), from the
 * proposal of `prepaymentAdjustment`: the new amount of the year, the amount of each open due date and
 * the figures the estimate rests on. A template like the objection draft (`appeal-draft.ts`): the app
 * sends nothing and puts no name, address or tax number in; the user completes it and decides.
 * Always German: it is a letter to a German tax office.
 */

/** A figure the estimate rests on, as the app holds it (profit in the book, rents, …). */
export interface PrepaymentReason {
  readonly label: string
  /** Whole euros. */
  readonly amountEur: Cents
}

export interface PrepaymentAdjustmentDraftInput {
  readonly notice: PrepaymentNotice
  readonly adjustment: Exclude<PrepaymentAdjustment, { kind: 'none' }>
  /** The figures behind the estimate; the letter lists them and adds none of its own. */
  readonly reasons: readonly PrepaymentReason[]
  /** The day of the letter, ISO yyyy-mm-dd. */
  readonly today: string
}

/** What the user fills in: the app does not put a name, an address or a tax number into a letter by itself. */
export const PREPAYMENT_ADJUSTMENT_DRAFT_BLANKS = ['[Dein Name]', '[Deine Anschrift]', '[Finanzamt und Anschrift]', '[Steuernummer]', '[Nachweise]', '[Unterschrift]'] as const

const NOTICE_DATE_BLANK = '[Datum des Vorauszahlungsbescheids]'

const germanDate = (iso: string): string => {
  const [year, month, day] = iso.split('-')
  return `${day}.${month}.${year}`
}

function request(year: number, adjustment: PrepaymentAdjustmentDraftInput['adjustment']): string {
  const from = formatEuro(euroFromCents(adjustment.fixedEur))
  const to = formatEuro(euroFromCents(adjustment.targetEur))
  const subject = `die Vorauszahlungen zur Einkommensteuer ${year} (einschließlich Solidaritätszuschlag und Kirchensteuer)`
  if (adjustment.kind === 'increase') return `ich beantrage, ${subject} freiwillig von bisher ${from} auf ${to} zu erhöhen.`
  const line = `ich beantrage, ${subject} von bisher ${from} auf ${to} herabzusetzen.`
  return adjustment.belowMinimum
    ? `${line} Die voraussichtliche Steuer liegt unter ${formatEuro(prepaymentMinimums(year).perYearEur)}; Vorauszahlungen sind dann nicht festzusetzen (§ 37 Abs. 5 EStG).`
    : line
}

function expected({ from, to }: { readonly from: Cents; readonly to: Cents }): string {
  const low = formatEuro(euroFromCents(roundHalfUp(from, WHOLE_EURO)))
  const high = formatEuro(euroFromCents(roundHalfUp(to, WHOLE_EURO)))
  return low === high ? `voraussichtlich ${high}` : `voraussichtlich zwischen ${low} und ${high}`
}

/** § 37 Abs. 3 EStG: the application to adjust the prepayments, as a German letter with blanks. */
export function prepaymentAdjustmentDraft(input: PrepaymentAdjustmentDraftInput): string {
  const { notice, adjustment } = input
  const open = adjustment.dates.filter((date) => date.open)
  const paidEur = adjustment.dates.filter((date) => !date.open).reduce((sum, date) => sum + date.fixedEur, 0)
  const refund = paidEur > adjustment.targetEur
    ? ['', `Die bereits gezahlten Vorauszahlungen von ${formatEuro(euroFromCents(asCents(paidEur)))} übersteigen den neuen Betrag; ich bitte, den Unterschied zu erstatten.`]
    : []
  const title = adjustment.kind === 'reduce' ? 'Herabsetzung' : 'Erhöhung'
  return [
    '[Dein Name]',
    '[Deine Anschrift]',
    '',
    '[Finanzamt und Anschrift]',
    '',
    germanDate(input.today),
    '',
    'Steuernummer: [Steuernummer]',
    `Antrag auf ${title} der Einkommensteuer-Vorauszahlungen ${notice.year} (§ 37 Abs. 3 EStG)`,
    `Vorauszahlungsbescheid vom ${notice.noticeDate === null ? NOTICE_DATE_BLANK : germanDate(notice.noticeDate)}`,
    '',
    'Sehr geehrte Damen und Herren,',
    '',
    request(notice.year, adjustment),
    '',
    open.length === 1 ? 'Für den noch offenen Termin ergibt sich:' : 'Für die noch offenen Termine ergibt sich:',
    '',
    ...open.map((date) => `- ${germanDate(date.date)}: ${formatEuro(euroFromCents(date.proposedEur))} (bisher ${formatEuro(euroFromCents(date.fixedEur))})`),
    ...refund,
    '',
    `Begründung: Nach meiner Berechnung beträgt die Einkommensteuer ${notice.year} einschließlich Solidaritätszuschlag und Kirchensteuer nach Anrechnung der Steuerabzugsbeträge ${expected(adjustment.expectedTax)}.`,
    ...(input.reasons.length === 0 ? [] : ['Die Berechnung beruht auf folgenden Zahlen:', '', ...input.reasons.map((reason) => `- ${reason.label}: ${formatEuro(euroFromCents(reason.amountEur))}`)]),
    '',
    'Als Nachweis füge ich bei: [Nachweise]',
    '',
    'Mit freundlichen Grüßen',
    '',
    '[Unterschrift]',
    '',
  ].join('\n')
}
