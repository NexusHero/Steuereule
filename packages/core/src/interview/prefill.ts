import type { Cents } from '../common/cents'
import { documentFieldCents } from './field-catalog'
import { LSTB_OPTIONAL_LINES, LSTB_SOCIAL_LINES, LSTB_SOLI_LINE, WAGE_TAX_CERTIFICATE_FIELDS } from '../domains/lstb'
import type { PensionType } from '../domains/pension'
import { ISO_DATE_PATTERN } from '../common/dates'
import { isSupportedIncomeTaxYear } from '../math/tarif'
import { provenanceKey, type Screen } from './marking'

/**
 * The reports third parties send to the tax administration, as the Belegabruf returns them (ADR-0121).
 * The adapter supplies cents. Only the storage codec instantiates this type with legacy euro amounts.
 */
export const TAX_OFFICE_REPORT_KINDS = ['lohnsteuerbescheinigung', 'rentenbezugsmitteilung', 'kranken-pflegeversicherung', 'altersvorsorgevertrag', 'basisrente'] as const
export type TaxOfficeReportKind = (typeof TAX_OFFICE_REPORT_KINDS)[number]

export const LSTB_REPORT_LINES = [...WAGE_TAX_CERTIFICATE_FIELDS.filter((f) => f !== 'sozialversicherung'), LSTB_SOLI_LINE, ...LSTB_OPTIONAL_LINES, ...LSTB_SOCIAL_LINES] as const
export type LstbReportLine = (typeof LSTB_REPORT_LINES)[number]

interface ReportBase {
  readonly id: string
  readonly taxYear: number
  readonly sender: string
  /** ISO date the sender reported. */
  readonly reportedOn: string
  /** Raised by the sender with every correction of the same report. */
  readonly version: number
}

export type TaxOfficeReport<Amount extends number = Cents> =
  | (ReportBase & { readonly kind: 'lohnsteuerbescheinigung'; readonly amounts: Readonly<Partial<Record<LstbReportLine, Amount>>> })
  | (ReportBase & { readonly kind: 'rentenbezugsmitteilung'; readonly pensionKind: PensionType; readonly annualAmount: Amount; readonly startYear: number })
  | (ReportBase & { readonly kind: 'kranken-pflegeversicherung'; readonly basicHealth: Amount; readonly care: Amount })
  | (ReportBase & { readonly kind: 'altersvorsorgevertrag'; readonly contribution: Amount })
  | (ReportBase & { readonly kind: 'basisrente'; readonly contribution: Amount })

export interface PrefillValue {
  readonly key: string
  readonly value: Cents | string
  /** Original when the mask requires a whole-euro suggestion. */
  readonly reportedCent?: Cents
  readonly reportId: string
}

export type NotTakenOverReason = 'mehrere-meldungen' | 'kein-zielfeld'

export interface PrefillPlan {
  readonly values: readonly PrefillValue[]
  /** Reports shown on their own page but written into no field. */
  readonly notTakenOver: readonly { readonly reportId: string; readonly reason: NotTakenOverReason }[]
}


function valuesOf(report: TaxOfficeReport): readonly PrefillValue[] | null {
  const of = (entries: readonly (readonly [Screen, string, Cents | string])[]): PrefillValue[] =>
    entries.flatMap<PrefillValue>(([screen, field, value]) => {
      const key = provenanceKey(screen, field)
      if (typeof value === 'string') return [{ key, value, reportId: report.id }]
      if (!Number.isSafeInteger(value) || value < 0) return []
      const suggestion = documentFieldCents(screen, field, value)
      return [{ key, value: suggestion, reportId: report.id, ...(value === suggestion ? {} : { reportedCent: value }) }]
    })
  switch (report.kind) {
    case 'lohnsteuerbescheinigung':
      return of(LSTB_REPORT_LINES.flatMap((line) => (report.amounts[line] === undefined ? [] : [['lstb', line, report.amounts[line]] as const])))
    case 'rentenbezugsmitteilung':
      return of([
        ['rente', 'rentenart', report.pensionKind],
        ['rente', 'jahresbetrag', report.annualAmount],
        ...(Number.isSafeInteger(report.startYear) && report.startYear >= 0
          ? [['rente', 'rentenbeginnJahr', String(report.startYear)] as const] : []),
      ])
    case 'kranken-pflegeversicherung':
      return of([
        ['interview', 'kv-pv', 'Ja'],
        ['interview', 'kv-pv-betrag', report.basicHealth],
        ['interview', 'pv-betrag', report.care],
      ])
    case 'altersvorsorgevertrag':
      return of([
        ['interview', 'riester', 'Ja'],
        ['interview', 'riester-betrag', report.contribution],
      ])
    case 'basisrente':
      // The interview asks for a Basisrente only of someone paying their own provision (`paysOwnProvision`).
      return null
  }
}

