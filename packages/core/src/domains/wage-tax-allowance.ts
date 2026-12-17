import { burdenInCents, type BurdenChildrenBracket } from './extraordinary-burdens'
import { asCents, centsFromEuro, scaleCents, type Cents } from '../common/cents'
import type { Range } from '../common/range'
import { tariffChargeCents } from '../common/tariff-charge'
import type { ChurchTaxFactor, FilingStatus, IncomeTaxYear } from '../math/tarif'
import {
  DISABILITY_LUMP_SUM_STEPS,
  getTaxYearParameters,
  valueForYear,
  WAGE_TAX_ALLOWANCE_STEPS,
  type DisabilityLumpSumParameters,
} from '../math/tax-parameters'

/**
 * The Freibetrag of the Lohnsteuer-Ermäßigungsverfahren (§ 39a EStG): what an employee can have entered
 * as a Lohnsteuerabzugsmerkmal, so that the employer withholds less wage tax every month instead of the
 * tax office refunding it with the assessment of the next year. Checked against the current texts of
 * § 39a, § 37 Abs. 3, § 33b and § 46 Abs. 2 Nr. 4 EStG on gesetze-im-internet.de (2026-12-02).
 *
 * Not covered: Nr. 1a (contributions to foreign social insurances), Nr. 4a, 8 and 9 (Entlastungsbetrag
 * für Alleinerziehende), Nr. 7 (Hinzurechnungsbetrag for a second job), §§ 33a and 33b Abs. 6 within Nr. 3,
 * the Pauschbetrag for Versorgungsbezüge within Nr. 1, and beschränkt Steuerpflichtige (Abs. 4).
 */

/** One employee: the person alone, or each spouse (§ 39a Abs. 3 EStG). */
export interface WageTaxAllowancePerson {
  /** Werbungskosten from the job (§ 9 EStG) of the year in full, before the Arbeitnehmer-Pauschbetrag. */
  readonly workExpensesCent: Cents
  /** Grad der Behinderung (§ 33b Abs. 3 EStG); null or absent without one. */
  readonly disabilityDegree?: number | null | undefined
  /** hilflos, blind or taubblind (§ 33b Abs. 3 Satz 3 EStG). */
  readonly helpless?: boolean | undefined
  /** Receives laufende Hinterbliebenenbezüge (§ 33b Abs. 4 EStG). */
  readonly survivorsBenefits?: boolean | undefined
}

/** A rented building (§ 21 Abs. 1 Satz 1 Nr. 1 EStG): its result of the year, a loss negative. */
export interface WageTaxAllowanceRentalObject {
  readonly resultCent: Cents
  /** The year of Anschaffung or Fertigstellung (whichever § 37 Abs. 3 Satz 9 takes); null when unknown. */
  readonly acquiredOrCompletedYear: number | null
  /** Sonderabschreibung under § 7b EStG claimed: the loss counts from the first year (§ 37 Abs. 3 Satz 10). */
  readonly specialDepreciation7b?: boolean | undefined
}

/** Where the figures come from (ADR-0032): the return of the year before, or what the user states for this year. */
export type WageTaxAllowanceBasis = 'vorjahr' | 'angabe'

export interface WageTaxAllowanceInput {
  /** The year the Freibetrag is for. */
  readonly year: IncomeTaxYear
  /** One employee, or two spouses who are both unbeschränkt steuerpflichtig and not permanently separated. */
  readonly persons: readonly [WageTaxAllowancePerson] | readonly [WageTaxAllowancePerson, WageTaxAllowancePerson]
  /** Sonderausgaben of § 10 Abs. 1 Nr. 4, 5, 7, 9, Abs. 1a and § 10b EStG (church tax, childcare, school fees, donations …), together. */
  readonly specialExpensesCent: Cents
  /** Außergewöhnliche Belastungen of § 33 EStG: the costs borne, with what the zumutbare Belastung is computed from. */
  readonly extraordinaryBurdens: {
    readonly expensesCent: Cents
    readonly gdeCent: Cents
    readonly childrenBracket: BurdenChildrenBracket
  } | null
  readonly rentalObjects: readonly WageTaxAllowanceRentalObject[]
  /** The Steuerermäßigung of § 35a EStG (20 % of the household services and craftsmen costs), not the costs. */
  readonly householdServicesReductionCent: Cents
  /** Children of § 32 Abs. 1 to 4 EStG without a Kindergeld entitlement (Nr. 6), e.g. living abroad. */
  readonly childrenWithoutChildBenefit: number
  /** The day the application is filed, `YYYY-MM-DD`. */
  readonly applicationDate: string
  /** The expected Arbeitslohn of the year, both spouses together; null when unknown. */
  readonly wageCent: Cents | null
  readonly basis: WageTaxAllowanceBasis
}

