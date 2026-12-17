import { asCents, centsFromEuro, euroFromCents, shareHalfUp, type Cents } from '../common/cents'
import { amountFromAnswer, type Answers } from './answers'
import { getTaxYearParameters, type UnsupportedTaxYear } from '../math/tax-parameters'
import { isSupportedIncomeTaxYear, type IncomeTaxYear } from '../math/tarif'

/**
 * § 35a EStG — Steuerermäßigung für haushaltsnahe Beschäftigungsverhältnisse,
 * haushaltsnahe Dienstleistungen / Pflege und Handwerkerleistungen.
 */
export interface HouseholdServicesInput {
  readonly year: number
  /** § 35a Abs. 1 EStG: Aufwendungen für geringfügig Beschäftigte im Haushalt (in Euro). */
  readonly minijobEur?: number
  /** § 35a Abs. 2 EStG: Arbeitskosten für haushaltsnahe Dienstleistungen & Pflege (in Euro). */
  readonly servicesEur?: number
  /** § 35a Abs. 3 EStG: Arbeitskosten für Handwerkerleistungen (in Euro). */
  readonly craftsmenEur?: number
}

export interface HouseholdServicesReduction {
  readonly kind: 'known'
  readonly minijobReductionCents: number
  readonly servicesReductionCents: number
  readonly craftsmenReductionCents: number
  readonly totalReductionCents: number
  readonly minijobReductionEur: number
  readonly servicesReductionEur: number
  readonly craftsmenReductionEur: number
  readonly totalReductionEur: number
}

function validateNonNegative(name: string, value: number): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`householdServices: "${name}" must be a non-negative finite number`)
  }
}

/** § 35a EStG: apply the rate to the expense, then limit the reduction to the year's cap. */
export function householdReductionCents(amount: Cents, rate: number, maxEur: number): Cents {
  return asCents(Math.min(centsFromEuro(maxEur), shareHalfUp(amount, rate)))
}

/**
 * § 35a EStG: 20 % je Absatz bis zum gesetzlichen Höchstbetrag (in Cent gerechnet), with the caps of the
 * year from the tax parameters. A year outside them has no figure (`unsupported-year`), not the caps of
 * another year.
 */
export function calculateHouseholdServicesReduction(input: HouseholdServicesInput & { readonly year: IncomeTaxYear }): HouseholdServicesReduction
export function calculateHouseholdServicesReduction(input: HouseholdServicesInput): HouseholdServicesReduction | UnsupportedTaxYear
export function calculateHouseholdServicesReduction(input: HouseholdServicesInput): HouseholdServicesReduction | UnsupportedTaxYear {
  const minijobEur = input.minijobEur ?? 0
  const servicesEur = input.servicesEur ?? 0
  const craftsmenEur = input.craftsmenEur ?? 0
  validateNonNegative('minijobEur', minijobEur)
  validateNonNegative('servicesEur', servicesEur)
  validateNonNegative('craftsmenEur', craftsmenEur)

  if (!isSupportedIncomeTaxYear(input.year)) return { kind: 'unsupported-year', year: input.year }
  const params = getTaxYearParameters(input.year).householdServices

  const minijobReductionCents = householdReductionCents(centsFromEuro(minijobEur), params.minijobRate, params.minijobMaxEur)
  const servicesReductionCents = householdReductionCents(centsFromEuro(servicesEur), params.servicesRate, params.servicesMaxEur)
  const craftsmenReductionCents = householdReductionCents(centsFromEuro(craftsmenEur), params.craftsmenRate, params.craftsmenMaxEur)
  const totalReductionCents = asCents(minijobReductionCents + servicesReductionCents + craftsmenReductionCents)

  return {
    kind: 'known',
    minijobReductionCents,
    servicesReductionCents,
    craftsmenReductionCents,
    totalReductionCents,
    minijobReductionEur: euroFromCents(minijobReductionCents),
    servicesReductionEur: euroFromCents(servicesReductionCents),
    craftsmenReductionEur: euroFromCents(craftsmenReductionCents),
    totalReductionEur: euroFromCents(totalReductionCents),
  }
}

/** § 35a EStG: Mindert die tarifliche Einkommensteuer, jedoch nie unter 0 €. */
export function applyHouseholdTaxReduction(incomeTaxEur: number, reductionEur: number): number {
  if (!Number.isFinite(incomeTaxEur) || incomeTaxEur < 0) {
    throw new RangeError('incomeTaxEur must be a non-negative finite number')
  }
  if (!Number.isFinite(reductionEur) || reductionEur < 0) {
    throw new RangeError('reductionEur must be a non-negative finite number')
  }
  const effectiveEur = Math.round(reductionEur)
  return Math.max(0, incomeTaxEur - effectiveEur)
}

export function householdServicesFromAnswers(answers: Answers, year: IncomeTaxYear): HouseholdServicesReduction
export function householdServicesFromAnswers(answers: Answers, year: number): HouseholdServicesReduction | UnsupportedTaxYear
export function householdServicesFromAnswers(answers: Answers, year: number): HouseholdServicesReduction | UnsupportedTaxYear {
  return calculateHouseholdServicesReduction({ year, ...householdAmountsFromAnswers(answers) })
}

/** The § 35a amounts behind the „Ja“ of the gate; „später“, „Nein“ or nothing count as 0. */
export function householdAmountsFromAnswers(answers: Answers): { servicesEur: number; craftsmenEur: number; minijobEur: number } {
  if (answers['haushalt-gate'] !== 'Ja') return { servicesEur: 0, craftsmenEur: 0, minijobEur: 0 }
  return {
    servicesEur: amountFromAnswer(answers['haushalt-dienstleistung-betrag']) ?? 0,
    craftsmenEur: amountFromAnswer(answers['haushalt-handwerker-betrag']) ?? 0,
    minijobEur: amountFromAnswer(answers['haushalt-minijob-betrag']) ?? 0,
  }
}

/**
 * § 35a EStG for spouses filing jointly: they are assessed as one taxpayer (§ 26b EStG), so the caps of
 * § 35a Abs. 1 to 3 apply once and both spouses' amounts are added before the 20 % and the caps.
 */
export function jointHouseholdServicesFromAnswers(a: Answers, b: Answers, year: IncomeTaxYear): HouseholdServicesReduction
export function jointHouseholdServicesFromAnswers(a: Answers, b: Answers, year: number): HouseholdServicesReduction | UnsupportedTaxYear
export function jointHouseholdServicesFromAnswers(a: Answers, b: Answers, year: number): HouseholdServicesReduction | UnsupportedTaxYear {
  const ofA = householdAmountsFromAnswers(a)
  const ofB = householdAmountsFromAnswers(b)
  return calculateHouseholdServicesReduction({
    year,
    servicesEur: ofA.servicesEur + ofB.servicesEur,
    craftsmenEur: ofA.craftsmenEur + ofB.craftsmenEur,
    minijobEur: ofA.minijobEur + ofB.minijobEur,
  })
}