/**
 * The fields the reports of one year fill. Every mask holds one report of a kind, so two reports of the
 * same kind (two employers, two pensions) are shown and not taken over rather than added up or picked.
 */
export function prefillPlan(reports: readonly TaxOfficeReport[], taxYear: number): PrefillPlan {
  const ofYear = reports.filter((r) => r.taxYear === taxYear)
  const perKind = new Map<TaxOfficeReportKind, number>()
  for (const r of ofYear) perKind.set(r.kind, (perKind.get(r.kind) ?? 0) + 1)
  const values: PrefillValue[] = []
  const notTakenOver: { reportId: string; reason: NotTakenOverReason }[] = []
  for (const report of ofYear) {
    if ((perKind.get(report.kind) ?? 0) > 1) {
      notTakenOver.push({ reportId: report.id, reason: 'mehrere-meldungen' })
      continue
    }
    const of = valuesOf(report)
    if (of === null) notTakenOver.push({ reportId: report.id, reason: 'kein-zielfeld' })
    else values.push(...of)
  }
  return { values, notTakenOver }
}

export interface ReportDeviation {
  readonly key: string
  readonly reported: Cents | string
  readonly entered: Cents | string
  readonly reportId: string
}

/** Confirmed values that differ from what was reported: the tax office compares with its reports. */
export function reportDeviations(plan: PrefillPlan, current: ReadonlyMap<string, { readonly value: Cents | string | null; readonly confirmed: boolean }>): ReportDeviation[] {
  return plan.values.flatMap((v) => {
    const field = current.get(v.key)
    if (field === undefined || !field.confirmed || field.value === null || field.value === v.value) return []
    return [{ key: v.key, reported: v.reportedCent ?? v.value, entered: field.value, reportId: v.reportId }]
  })
}

const LETTER_DAYS = 14
const DAY_MS = 86_400_000

/** The day the letter with the retrieval code should have arrived: two weeks after the request (ADR-0121 rule 11). */
export function expectedLetterOn(requestedOn: string): string {
  if (!ISO_DATE_PATTERN.test(requestedOn)) throw new RangeError(`expectedLetterOn: "${requestedOn}" is no ISO date`)
  return new Date(Date.parse(`${requestedOn}T00:00:00Z`) + LETTER_DAYS * DAY_MS).toISOString().slice(0, 10)
}

/** Reports of a year are complete at the end of February of the next (§ 41b Abs. 1 EStG); retrieving starts in February. */
const FIRST_RETRIEVAL_MONTH = 2

/**
 * The tax years a retrieval asks for: every year the app calculates that has ended, the year just ended only from
 * February on, and none the account has filed or closed (`closed`).
 */
export function prefillYears(today: string, closed: readonly number[]): number[] {
  if (!ISO_DATE_PATTERN.test(today)) throw new RangeError(`prefillYears: "${today}" is no ISO date`)
  const year = Number(today.slice(0, 4))
  const month = Number(today.slice(5, 7))
  const latest = month >= FIRST_RETRIEVAL_MONTH ? year - 1 : year - 2
  const years: number[] = []
  for (let y = latest; isSupportedIncomeTaxYear(y); y -= 1) if (!closed.includes(y)) years.push(y)
  return years
}

/** ADR-0121 rule 8: the days between two background retrievals of one account. */
export const BACKGROUND_RETRIEVAL_INTERVAL_DAYS = 7

/**
 * Whether the background retrieval of an account is due on `today` (ISO, Europe/Berlin): weekly, from February,
 * when the reports of the year just ended can exist (§ 41b EStG), on. Whether there is a year left to retrieve,
 * one not yet filed, `prefillYears` says.
 */
export function backgroundRetrievalDue(today: string, now: Date, lastRetrievedAt: Date | null): boolean {
  if (!ISO_DATE_PATTERN.test(today)) throw new RangeError(`backgroundRetrievalDue: "${today}" is no ISO date`)
  if (Number(today.slice(5, 7)) < FIRST_RETRIEVAL_MONTH) return false
  return lastRetrievedAt === null || now.getTime() - lastRetrievedAt.getTime() >= BACKGROUND_RETRIEVAL_INTERVAL_DAYS * DAY_MS
}
