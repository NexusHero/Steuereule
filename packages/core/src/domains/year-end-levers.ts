import { asCents, centsFromEuro, scaleCents, FULL_PERCENT, type Cents } from '../common/cents'
import type { Range } from '../common/range'
import { isSupportedIncomeTaxYear } from '../math/tarif'
import { incomeTaxCents } from '../common/tariff-charge'
import { getTaxYearParameters, YEAR_END_LEVER_RULES } from '../math/tax-parameters'
import { pensionRoomInCents } from './history-insights/pension-room'
import { householdReductionCents } from './household-services'

export { YEAR_END_LEVER_RULES }

/** What is left of one cap of § 35a EStG. */
// The ...Eur keys are part of the installed API. All monetary values in the domain are cent counts.
export interface HouseholdRoom {
  /** The reduction of the tax the entered amounts already give. */
  readonly reductionEur: Cents
  /** The reduction still free under the cap. */
  readonly roomEur: Cents
  /** What has to be spent on labour to use that room in full (the room divided by the rate), to the euro. */
  readonly spendForRoomEur: Cents
}

/**
 * Something that still lowers the tax of a running year when it happens before 31 December (ADR-0129).
 * Each lever states room and an example; none says what the user should do.
 */
export type YearEndLever =
  /** § 10 Abs. 3 EStG: room under the cap for retirement provisions, and what paying `extraEur` more saves. */
  | { readonly id: 'altersvorsorge'; readonly capEur: Cents; readonly enteredEur: Cents; readonly roomEur: Cents; readonly extraEur: Cents; readonly saving: Range<Cents> }
  /** § 35a Abs. 2 and 3 EStG: what is left of the caps for services and for craftsmen. */
  | { readonly id: 'haushalt'; readonly services: HouseholdRoom; readonly craftsmen: HouseholdRoom }
  /** § 9a Satz 1 Nr. 1 Buchst. a EStG: the work expenses are a little below the lump sum; above it every euro counts. */
  | { readonly id: 'pauschale'; readonly lumpSumEur: Cents; readonly expensesEur: Cents; readonly gapEur: Cents }
  /** § 10b EStG: what a donation of `exampleEur` saves. */
  | { readonly id: 'spende'; readonly exampleEur: Cents; readonly saving: Range<Cents> }

export interface YearEndLeverInput {
  readonly year: number
  readonly filingType: 'einzel' | 'zusammen'
  /** The taxable income of the preview. */
  readonly taxableIncome: Range<Cents>
  /** The income tax of the preview: § 35a cannot lower a tax of 0. */
  readonly incomeTax: Range<Cents>
  /** The Sonderausgaben the preview deducted (the lump sum when less is entered). */
  readonly specialExpensesEur: Cents
  /** The basic retirement provisions entered; null when they are not known, then there is no such lever. */
  readonly pensionEnteredEur: Cents | null
  /** The labour costs entered for § 35a; null when they are not known. */
  readonly household: { readonly servicesEur: Cents; readonly craftsmenEur: Cents } | null
  /** The work expenses an employee entered; null for anyone else, or when they are not known. */
  readonly workExpensesEur: Cents | null
}

const ordered = (a: number, b: number): Range<Cents> => ({ from: asCents(Math.min(a, b)), to: asCents(Math.max(a, b)) })

function householdRoom(amount: Cents, rate: number, maxEur: number): HouseholdRoom {
  const reductionEur = householdReductionCents(amount, rate, maxEur)
  const roomEur = asCents(centsFromEuro(maxEur) - reductionEur)
  return { reductionEur, roomEur, spendForRoomEur: scaleCents(roomEur, FULL_PERCENT, rate * FULL_PERCENT) }
}

/**
 * The levers of a running year: room under the cap for retirement provisions (§ 10 Abs. 3 EStG), what is
 * left of the reduction for household services and craftsmen (§ 35a Abs. 2 and 3 EStG), work expenses a
 * little below the Arbeitnehmer-Pauschbetrag (§ 9a Satz 1 Nr. 1 Buchst. a EStG) and what a donation saves
 * (§ 10b EStG). In a fixed order, each only when it has something to say: room that is left, or an example
 * that saves tax. A year without tariff has none. Soli and church tax are left out of
 * every saving, as in the room of the Verlauf (ADR-0120).
 */
export function yearEndLevers(input: YearEndLeverInput): YearEndLever[] {
  if (!isSupportedIncomeTaxYear(input.year)) return []
  const params = getTaxYearParameters(input.year)
  const year = input.year
  const filing = input.filingType === 'zusammen' ? 'joint' : 'single'
  const savingOf = (base: Cents, deduction: Cents) =>
    incomeTaxCents(base, year, filing) - incomeTaxCents(asCents(Math.max(0, base - deduction)), year, filing)
  const levers: YearEndLever[] = []

  if (input.pensionEnteredEur !== null) {
    const room = pensionRoomInCents({ year: input.year, persons: input.filingType === 'zusammen' ? 2 : 1, entered: input.pensionEnteredEur, open: true, taxableIncome: input.taxableIncome, filingType: input.filingType })
    if (room.kind === 'computed' && room.whatIf !== null && room.room > 0 && room.whatIf.saving.to > 0) {
      levers.push({ id: 'altersvorsorge', capEur: room.cap, enteredEur: room.entered, roomEur: room.room, extraEur: room.whatIf.extraEur, saving: room.whatIf.saving })
    }
  }

  if (input.household !== null && input.incomeTax.to > 0) {
    const caps = params.householdServices
    const services = householdRoom(input.household.servicesEur, caps.servicesRate, caps.servicesMaxEur)
    const craftsmen = householdRoom(input.household.craftsmenEur, caps.craftsmenRate, caps.craftsmenMaxEur)
    if (services.roomEur > 0 || craftsmen.roomEur > 0) levers.push({ id: 'haushalt', services, craftsmen })
  }

  if (input.workExpensesEur !== null) {
    const lumpSumEur = centsFromEuro(params.lumpSums.employee)
    const gapEur = asCents(lumpSumEur - input.workExpensesEur)
    if (gapEur > 0 && gapEur <= centsFromEuro(YEAR_END_LEVER_RULES.lumpSumNearEur)) levers.push({ id: 'pauschale', lumpSumEur, expensesEur: input.workExpensesEur, gapEur })
  }

  // A donation counts in full once the Sonderausgaben are above their lump sum (§ 10c EStG). At the lump sum
  // the entered amount is unknown (between 0 and the lump sum), so the low end counts the example less the lump sum.
  const exampleEur = centsFromEuro(YEAR_END_LEVER_RULES.donationExampleEur)
  const lumpSum = centsFromEuro(input.filingType === 'zusammen' ? params.lumpSums.specialExpensesJoint : params.lumpSums.specialExpensesSingle)
  const leastEffectiveEur = input.specialExpensesEur > lumpSum ? exampleEur : asCents(Math.max(0, exampleEur - lumpSum))
  const saving = ordered(
    Math.min(savingOf(input.taxableIncome.from, leastEffectiveEur), savingOf(input.taxableIncome.to, leastEffectiveEur)),
    Math.max(savingOf(input.taxableIncome.from, exampleEur), savingOf(input.taxableIncome.to, exampleEur)),
  )
  if (saving.to > 0) levers.push({ id: 'spende', exampleEur, saving })

  return levers
}
