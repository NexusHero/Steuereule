import { asCents, centsFromEuro, getTaxYearParameters, isSupportedIncomeTaxYear, roundHalfUp, scaleCents, sumCents, WHOLE_EURO, type Cents, type EstimateBreakdown, type EstimateCounts } from '@steuereule/core'
import type { TaxEstimateStatus } from './tax-estimate.service.js'
import { personalIncome } from './personal-income.js'

type Estimate = Extract<TaxEstimateStatus, { kind: 'spanne' }>
type Person = NonNullable<EstimateCounts<EstimateBreakdown>['persons']>[number]

/** §§ 26a, 26b EStG. A loss only offsets the other person's income on the joint return.
 * Use that person's own provision and lump sum where available. Other shared deductions
 * are still an approximation. Once the joint base is zero, it no longer gives their size. */
function separateBase(status: Estimate, positive: Person, income: Cents, signedTotal: Cents, year: number) {
  const steps = status.breakdown
  const joint = status.taxableIncome.to
  const deductions = joint > 0
    ? sumCents(signedTotal, -joint)
    : sumCents(status.provision.from, status.specialExpenses, steps?.extraordinaryBurdenEur ?? 0,
        steps?.childAllowance?.used ? steps.childAllowance.allowanceEur : 0)
  let own = deductions
  if (positive.separateProvisionEur !== undefined && isSupportedIncomeTaxYear(year)) {
    const lump = getTaxYearParameters(year).lumpSums
    const saved = status.specialExpenses === centsFromEuro(lump.specialExpensesJoint) ? centsFromEuro(lump.specialExpensesSingle) : 0
    own = sumCents(deductions, -status.provision.from, positive.separateProvisionEur, -saved)
  }
  return roundHalfUp(asCents(Math.max(0, income - Math.max(0, own))), WHOLE_EURO)
}

export function filingBases(status: Estimate, a: Person, b: Person, year: number) {
  const jointZve = roundHalfUp(asCents(Math.max(0, status.taxableIncome.to)), WHOLE_EURO)
  const rentalA = status.rentalShareACents ?? asCents(0)
  const rentalB = sumCents(status.breakdown?.rentalSurplusEur ?? 0, -rentalA)
  const incomeA = sumCents(personalIncome(a), rentalA)
  const incomeB = sumCents(personalIncome(b), rentalB)
  const total = sumCents(incomeA, incomeB)
  const loss = incomeA < 0 || incomeB < 0
  if (loss || (incomeA === 0) !== (incomeB === 0)) {
    const zveA = incomeA > 0 ? separateBase(status, a, incomeA, total, year) : asCents(0)
    const zveB = incomeB > 0 ? separateBase(status, b, incomeB, total, year) : asCents(0)
    return { zveA, zveB, jointZve, loss }
  }
  const zveA = total === 0 ? scaleCents(jointZve, 1, 2, WHOLE_EURO) : scaleCents(jointZve, incomeA, total, WHOLE_EURO)
  return { zveA, zveB: asCents(jointZve - zveA), jointZve, loss: false }
}
