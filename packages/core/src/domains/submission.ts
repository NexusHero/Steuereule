import { asCents, centsFromEuro, floorToUnit, roundCentsRatio, WHOLE_EURO, type Cents } from '../common/cents'
import type { AssessmentPositionValues, FiledReturn } from './assessment'
import type { Range } from '../common/range'
import type { EstimateChurchTax } from './church-tax'
import { isIsoDate } from '../common/dates'
import type { TaxYearStatus } from './tax-year-status'
import type { PersonYearFacts } from './year-history'

/**
 * The Abgabe (ADR-0098 §8): the app prints the forms, the user files them himself on paper or in
 * ELSTER and then tells the app he did. That moment freezes the version the Bescheid-Abgleich later
 * compares against, so answers changed afterwards do not move the diff.
 */

/** Why a submission date is refused; null when it is fine. */
export type SubmissionDateProblem = 'format' | 'vor-jahresende' | 'in-der-zukunft'

/** The day the user says he filed: an existing ISO date after the tax year ended and not after today. */
export function submissionDateProblem(submittedOn: string, taxYear: number, today: string): SubmissionDateProblem | null {
  if (!isIsoDate(submittedOn)) return 'format'
  // A return can be filed only once its year is over; ISO dates compare as strings.
  if (submittedOn <= `${taxYear}-12-31`) return 'vor-jahresende'
  if (submittedOn > today) return 'in-der-zukunft'
  return null
}

/**
 * The submission is a fact the user reports, not a step of the app's own flow, so it is not bound to the
 * `pruefung` step of ADR-0039: any year still in the hands of the user may be marked as filed, and a filed
 * one again (a corrected return). A year with a Bescheid or an Eckjahr has nothing left to file.
 */
const RECORDABLE: ReadonlySet<TaxYearStatus> = new Set(['entwurf', 'pruefung', 'eingereicht', 'rueckfrage'])
const WITHDRAWABLE: ReadonlySet<TaxYearStatus> = new Set(['eingereicht', 'rueckfrage'])

export function canRecordSubmission(status: TaxYearStatus): boolean {
  return RECORDABLE.has(status)
}

export function canWithdrawSubmission(status: TaxYearStatus): boolean {
  return WITHDRAWABLE.has(status)
}

/** The estimate figures the frozen version takes; the Cockpit's `spanne` estimate has this shape. */
export interface SubmissionEstimate<Amount extends number = number> {
  readonly provision: Range<Amount>
  readonly specialExpenses: Amount
  readonly taxableIncome: Range<Amount>
  readonly incomeTax: Range<Amount>
  readonly solidaritaetszuschlag: Range<Amount>
  readonly anrechnung: Amount
  /** Positive = Erstattung, negative = Nachzahlung; prepayments already counted. */
  readonly result: Range<Amount>
  readonly churchTax?: EstimateChurchTax<Amount> | undefined
  /** Income tax prepayments of the year (§ 37 EStG), credited like withheld wage tax. */
  readonly prepayments?: Amount | undefined
  /**
   * How the estimate came about (its own `breakdown`): the declared wage, Werbungskosten and credit are
   * read from here, so they are the estimate's figures and not a second assembly of the same facts.
   */
  readonly breakdown?: DeclaredFromEstimate<Amount> | undefined
}

/**
 * What the declared positions take from the estimate's breakdown. Declared here, structurally, because this
 * folder lies below the engine and must not import it; the engine's `EstimateBreakdown` satisfies it.
 */
export interface DeclaredFromEstimate<Amount extends number = number> {
  readonly persons?: readonly { readonly workExpensesEur: Amount; readonly grossWageEur?: Amount; readonly wageTaxEur?: Amount }[]
  readonly householdReductionEur?: Amount
}

/** @pure-helper The legacy estimate still supplies major units. Normalize its inputs before any sums or midpoint calculations. */
export function submissionEstimateInCents(estimate: SubmissionEstimate): SubmissionEstimate<Cents> {
  const range = ({ from, to }: Range): Range<Cents> => ({ from: centsFromEuro(from), to: centsFromEuro(to) })
  const { churchTax, breakdown } = estimate
  return {
    provision: range(estimate.provision),
    specialExpenses: centsFromEuro(estimate.specialExpenses),
    taxableIncome: range(estimate.taxableIncome),
    incomeTax: range(estimate.incomeTax),
    solidaritaetszuschlag: range(estimate.solidaritaetszuschlag),
    anrechnung: centsFromEuro(estimate.anrechnung),
    result: range(estimate.result),
    churchTax: churchTax?.kind === 'spanne' ? { ...churchTax, due: range(churchTax.due), withheld: centsFromEuro(churchTax.withheld) } : churchTax,
    prepayments: estimate.prepayments === undefined ? undefined : centsFromEuro(estimate.prepayments),
    breakdown: breakdown && {
      ...(breakdown.householdReductionEur === undefined ? {} : { householdReductionEur: centsFromEuro(breakdown.householdReductionEur) }),
      ...(breakdown.persons === undefined ? {} : { persons: breakdown.persons.map((person) => ({
        workExpensesEur: centsFromEuro(person.workExpensesEur),
        ...(person.grossWageEur === undefined ? {} : { grossWageEur: centsFromEuro(person.grossWageEur) }),
        ...(person.wageTaxEur === undefined ? {} : { wageTaxEur: centsFromEuro(person.wageTaxEur) }),
      })) }),
    },
  }
}

