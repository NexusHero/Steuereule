import { wholeShare, sumCents } from './estimate-money'
import { asCents, centsFromEuro, roundHalfUp, WHOLE_EURO, type Cents } from '../common/cents'
// The steps a single person's estimate (tax-estimate.ts) and a couple's (married-estimate.ts) take the same
// way. Each stood in both files, some of them in every profile; a rule changed in one place and not in the
// other is how the two estimates drift apart. They differ only where the statute does: the tariff, the
// exemption limits and the lump sums are passed in or chosen by the caller.
import type { Range } from '../common/range'
import type { EstimateChurchTax } from '../domains/church-tax'
import { burdenInCents, type BurdenChildrenBracket } from '../domains/extraordinary-burdens'
import type { IncomeTaxYear } from '../math/tarif'
import { getTaxYearParameters } from '../math/tax-parameters'

/**
 * § 10 Abs. 1 Nr. 2, 3 and 3a EStG: the deductible part of the social security contributions of a wage, as a range:
 * the certificate's total does not say how much of it is pension, health and care insurance, so the share is estimated (ADR-0094).
 */
export function socialSecurityProvision(socialSecurityEur: number, year: IncomeTaxYear): Range<Cents> {
  const share = getTaxYearParameters(year).provision.socialSecurityDeductibleShare
  return { from: wholeShare(socialSecurityEur, share.from), to: wholeShare(socialSecurityEur, share.to) }
}

/**
 * Health insurance and the other provision of a Grenzgänger (Anlage N-Gre Z. 82) at the upper end of the range:
 * the basic health insurance always counts, the rest only up to the cap of § 10 Abs. 4 EStG.
 */
export function crossBorderOtherProvision(healthInsuranceEur: number, otherProvisionEur: number, year: IncomeTaxYear): Cents {
  return asCents(Math.max(healthInsuranceEur, Math.min(centsFromEuro(getTaxYearParameters(year).maxOtherProvisionEur), healthInsuranceEur + otherProvisionEur)))
}

/** § 33 EStG: what of the medical expenses is deducted after the zumutbare Belastung, in whole euros; 0 without expenses. */
export function extraordinaryBurdenDeduction(burden: {
  readonly year: IncomeTaxYear
  readonly gdeCents: Cents
  readonly expensesCents: Cents | undefined
  readonly filing: 'einzel' | 'zusammen'
  readonly childrenBracket: BurdenChildrenBracket
}): Cents {
  const expensesCents = burden.expensesCents
  if (expensesCents === undefined || expensesCents <= 0) return asCents(0)
  return roundHalfUp(burdenInCents({ ...burden, expensesCents }).deductibleCents, WHOLE_EURO)
}

/**
 * § 51a Abs. 2d EStG: the church tax on the flat-taxed capital income is assessed on that tax and comes on top of the church tax on the income, outside Kappung
 * and Kirchgeld; what a bank withheld of it is credited. An open or absent church tax stays as it is.
 */
export function withCapitalChurchTax<T extends EstimateChurchTax<Cents> | undefined>(onIncome: T, onCapital: Range, withheldByBanksEur: number | undefined): T {
  if (onIncome?.kind !== 'spanne') return onIncome
  return { ...onIncome, due: { from: sumCents(onIncome.due.from, onCapital.from), to: sumCents(onIncome.due.to, onCapital.to) }, withheld: sumCents(onIncome.withheld, withheldByBanksEur ?? 0) }
}

/**
 * What the church tax adds to the result: withheld less due, the range turned round; nothing while it is open.
 * @pure-helper subtracts two amounts the church tax rules already produced; no rule of its own.
 */
export function churchTaxBalance(churchTax: EstimateChurchTax<Cents> | undefined): Range {
  if (churchTax?.kind !== 'spanne') return { from: 0, to: 0 }
  return { from: churchTax.withheld - churchTax.due.to, to: churchTax.withheld - churchTax.due.from }
}