/** The amounts by number of § 39a Abs. 1 Satz 1 EStG, in euros. */
export interface WageTaxAllowanceParts {
  /** Nr. 1: Werbungskosten above the Arbeitnehmer-Pauschbetrag, of each person added up. */
  readonly workExpensesCent: Cents
  /** Nr. 2: Sonderausgaben above the Sonderausgaben-Pauschbetrag (doubled for spouses). */
  readonly specialExpensesCent: Cents
  /** Nr. 3: the außergewöhnliche Belastungen above the zumutbare Belastung. */
  readonly extraordinaryBurdensCent: Cents
  /** Nr. 4: Pauschbeträge for Menschen mit Behinderungen and Hinterbliebene. */
  readonly disabilityCent: Cents
  /** Nr. 5: negative Einkünfte from renting and four times the § 35a reduction. */
  readonly negativeIncomeCent: Cents
  /** Nr. 6: Freibeträge of § 32 Abs. 6 for children without Kindergeld. */
  readonly childrenCent: Cents
}

export type WageTaxAllowanceFilingObligation = 'ja' | 'nein' | 'unklar'

export interface WageTaxAllowance {
  readonly kind: 'allowance'
  readonly annualCent: Cents
  readonly parts: WageTaxAllowanceParts
  /** § 39a Abs. 2 Satz 4: the amount tested against the 600 € and whether it exceeds them; below, Nr. 1 to 3 are 0. */
  readonly applicationLimit: { readonly testedCent: Cents; readonly limitCent: Cents; readonly met: boolean }
  /** Each person's share of the year and per month (Abs. 3 Satz 3: own Werbungskosten, the rest in halves). */
  readonly perPerson: readonly { readonly annualCent: Cents; readonly monthlyCent: Cents }[]
  /** The first month the employer applies it (1–12) and the number of months from there to December. */
  readonly firstMonth: number
  readonly months: number
  /** The last year of the two-year validity (Abs. 1 Satz 3); the Nr. 4 Pauschbetrag is not bound to it. */
  readonly validThroughYear: number
  /** § 46 Abs. 2 Nr. 4 EStG: whether the Freibetrag makes the return for the year mandatory. */
  readonly mandatoryFiling: WageTaxAllowanceFilingObligation
  readonly basis: WageTaxAllowanceBasis
}

export type WageTaxAllowanceResult =
  | WageTaxAllowance
  /** Nothing to enter: below the Antragsgrenze and no amount of Nr. 4 to 6. */
  | { readonly kind: 'not-admissible'; readonly testedCent: Cents; readonly limitCent: Cents; readonly basis: WageTaxAllowanceBasis }
  /** The day lies outside 1 November of the year before to 30 November of the year (Abs. 2 Satz 2, 3). */
  | { readonly kind: 'window-closed'; readonly window: { readonly from: string; readonly to: string }; readonly basis: WageTaxAllowanceBasis }

const MONTHS_PER_YEAR = 12

/**
 * § 46 Abs. 2 Nr. 4 EStG: the Arbeitslohn above which a Freibetrag of Nr. 1 to 3, 5 or 6 makes the return
 * mandatory — Grundfreibetrag + Arbeitnehmer-Pauschbetrag + Sonderausgaben-Pauschbetrag; for spouses
 * assessed jointly the doubled Grundfreibetrag and Sonderausgaben-Pauschbetrag.
 */
