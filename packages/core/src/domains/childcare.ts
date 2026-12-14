import { ageAtEndOfYear } from '../common/dates'
import { CHILDCARE_DEDUCTION_STEPS, valueForYear } from '../math/tax-parameters'

/**
 * Kinderbetreuungskosten as Sonderausgaben (§ 10 Abs. 1 Nr. 5 EStG), per child (ADR-0076): from 2025
 * 80 % of what the parents paid, at most 4.800 €; before 2025 two thirds, at most 4.000 €. Only for a
 * child under 14 at the time of care. The form asks for eligible costs before the birthday, never
 * a prorated annual expense. The disability exception is outside this calculation.
 */
export function childcareDeductionEur(year: number, paidEur: number | null | undefined, birthDate?: string | null): number {
  if (!paidEur || paidEur <= 0) return 0
  if (birthDate && (ageAtEndOfYear(birthDate, year) ?? 0) > 14) return 0
  const { share, capEur } = valueForYear(CHILDCARE_DEDUCTION_STEPS, year)
  return Math.min(Math.round(paidEur * share), capEur)
}
