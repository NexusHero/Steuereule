import { CONTRIBUTION_PARAMETERS, TRANSITION_ZONE_UPPER_LIMIT } from '../math/tax-parameters'
import { isWageTaxYear } from '../math/tarif'

const MONTHS_PER_YEAR = 12
/** Euro cents on the certificate make the worked-back wage differ from the gross by a euro at most. */
const ROUNDING_TOLERANCE_EUR = 1

export interface RiesterIncomeSuggestion {
  readonly amountEur: number
  /** The wage reached the year's Beitragsbemessungsgrenze, which took its place. */
  readonly capped: boolean
}

export interface RiesterCertificateFigures {
  /** Zeile 3: Bruttoarbeitslohn, whole euros. */
  readonly grossWageEur: number
  /** Zeile 23: Arbeitnehmeranteil zur Rentenversicherung, euros with cents. */
  readonly pensionEmployeeEur: number
}

/**
 * The beitragspflichtige Einnahmen of the year before for the Riester minimum contribution (§ 86 Abs. 1 Satz 2 Nr. 1 EStG),
 * worked back from that year's wage tax certificate: the employee's pension contribution is half the contribution rate
 * on exactly that income (§ 157, § 158, § 168 Abs. 1 Nr. 1 SGB VI), so it leaves out wage free of contributions (a
 * Direktversicherung by Entgeltumwandlung, for one) and stops at the Beitragsbemessungsgrenze (§ 159 SGB VI).
 *
 * Nothing is suggested where that does not hold:
 * - a wage up to the Übergangsbereich over the year: a Midijob's or Minijob's employee share is reduced (§ 20 Abs. 2
 *   SGB IV, § 168 Abs. 1 Nr. 1d SGB VI), so the share would understate the income;
 * - a contribution that works back to more than the gross wage: the figures do not fit together;
 * - a year without its contribution rate and ceiling in the app.
 */
export function riesterIncomeFromCertificate(wageYear: number, figures: RiesterCertificateFigures): RiesterIncomeSuggestion | null {
  if (!isWageTaxYear(wageYear)) return null
  const { grossWageEur, pensionEmployeeEur } = figures
  if (!Number.isSafeInteger(grossWageEur) || !Number.isFinite(pensionEmployeeEur) || pensionEmployeeEur <= 0) return null
  if (grossWageEur <= TRANSITION_ZONE_UPPER_LIMIT * MONTHS_PER_YEAR) return null
  const { pensionRate, pensionCeiling } = CONTRIBUTION_PARAMETERS[wageYear]
  const workedBack = Math.round(pensionEmployeeEur / (pensionRate / 2))
  if (workedBack > grossWageEur + ROUNDING_TOLERANCE_EUR) return null
  const income = Math.min(workedBack, grossWageEur)
  return income >= pensionCeiling ? { amountEur: pensionCeiling, capped: true } : { amountEur: income, capped: false }
}
