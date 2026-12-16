import { asCents, centsFromEuro, type Cents } from '../common/cents'
import { calculate, type CalculationInput, type CalculationStatus } from '../domains/calculation'
import type { IncomeType } from '../domains/income-types'
import { UNCERTAINTY_PER_CONFLICT, UNCERTAINTY_PER_ITEM } from './cockpit'

export type CockpitRange<Amount extends number = number> =
  | { readonly kind: 'bestimmt'; readonly value: Amount }
  | {
      readonly kind: 'spanne'
      readonly from: Amount
      readonly to: Amount
      readonly openItems: number
      readonly conflicts: number
      readonly unconfirmedItems: number
      readonly unconfirmedSum: Amount
    }
  | { readonly kind: 'gated'; readonly sum: Amount; readonly gated: readonly IncomeType[] }

/** The count-based inputs a caller holds before any Posten objects exist. */
export interface CockpitRangeInputs<Amount extends number = number> {
  readonly sum: Amount
  readonly openItems: number
  readonly conflicts: number
  readonly gated: readonly IncomeType[]
  readonly unconfirmedItems?: number
  readonly unconfirmedSum?: Amount
}

function rangeFromNumbers<Amount extends number>(
  inputs: CockpitRangeInputs<Amount>,
  euros: (value: number) => Amount,
  amount: (value: number) => Amount,
): CockpitRange<Amount> {
  const { sum, openItems, conflicts, gated, unconfirmedItems = 0, unconfirmedSum = amount(0) } = inputs
  if (gated.length > 0) return { kind: 'gated', sum, gated }
  if (openItems === 0 && conflicts === 0 && unconfirmedItems === 0) return { kind: 'bestimmt', value: sum }

  const uncertainty = euros(openItems * UNCERTAINTY_PER_ITEM + conflicts * UNCERTAINTY_PER_CONFLICT) + unconfirmedSum
  return {
    kind: 'spanne',
    from: amount(Math.max(0, sum - uncertainty)),
    to: amount(sum + uncertainty),
    openItems,
    conflicts,
    unconfirmedItems,
    unconfirmedSum,
  }
}

export function calculateCockpitRange(status: CalculationStatus): CockpitRange {
  if (status.kind === 'bestimmt') return { kind: 'bestimmt', value: status.einnahmen }
  return cockpitRangeFromInputs({ ...status, sum: status.einnahmen })
}

export function cockpitRangeFromInputs(inputs: CockpitRangeInputs): CockpitRange {
  return rangeFromNumbers(inputs, value => value, value => value)
}

export function cockpitRangeInCents(inputs: CockpitRangeInputs<Cents>): CockpitRange<Cents> {
  return rangeFromNumbers(inputs, centsFromEuro, asCents)
}

export function rangeFromCalculation(input: CalculationInput): CockpitRange {
  return calculateCockpitRange(calculate(input))
}
