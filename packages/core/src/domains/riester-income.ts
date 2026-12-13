import { CONTRIBUTION_PARAMETERS } from '../math/tax-parameters'
import { isWageTaxYear } from '../math/tarif'

export interface RiesterIncomeSuggestion {
  readonly amountEur: number
  /** The wage was above the year's Beitragsbemessungsgrenze, which took its place. */
  readonly capped: boolean
}

/**
 * The beitragspflichtige Einnahmen of the year before for the Riester minimum contribution (§ 86 Abs. 1 Satz 2 Nr. 1 EStG),
 * taken from that year's gross wage: an employee's wage is contribution-bearing up to the Beitragsbemessungsgrenze of the
 * pension insurance (§ 157, § 159 SGB VI). Where the app does not hold that year's limit the wage stands as it is. A
 * suggestion the user confirms: wage that is free of contributions (a Direktversicherung, for one) can make it differ.
 */
export function riesterIncomeFromWage(wageYear: number, grossWageEur: number): RiesterIncomeSuggestion | null {
  if (!Number.isSafeInteger(grossWageEur) || grossWageEur <= 0) return null
  const ceiling = isWageTaxYear(wageYear) ? CONTRIBUTION_PARAMETERS[wageYear].pensionCeiling : null
  if (ceiling !== null && grossWageEur > ceiling) return { amountEur: ceiling, capped: true }
  return { amountEur: grossWageEur, capped: false }
}