export interface FiledPositionsInput<Amount extends number = number> {
  readonly filingType: 'einzel' | 'zusammen'
  readonly people: { readonly A: PersonYearFacts<Amount>; readonly B: PersonYearFacts<Amount> | null }
  /** Null when the core cannot estimate the year: then only the facts are frozen. */
  readonly estimate: SubmissionEstimate<Amount> | null
}

/**
 * The positions of one person as declared: the gross wage and the Werbungskosten parts with their sum.
 * What is not known is left out, never written as 0 — the diff reads a missing position as not declared.
 */
export function declaredPersonPositions(column: 'A' | 'B', facts: PersonYearFacts): AssessmentPositionValues {
  const out: Record<string, number> = {}
  if (facts.wage) out[`bruttoarbeitslohn${column}`] = facts.wage.gross
  const w = facts.declaredWorkExpenses
  if (w) {
    Object.assign(out, {
      [`fahrtweg${column}`]: w.fahrtweg,
      [`homeoffice${column}`]: w.homeoffice,
      [`arbeitsmittel${column}`]: w.arbeitsmittel,
      [`sonstigeWerbungskosten${column}`]: w.sonstiges,
      [`werbungskosten${column}`]: w.fahrtweg + w.homeoffice + w.arbeitsmittel + w.sonstiges,
    })
  }
  return out as AssessmentPositionValues
}

/** @pure-helper Preview cards and MCP compare counts before any rounding for a form. */
export function previewMidpointCents(range: Range<Cents>): Cents {
  return roundCentsRatio(BigInt(range.from) + BigInt(range.to), 2n)
}

/**
 * @pure-helper Select the historic whole-euro midpoint for the frozen filing. The Bescheid-Abgleich compares single amounts, so the frozen version
 * needs one; the middle of the range is the honest one. The range itself is frozen beside it
 * (`estimateAtSubmission`) and is what the Verlauf shows as the estimate.
 */
export function estimateMidpointCents(r: Range<Cents>): Cents {
  // Midpoint rounded to full euros, including the historic tie towards +infinity for a Nachzahlung.
  const twice = asCents(r.from + r.to + WHOLE_EURO)
  return asCents(floorToUnit(twice, 2 * WHOLE_EURO) / 2)
}

/** The return as filed, in the position ids of the Bescheid-Abgleich (ADR-0098 §8). */
export function filedPositions(input: FiledPositionsInput<Cents>): FiledReturn<Cents>['positions'] {
  const out: Record<string, number> = { ...declaredPersonPositions('A', input.people.A) }
  const joint = input.filingType === 'zusammen' && input.people.B !== null
  if (joint && input.people.B) Object.assign(out, declaredPersonPositions('B', input.people.B))
  const e = input.estimate
  if (e) {
    // The estimate counts every wage of the year and every Werbungskosten the way the tariff does (lump sum,
    // half the Swiss accident insurance premium): where it names a person's wage, that is the declared wage.
    const persons = (e.breakdown?.persons ?? []).slice(0, joint ? 2 : 1)
    persons.forEach((p, i) => {
      if (p.grossWageEur === undefined) return
      const column = i === 0 ? 'A' : 'B'
      out[`bruttoarbeitslohn${column}`] = p.grossWageEur
      out[`werbungskosten${column}`] = p.workExpensesEur
    })
    // The Bescheid's „Anrechnung“ is the withheld wage tax; prepayments stand on their own line there.
    const credited = e.breakdown?.persons ? persons.reduce((sum, p) => sum + (p.wageTaxEur ?? 0), 0) : e.anrechnung
    const reduction35a = e.breakdown?.householdReductionEur ?? 0
    Object.assign(out, {
      vorsorgeaufwand: estimateMidpointCents(e.provision),
      sonderausgaben: e.specialExpenses,
      zuVersteuerndesEinkommen: estimateMidpointCents(e.taxableIncome),
      festgesetzteSteuer: estimateMidpointCents(e.incomeTax),
      solidaritaetszuschlag: estimateMidpointCents(e.solidaritaetszuschlag),
      anrechnung: credited,
      erstattung: estimateMidpointCents(e.result),
    })
    if (e.prepayments !== undefined) out.vorauszahlungen = e.prepayments
    if (reduction35a > 0) out.steuerermaessigung35a = reduction35a
    // Church tax is frozen only once the estimate knows it; an open church tax is not declared as 0.
    if (e.churchTax?.kind === 'spanne') out.kirchensteuer = estimateMidpointCents(e.churchTax.due)
    else if (e.churchTax?.kind === 'none') out.kirchensteuer = 0
  }
  return Object.fromEntries(Object.entries(out).map(([field, amount]) => [field, asCents(amount)]))
}

/** @pure-helper Compare the displayed estimates before rounding for a form. */
export function previewDifference(before: Range<Cents>, after: Range<Cents>): Cents {
  return asCents(previewMidpointCents(after) - previewMidpointCents(before))
}