export function mandatoryFilingWageThreshold(year: IncomeTaxYear, filing: FilingStatus): Cents {
  const params = getTaxYearParameters(year)
  const joint = filing === 'joint'
  return centsFromEuro(
    (joint ? 2 : 1) * params.basicAllowance +
    params.lumpSums.employee +
    (joint ? params.lumpSums.specialExpensesJoint : params.lumpSums.specialExpensesSingle),
  )
}

/** § 33b Abs. 3 and 4 EStG for one person. */
function disabilityLumpSum(person: WageTaxAllowancePerson, table: DisabilityLumpSumParameters): Cents {
  const byDegree = table.byDegree.filter((step) => (person.disabilityDegree ?? 0) >= step.degree).at(-1)?.amountEur ?? 0
  const disability = person.helpless ? table.helplessEur : byDegree
  return centsFromEuro(disability + (person.survivorsBenefits ? table.survivorsEur : 0))
}

/** § 39a Abs. 1 Satz 1 Nr. 5 Buchst. b with § 37 Abs. 3 Satz 8 to 10: the rental loss that counts, as a positive amount. */
function countedRentalLoss(objects: readonly WageTaxAllowanceRentalObject[], year: number): Cents {
  const counted = objects.filter(
    (object) =>
      object.resultCent >= 0 ||
      object.specialDepreciation7b === true ||
      (object.acquiredOrCompletedYear !== null && object.acquiredOrCompletedYear < year),
  )
  const sum = counted.reduce((total, object) => total + object.resultCent, 0)
  return asCents(Math.max(0, -sum))
}

