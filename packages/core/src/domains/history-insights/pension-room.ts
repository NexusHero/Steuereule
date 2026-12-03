import type { Range } from '../../common/range'
import { incomeTax, isSupportedIncomeTaxYear, splittingTariff } from '../../math/tarif'
import { getTaxYearParameters, HISTORY_INSIGHT_RULES } from '../../math/tax-parameters'

export type PensionRoom =
  | {
      readonly kind: 'computed'
      readonly year: number
      /** § 10 Abs. 3 Satz 1 EStG of the year, times two for spouses (Satz 2). */
      readonly cap: number
      readonly entered: number
      /** What is left under the cap, never negative. */
      readonly room: number
      /** For an open year: the saving of paying more in, as a range over the taxable income's range; null otherwise. */
      readonly whatIf: { readonly extraEur: number; readonly saving: Range } | null
    }
  | { readonly kind: 'none'; readonly reason: 'kein-tarif' }

/**
 * The room left under the cap for retirement provisions (ADR-0120): the Höchstbetrag of § 10 Abs. 3 Satz 1 EStG
 * (doubled for spouses, Satz 2) minus the basic provisions entered. For an open year, what 1.000 € more
 * (at most the room) would save, from the tariff at the ends of the taxable income's range; of it only the
 * deductible share of the year counts (§ 10 Abs. 3 Satz 6 EStG). The what-if leaves Soli and church tax out.
 */
export function pensionRoom(input: {
  readonly year: number
  readonly persons: 1 | 2
  readonly entered: number
  readonly open: boolean
  readonly taxableIncome: Range | null
  readonly filingType: 'einzel' | 'zusammen'
}): PensionRoom {
  if (!isSupportedIncomeTaxYear(input.year)) return { kind: 'none', reason: 'kein-tarif' }
  const provision = getTaxYearParameters(input.year).provision
  const cap = provision.maxPensionProvisionEur * input.persons
  const room = Math.max(0, cap - input.entered)
  if (!input.open || input.taxableIncome === null) return { kind: 'computed', year: input.year, cap, entered: input.entered, room, whatIf: null }
  const extraEur = Math.min(HISTORY_INSIGHT_RULES.pensionWhatIfEur, room)
  const deductible = extraEur * provision.pensionDeductibleShare
  const tariff = (taxableIncome: number) => (input.filingType === 'zusammen' ? splittingTariff(taxableIncome, 0, input.year) : incomeTax(taxableIncome, input.year))
  const savingAt = (taxableIncome: number) => Math.round(tariff(taxableIncome) - tariff(Math.max(0, taxableIncome - deductible)))
  const ends = [savingAt(input.taxableIncome.from), savingAt(input.taxableIncome.to)]
  return { kind: 'computed', year: input.year, cap, entered: input.entered, room, whatIf: { extraEur, saving: { from: Math.min(...ends), to: Math.max(...ends) } } }
}
