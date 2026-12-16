import { sumCents, type Cents } from '@steuereule/core'

/** Income of one spouse before the separate rental line. Include losses with their sign. */
export function personalIncome(person: { readonly incomeEur: Cents; readonly businessIncomeEur?: Cents }): Cents {
  return sumCents(person.incomeEur, person.businessIncomeEur ?? 0)
}