function isoDate(year: number, month: number, day: number): string {
  return `${String(year)}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/** § 39a Abs. 2 Satz 6 and 7: the first month of the even spread. */
function firstMonthAfter(applicationDate: string, year: number): number {
  const [applicationYear, applicationMonth] = applicationDate.split('-').map(Number) as [number, number]
  if (applicationYear < year || applicationMonth === 1) return 1
  return applicationMonth + 1
}

const zero = asCents(0)

/**
 * The Freibetrag of § 39a EStG for a year: whether the application is admissible, the annual amount by
 * number, each person's monthly amount from the month after the application, the two-year validity and
 * whether it makes the return mandatory (§ 46 Abs. 2 Nr. 4 EStG).
 */
export function wageTaxAllowance(input: WageTaxAllowanceInput): WageTaxAllowanceResult {
  const { year, persons, basis } = input
  const rules = valueForYear(WAGE_TAX_ALLOWANCE_STEPS, year)
  const params = getTaxYearParameters(year)
  const joint = persons.length === 2

  const window = {
    from: isoDate(year - 1, rules.windowStart.month, rules.windowStart.day),
    to: isoDate(year, rules.windowEnd.month, rules.windowEnd.day),
  }
  if (input.applicationDate < window.from || input.applicationDate > window.to) return { kind: 'window-closed', window, basis }

  // Nr. 1 per person (Abs. 3 Satz 2: each spouse's Werbungskosten only above the own Pauschbetrag).
  const employee = centsFromEuro(params.lumpSums.employee)
  const workExcess = persons.map(person => Math.max(0, person.workExpensesCent - employee))
  const work = asCents(workExcess.reduce((sum, excess) => sum + excess, 0))
  const burden = input.extraordinaryBurdens
  const testedCent = asCents(work + input.specialExpensesCent + (burden?.expensesCent ?? 0))
  const limitCent = centsFromEuro(rules.applicationLimitEur)
  const met = testedCent > limitCent
  const specialLumpSum = centsFromEuro(joint ? params.lumpSums.specialExpensesJoint : params.lumpSums.specialExpensesSingle)
  const extraordinaryNet = burden === null ? zero : burdenInCents({
    year, gdeCents: burden.gdeCent, expensesCents: burden.expensesCent,
    filing: joint ? 'zusammen' : 'einzel', childrenBracket: burden.childrenBracket,
  }).deductibleCents
  const disabilityTable = valueForYear(DISABILITY_LUMP_SUM_STEPS, year)
  const childAllowance = centsFromEuro(params.children.childAllowanceTotalEur)
  const parts: WageTaxAllowanceParts = {
    workExpensesCent: met ? work : zero,
    specialExpensesCent: met ? asCents(Math.max(0, input.specialExpensesCent - specialLumpSum)) : zero,
    extraordinaryBurdensCent: met ? extraordinaryNet : zero,
    disabilityCent: asCents(persons.reduce((sum, person) => sum + disabilityLumpSum(person, disabilityTable), 0)),
    negativeIncomeCent: asCents(countedRentalLoss(input.rentalObjects, year) + rules.taxReductionFactor * input.householdServicesReductionCent),
    childrenCent: scaleCents(childAllowance, input.childrenWithoutChildBenefit, joint ? 1 : 2),
  }
  const annualCent = asCents(Object.values(parts).reduce((sum, part) => sum + part, 0))
  if (annualCent <= 0) return { kind: 'not-admissible', testedCent, limitCent, basis }

  const firstMonth = firstMonthAfter(input.applicationDate, year)
  const months = MONTHS_PER_YEAR - firstMonth + 1
  const sharedCent = asCents(annualCent - parts.workExpensesCent)
  // Allocate the odd cent to A once. Rounding both halves independently would create money.
  const shareA = scaleCents(sharedCent, 1, persons.length)
  const perPerson = persons.map((_, index) => {
    const own = met ? (workExcess[index] ?? 0) : 0
    const personAnnual = asCents(own + (index === 0 ? shareA : sharedCent - shareA))
    return { annualCent: personAnnual, monthlyCent: scaleCents(personAnnual, 1, months) }
  })

  const triggering = parts.workExpensesCent + parts.specialExpensesCent + parts.extraordinaryBurdensCent + parts.negativeIncomeCent + parts.childrenCent > 0
  const threshold = mandatoryFilingWageThreshold(year, joint ? 'joint' : 'single')
  const mandatoryFiling: WageTaxAllowanceFilingObligation = !triggering
    ? 'nein'
    : input.wageCent === null
      ? 'unklar'
      : input.wageCent > threshold
        ? 'ja'
        : 'nein'

  return {
    kind: 'allowance',
    annualCent,
    parts,
    applicationLimit: { testedCent, limitCent, met },
    perPerson,
    firstMonth,
    months,
    validThroughYear: year + rules.validityYears - 1,
    mandatoryFiling,
    basis,
  }
}

export interface WageTaxAllowanceEffectInput {
  readonly year: IncomeTaxYear
  /** The annual Freibetrag (all persons together). */
  readonly allowanceCent: Cents
  /** The months it is spread over. */
  readonly months: number
  /** The zu versteuerndes Einkommen of the basis as a range; for spouses the joint one. */
  readonly taxableIncome: Range<Cents>
  readonly filing: FilingStatus
  /** The church tax rates that may apply: [0] without church tax, [0.08, 0.09] while the state is not known. */
  readonly churchTaxRates: readonly [ChurchTaxFactor, ...ChurchTaxFactor[]]
}

/**
 * The effect of the Freibetrag as a range: the annual tariff (§ 32a EStG with Soli and church tax) on the
 * taxable income with and without the Freibetrag, at both ends of the income range, and that difference
 * divided by the months it is spread over; every church tax rate given is one more end. It stands in for the monthly wage tax (PAP), which the core
 * does not compute yet; the same amount otherwise comes back with the refund of the next year.
 */
export function wageTaxAllowanceEffect(input: WageTaxAllowanceEffectInput): { readonly annual: Range<Cents>; readonly monthly: Range<Cents> } {
  const saving = (taxableIncome: Cents, rate: ChurchTaxFactor): Cents => {
    const total = (base: number) => tariffChargeCents(asCents(Math.max(0, base)), input.year, input.filing, rate)
    return asCents(total(taxableIncome) - total(taxableIncome - input.allowanceCent))
  }
  const ends = input.churchTaxRates.flatMap(rate => [saving(input.taxableIncome.from, rate), saving(input.taxableIncome.to, rate)])
  const annual = { from: asCents(Math.min(...ends)), to: asCents(Math.max(...ends)) }
  const months = Math.max(1, input.months)
  return { annual, monthly: { from: scaleCents(annual.from, 1, months), to: scaleCents(annual.to, 1, months) } }
}
