import { asCents, centsFromEuro, euroFromCents, shareHalfUp, type Cents } from '../common/cents'
import { isWageTaxYear, type CareInsurance, type WageTaxYear } from '../math/tarif'
import { CONTRIBUTION_PARAMETERS, TRANSITION_ZONE_UPPER_LIMIT } from '../math/tax-parameters'

/**
 * The employee's share of the social insurance contributions on a regular monthly wage (Gesamtsozialversicherungs-
 * beitrag, § 28d SGB IV), for the net wage of the tax class calculator (#651). The contributions do not depend on the
 * tax class, so they move every variant's net by the same amount; they are here so the net is the net on the payslip.
 *
 * Scope: a wage above the Übergangsbereich (more than 2.000 € a month, § 20 Abs. 2 SGB IV), statutory pension,
 * unemployment, health and care insurance. In the Übergangsbereich and for a Minijob the employee's share follows the
 * formula of § 20 Abs. 2a SGB IV or is not owed at all; that is not modelled, and `employeeContributions` returns
 * null instead of a figure that would be wrong.
 */
/** A rate given in percent, as a fraction. */
const PERCENT = 0.01

export interface EmployeeContributions<Amount extends number = number> {
  readonly pension: Amount
  readonly unemployment: Amount
  readonly health: Amount
  readonly care: Amount
  readonly total: Amount
}

export interface EmployeeContributionsInput<Amount extends number = number> {
  readonly year: WageTaxYear
  readonly monthlyGross: Amount
  /** Zusatzbeitragssatz in percent, e.g. 2.9; half of it is the employee's (§ 249 Abs. 1 SGB V). */
  readonly healthAdditionalRate: number
  readonly care?: CareInsurance
}

/**
 * The employee's contributions for one month, each branch rounded to the cent. Null at or below the upper limit of
 * the Übergangsbereich, where the formula of § 20 Abs. 2a SGB IV applies and is not modelled.
 *
 * @throws RangeError for a year without parameters or a negative or non-finite wage.
 */
export function employeeContributions(input: EmployeeContributionsInput): EmployeeContributions | null {
  if (input.monthlyGross < 0) throw new RangeError('monthlyGross must be a finite amount ≥ 0')
  const contributions = employeeContributionsInCents({ ...input, monthlyGross: centsFromEuro(input.monthlyGross) })
  return contributions && {
    pension: euroFromCents(contributions.pension),
    unemployment: euroFromCents(contributions.unemployment),
    health: euroFromCents(contributions.health),
    care: euroFromCents(contributions.care),
    total: euroFromCents(contributions.total),
  }
}

/** Monthly payroll contributions in cents, outside the transition zone (§ 20 Abs. 2a SGB IV). */
export function employeeContributionsInCents(input: EmployeeContributionsInput<Cents>): EmployeeContributions<Cents> | null {
  const { year, monthlyGross, healthAdditionalRate, care = {} } = input
  if (!isWageTaxYear(year)) throw new RangeError(`No contribution parameters for ${String(year)}`)
  if (!Number.isSafeInteger(monthlyGross) || monthlyGross < 0) throw new RangeError('monthlyGross must be a finite amount ≥ 0')
  if (!Number.isFinite(healthAdditionalRate) || healthAdditionalRate < 0) throw new RangeError('healthAdditionalRate must be ≥ 0')
  if (monthlyGross <= centsFromEuro(TRANSITION_ZONE_UPPER_LIMIT)) return null
  const p = CONTRIBUTION_PARAMETERS[year]
  const pensionBase = asCents(Math.min(monthlyGross, centsFromEuro(p.pensionCeiling) / 12))
  const healthBase = asCents(Math.min(monthlyGross, centsFromEuro(p.healthCeiling) / 12))
  const careRate =
    (care.saxony ? p.careEmployeeRateSaxony : p.careEmployeeRate) +
    (care.childlessSurcharge ? p.childlessSurcharge : 0) -
    (care.childDiscounts ?? 0) * p.childDiscount
  const pension = shareHalfUp(pensionBase, p.pensionRate / 2)
  const unemployment = shareHalfUp(pensionBase, p.unemploymentRate / 2)
  const health = shareHalfUp(healthBase, (p.healthRate + healthAdditionalRate * PERCENT) / 2)
  const careShare = shareHalfUp(healthBase, careRate)
  return {
    pension, unemployment, health, care: careShare,
    total: asCents(pension + unemployment + health + careShare),
  }
}
