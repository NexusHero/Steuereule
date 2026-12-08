import type { AssessmentPositionValues, ChurchTaxFactor } from '@steuereule/core'

/** The church tax rate the Bescheid implies, as the refund model reads it (8 % or 9 %); 0 without church tax. */
export function churchTaxFactorOf(values: AssessmentPositionValues): ChurchTaxFactor {
  const tax = values.festgesetzteSteuer ?? 0
  const church = values.kirchensteuer ?? 0
  if (tax <= 0 || church <= 0) return 0
  return church / tax >= 0.085 ? 0.09 : 0.08
}
