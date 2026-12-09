import { centsFromEuro, euroFromCents, type Cents } from '../common/cents'
import type { Range } from '../common/range'
import { isSupportedIncomeTaxYear } from '../math/tarif'
import { tariffFor } from '../math/tariff-for'
import { getTaxYearParameters, YEAR_END_LEVER_RULES } from '../math/tax-parameters'
import { pensionRoom } from './history-insights/pension-room'
import { calculateHouseholdServicesReduction } from './household-services'

export { YEAR_END_LEVER_RULES }

/** What is left of one cap of § 35a EStG. */
export interface HouseholdRoom {
  /** The reduction of the tax the entered amounts already give. */
  readonly reductionEur: number
  /** The reduction still free under the cap. */
  readonly roomEur: number
  /** What has to be spent on labour to use that room in full (the room divided by the rate), to the euro. */
  readonly spendForRoomEur: number
}

/**
 * Something that still lowers the tax of a running year when it happens before 31 December (ADR-0129).
 * Each lever states room and an example; none says what the user should do.
 */
export type YearEndLever =
  /** § 10 Abs. 3 EStG: room under the cap for retirement provisions, and what paying `extraEur` more saves. */
  | { readonly id: 'altersvorsorge'; readonly capEur: number; readonly enteredEur: number; readonly roomEur: number; readonly extraEur: number; readonly saving: Range }
  /** § 35a Abs. 2 and 3 EStG: what is left of the caps for services and for craftsmen. */
  | { readonly id: 'haushalt'; readonly services: HouseholdRoom; readonly craftsmen: HouseholdRoom }
  /** § 9a Satz 1 Nr. 1 Buchst. a EStG: the work expenses are a little below the lump sum; above it every euro counts. */
  | { readonly id: 'pauschale'; readonly lumpSumEur: number; readonly expensesEur: number; readonly gapEur: number }
  /** § 10b EStG: what a donation of `exampleEur` saves. */
  | { readonly id: 'spende'; readonly exampleEur: number; readonly saving: Range }

export interface YearEndLeverInput {
  readonly year: number
  readonly filingType: 'einzel' | 'zusammen'
  /** The taxable income of the preview. */
  readonly taxableIncome: Range
  /** The income tax of the preview: § 35a cannot lower a tax of 0. */
  readonly incomeTax: Range
  /** The Sonderausgaben the preview deducted (the lump sum when less is entered). */
  readonly specialExpensesEur: number
  /** The basic retirement provisions entered; null when they are not known, then there is no such lever. */
  readonly pensionEnteredEur: number | null
  /** The labour costs entered for § 35a; null when they are not known. */
  readonly household: { readonly servicesEur: number; readonly craftsmenEur: number } | null
  /** The work expenses an employee entered; null for anyone else, or when they are not known. */
  readonly workExpensesEur: number | null
}

const ordered = (a: number, b: number): Range => ({ from: Math.min(a, b), to: Math.max(a, b) })

/** The room in cents, so that a difference of two euro amounts carries no float noise. */
function householdRoom(reductionCents: number,  rate: number, maxEur: number): HouseholdRoom {
  const roomCents = Math.max(0, centsFromEuro(maxEur) - reductionCents) as Cents
  return { reductionEur: euroFromCents(reductionCents as Cents), roomEur: euroFromCents(roomCents), spendForRoomEur: Math.round(euroFromCents(roomCents) / rate) }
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
  const tariff = tariffFor(input.filingType, input.year)
  const savingOf = (taxableIncome: number, deductionEur: number) => Math.round(tariff(taxableIncome) - tariff(Math.max(0, taxableIncome - deductionEur)))
  const levers: YearEndLever[] = []

  if (input.pensionEnteredEur !== null) {
    const room = pensionRoom({ year: input.year, persons: input.filingType === 'zusammen' ? 2 : 1, entered: input.pensionEnteredEur, open: true, taxableIncome: input.taxableIncome, filingType: input.filingType })
    if (room.kind === 'computed' && room.whatIf !== null && room.room > 0 && room.whatIf.saving.to > 0) {
      levers.push({ id: 'altersvorsorge', capEur: room.cap, enteredEur: room.entered, roomEur: room.room, extraEur: room.whatIf.extraEur, saving: room.whatIf.saving })
    }
  }

  if (input.household !== null && input.incomeTax.to > 0) {
    const caps = params.householdServices
    const reduction = calculateHouseholdServicesReduction({ year: input.year, servicesEur: input.household.servicesEur, craftsmenEur: input.household.craftsmenEur })
    const services = householdRoom(reduction.servicesReductionCents, caps.servicesRate, caps.servicesMaxEur)
    const craftsmen = householdRoom(reduction.craftsmenReductionCents, caps.craftsmenRate, caps.craftsmenMaxEur)
    if (services.roomEur > 0 || craftsmen.roomEur > 0) levers.push({ id: 'haushalt', services, craftsmen })
  }

  if (input.workExpensesEur !== null) {
    const lumpSumEur = params.lumpSums.employee
    const gapEur = lumpSumEur - input.workExpensesEur
    if (gapEur > 0 && gapEur <= YEAR_END_LEVER_RULES.lumpSumNearEur) levers.push({ id: 'pauschale', lumpSumEur, expensesEur: input.workExpensesEur, gapEur })
  }

  // A donation counts in full once the Sonderausgaben are above their lump sum (§ 10c EStG). At the lump sum
  // the entered amount is unknown (between 0 and the lump sum), so the low end counts the example less the lump sum.
  const exampleEur = YEAR_END_LEVER_RULES.donationExampleEur
  const lumpSum = input.filingType === 'zusammen' ? params.lumpSums.specialExpensesJoint : params.lumpSums.specialExpensesSingle
  const leastEffectiveEur = input.specialExpensesEur > lumpSum ? exampleEur : Math.max(0, exampleEur - lumpSum)
  const saving = ordered(
    Math.min(savingOf(input.taxableIncome.from, leastEffectiveEur), savingOf(input.taxableIncome.to, leastEffectiveEur)),
    Math.max(savingOf(input.taxableIncome.from, exampleEur), savingOf(input.taxableIncome.to, exampleEur)),
  )
  if (saving.to > 0) levers.push({ id: 'spende', exampleEur, saving })

  return levers
}
