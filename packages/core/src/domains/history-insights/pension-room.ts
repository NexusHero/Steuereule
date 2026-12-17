import type { Range } from '../../common/range'
import { isSupportedIncomeTaxYear } from '../../math/tarif'
import { asCents, centsFromEuro, euroFromCents, shareHalfUp, type Cents } from '../../common/cents'
import { incomeTaxCents } from '../../common/tariff-charge'
import { getTaxYearParameters, HISTORY_INSIGHT_RULES } from '../../math/tax-parameters'

export type PensionRoom<Amount extends number = number> =
  | {
      readonly kind: 'computed'
      readonly year: number
      /** § 10 Abs. 3 Satz 1 EStG of the year, times two for spouses (Satz 2). */
      readonly cap: Amount
      readonly entered: Amount
      /** What is left under the cap, never negative. */
      readonly room: Amount
      /** For an open year: the saving of paying more in, as a range over the taxable income's range; null otherwise. */
      readonly whatIf: { readonly extraEur: Amount; readonly saving: Range<Amount> } | null
    }
  | { readonly kind: 'none'; readonly reason: 'kein-tarif' }

interface PensionRoomInput<Amount extends number> {
  readonly year: number
  readonly persons: 1 | 2
  readonly entered: Amount
  readonly open: boolean
  readonly taxableIncome: Range<Amount> | null
  readonly filingType: 'einzel' | 'zusammen'
}

/**
 * The room left under the cap for retirement provisions (ADR-0120): the Höchstbetrag of § 10 Abs. 3 Satz 1 EStG
 * (doubled for spouses, Satz 2) minus the basic provisions entered. For an open year, what 1.000 € more
 * (at most the room) would save, from the tariff at the ends of the taxable income's range; of it only the
 * deductible share of the year counts (§ 10 Abs. 3 Satz 6 EStG). The what-if leaves Soli and church tax out.
 */
export function pensionRoomInCents(input: PensionRoomInput<Cents>): PensionRoom<Cents> {
  if (!isSupportedIncomeTaxYear(input.year)) return { kind: 'none', reason: 'kein-tarif' }
  const provision = getTaxYearParameters(input.year).provision
  const cap = centsFromEuro(provision.maxPensionProvisionEur * input.persons)
  const room = asCents(Math.max(0, cap - input.entered))
  if (!input.open || input.taxableIncome === null) return { kind: 'computed', year: input.year, cap, entered: input.entered, room, whatIf: null }
  const extraEur = asCents(Math.min(centsFromEuro(HISTORY_INSIGHT_RULES.pensionWhatIfEur), room))
  const deductible = shareHalfUp(extraEur, provision.pensionDeductibleShare)
  const filing = input.filingType === 'zusammen' ? 'joint' : 'single'
  const year = input.year
  const savingAt = (base: Cents) => incomeTaxCents(base, year, filing) - incomeTaxCents(asCents(Math.max(0, base - deductible)), year, filing)
  const ends = [savingAt(input.taxableIncome.from), savingAt(input.taxableIncome.to)]
  const saving = { from: asCents(Math.min(...ends)), to: asCents(Math.max(...ends)) }
  return { kind: 'computed', year: input.year, cap, entered: input.entered, room, whatIf: { extraEur, saving } }
}

/** @pure-helper Compatibility with the history report while its inputs are in euros. */
export function pensionRoom(input: PensionRoomInput<number>): PensionRoom {
  const result = pensionRoomInCents({
    ...input, entered: centsFromEuro(input.entered),
    taxableIncome: input.taxableIncome && { from: centsFromEuro(input.taxableIncome.from), to: centsFromEuro(input.taxableIncome.to) },
  })
  if (result.kind === 'none') return result
  const { whatIf } = result
  return {
    ...result, cap: euroFromCents(result.cap), entered: euroFromCents(result.entered), room: euroFromCents(result.room),
    whatIf: whatIf && { extraEur: euroFromCents(whatIf.extraEur), saving: { from: euroFromCents(whatIf.saving.from), to: euroFromCents(whatIf.saving.to) } },
  }
}
