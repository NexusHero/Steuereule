import { asCents, type Cents, centsFromEuro, euroFromCents, scaleCents, WHOLE_EURO } from '../common/cents'
import { ageAtEndOfYear } from '../common/dates'
import { CHILDCARE_DEDUCTION_STEPS, valueForYear } from '../math/tax-parameters'

/**
 * Kinderbetreuungskosten as Sonderausgaben (§ 10 Abs. 1 Nr. 5 EStG), per child (ADR-0076): from 2025
 * 80 % of what the parents paid, at most 4.800 €; before 2025 two thirds, at most 4.000 €. Only for a
 * child under 14 at the time of care. The form asks for eligible costs before the birthday, never
 * a prorated annual expense. The disability exception is outside this calculation.
 */
export function childcareDeductionCents(year: number, paidEur: Cents | null | undefined, birthDate?: string | null): Cents {
  if (!paidEur || paidEur <= 0) return asCents(0)
  if (birthDate && (ageAtEndOfYear(birthDate, year) ?? 0) > 14) return asCents(0)
  const { numerator, denominator, capEur } = valueForYear(CHILDCARE_DEDUCTION_STEPS, year)
  return asCents(Math.min(scaleCents(paidEur, numerator, denominator, WHOLE_EURO), centsFromEuro(capEur)))
}

/** @pure-helper Major-unit entry point for the UI. */
export function childcareDeductionEur(year: number, paidEur: number | null | undefined, birthDate?: string | null): number {
  return euroFromCents(childcareDeductionCents(year, centsFromEuro(paidEur ?? 0), birthDate))
}
