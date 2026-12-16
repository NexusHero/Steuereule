import { asCents, centsFromEuro, euroFromCents, floorShare, floorToUnit, BASIS_POINTS_PER_UNIT, WHOLE_EURO, type Cents } from '../../common/cents'
import { LOSS_CARRY_BACK_CAP_STEPS, LOSS_CARRY_FORWARD_RATE_STEPS, valueForYear } from '../../math/tax-parameters'
/**
 * Verlustabzug (§ 10d EStG): a negative Gesamtbetrag der Einkünfte goes back into the two years
 * before (Rücktrag), the rest forward (Vortrag) under the Mindestbesteuerung, and what is left at
 * year end is declared in a Feststellungsbescheid (§ 10d Abs. 4).
 */

export interface LossRules<M extends number = number> {
  /** § 10d Abs. 1 Satz 1: the most a loss may go back, single assessment; doubled for spouses. */
  readonly carryBackCapEur: M
  /** § 10d Abs. 1 Satz 1–2: into the year before, then the second year before (since VZ 2022). */
  readonly carryBackYears: 2
  /** § 10d Abs. 2 Satz 1: the Sockelbetrag deducted in full, single; doubled for spouses. */
  readonly forwardBaseEur: M
  /** § 10d Abs. 2 Satz 1: the share of the GdE above the Sockelbetrag that losses may still offset. */
  readonly forwardRate: number
}

/**
 * The rules by the loss year (Rücktrag) or the deduction year (Vortrag):
 * - Rücktrag 10 Mio. € (20 Mio. € joint) for losses of 2022 and 2023, two years back, Vierte Corona-
 *   Steuerhilfegesetz of 19.06.2022 (§ 52 Abs. 18b Satz 2 EStG); from 2024 1 Mio. € / 2 Mio. €, still two
 *   years (text in force since 1.1.2024).
 * - Vortrag: 1 Mio. € / 2 Mio. € in full, then 60 %; 70 % for VZ 2024–2027 (Wachstumschancengesetz of
 *   27.03.2024, § 52 Abs. 18b Satz 3 EStG).
 */
export function lossRules(year: number, joint: boolean): LossRules {
  const factor = joint ? 2 : 1
  return {
    carryBackCapEur: valueForYear(LOSS_CARRY_BACK_CAP_STEPS, year) * factor,
    carryBackYears: 2,
    forwardBaseEur: 1_000_000 * factor,
    forwardRate: valueForYear(LOSS_CARRY_FORWARD_RATE_STEPS, year),
  }
}

export interface CarryBackInput<M extends number = number> {
  readonly lossYear: number
  /** The negative Gesamtbetrag der Einkünfte of the loss year, as a positive amount. */
  readonly lossEur: M
  readonly joint: boolean
  /**
   * What the GdE of each earlier year still offers after the deductions already made there
   * (earlier Rücktrag, Verlustvortrag): [year before, second year before].
   */
  readonly roomEur: readonly [M, M]
  /**
   * § 10d Abs. 1 Satz 5 EStG: since VZ 2022 the user may only waive the Rücktrag as a whole; the
   * amount itself cannot be chosen any more (Vierte Corona-Steuerhilfegesetz).
   */
  readonly waive: boolean
}

export interface CarryBackResult<M extends number = number> {
  readonly intoYearBeforeEur: M
  readonly intoSecondYearBeforeEur: M
  /** What goes forward into the Feststellung. */
  readonly remainingEur: M
}

/**
 * The Rücktrag: first into the year before, then the second year before (§ 10d Abs. 1 Satz 1–2). The
 * cap is read as one cap for both years together; the act does not repeat the amount in Satz 2.
 */
export function carryBackLoss(input: CarryBackInput): CarryBackResult {
  const r = carryBackLossCents({
    ...input, lossEur: centsFromEuro(input.lossEur), roomEur: [centsFromEuro(input.roomEur[0]), centsFromEuro(input.roomEur[1])],
  })
  return { intoYearBeforeEur: euroFromCents(r.intoYearBeforeEur), intoSecondYearBeforeEur: euroFromCents(r.intoSecondYearBeforeEur), remainingEur: euroFromCents(r.remainingEur) }
}

/** Limits for a single or joint assessment in cents (§ 10d EStG). */
export function lossRulesCents(year: number, joint: boolean): LossRules<Cents> {
  const limits = lossRules(year, joint)
  return { ...limits, forwardBaseEur: centsFromEuro(limits.forwardBaseEur), carryBackCapEur: centsFromEuro(limits.carryBackCapEur) }
}

/** Use the common cap in chronological order (§ 10d Abs. 1 Satz 1–2 EStG). */
export function carryBackLossCents(input: CarryBackInput<Cents>): CarryBackResult<Cents> {
  const loss = asCents(Math.max(0, input.lossEur))
  if (input.waive) return { intoYearBeforeEur: asCents(0), intoSecondYearBeforeEur: asCents(0), remainingEur: loss }
  const capped = Math.min(loss, lossRulesCents(input.lossYear, input.joint).carryBackCapEur)
  const intoYearBeforeEur = asCents(Math.min(capped, Math.max(0, input.roomEur[0])))
  const intoSecondYearBeforeEur = asCents(Math.min(capped - intoYearBeforeEur, Math.max(0, input.roomEur[1])))
  return { intoYearBeforeEur, intoSecondYearBeforeEur, remainingEur: asCents(loss - intoYearBeforeEur - intoSecondYearBeforeEur) }
}

export interface LossYearInput<M extends number = number> {
  readonly year: number
  readonly joint: boolean
  /** Gesamtbetrag der Einkünfte of the year; negative in a loss year. */
  readonly gdeEur: M
  /** Verbleibender Verlustvortrag from the last Feststellungsbescheid (end of the year before). */
  readonly carriedForwardEur: M
  /** A loss of a later year carried back into this one (from `carryBackLoss`). */
  readonly carriedBackEur?: M | undefined
  /** In a loss year: the part of this year's loss that went back into earlier years. */
  readonly carriedBackOfThisLossEur?: M | undefined
}

export interface LossYearResult<M extends number = number> {
  readonly carryBackDeductedEur: M
  readonly carryForwardDeductedEur: M
  /** GdE after the Verlustabzug: what Sonderausgaben and the rest come off. */
  readonly gdeAfterLossesEur: M
  /** This year's loss (negative GdE as a positive amount); 0 in a profit year. */
  readonly newLossEur: M
  /** § 10d Abs. 4 Satz 2: verbleibender Verlustvortrag to be declared at the end of this year. */
  readonly remainingCarryForwardEur: M
}

/**
 * One year of § 10d. The carry-back from a later year comes off first, then the Vortrag under the
 * Mindestbesteuerung (Abs. 2 takes only what Abs. 1 did not), both before Sonderausgaben. The
 * Feststellung adds the loss of the year that did not go back and subtracts what the year used.
 */
export function applyLosses(input: LossYearInput): LossYearResult {
  const r = applyLossesCents({
    ...input, gdeEur: centsFromEuro(input.gdeEur), carriedForwardEur: centsFromEuro(input.carriedForwardEur),
    carriedBackEur: centsFromEuro(input.carriedBackEur ?? 0), carriedBackOfThisLossEur: centsFromEuro(input.carriedBackOfThisLossEur ?? 0),
  })
  return {
    carryBackDeductedEur: euroFromCents(r.carryBackDeductedEur), carryForwardDeductedEur: euroFromCents(r.carryForwardDeductedEur),
    gdeAfterLossesEur: euroFromCents(r.gdeAfterLossesEur), newLossEur: euroFromCents(r.newLossEur),
    remainingCarryForwardEur: euroFromCents(r.remainingCarryForwardEur),
  }
}

/** Losses in cents, with the whole-euro deduction applied only to the Vortrag (§ 10d Abs. 1–2 EStG). */
export function applyLossesCents(input: LossYearInput<Cents>): LossYearResult<Cents> {
  const rules = lossRulesCents(input.year, input.joint)
  const positive = Math.max(0, input.gdeEur)
  const carryBackDeductedEur = asCents(Math.min(positive, Math.max(0, input.carriedBackEur ?? 0)))
  // In cents: 223,01 € − 123,01 € is 99,99999999999999 as euro floats, and the Vortrag would stop at 99 €.
  const afterBack = asCents(positive - carryBackDeductedEur)
  const aboveBase = asCents(Math.max(0, afterBack - rules.forwardBaseEur))
  const forwardRoom = Math.min(afterBack, rules.forwardBaseEur) + floorShare(aboveBase, Math.round(rules.forwardRate * BASIS_POINTS_PER_UNIT), BASIS_POINTS_PER_UNIT, 1)
  const carryForwardDeductedEur = floorToUnit(asCents(Math.min(Math.max(0, input.carriedForwardEur), forwardRoom)), WHOLE_EURO)
  const newLossEur = asCents(Math.max(0, -input.gdeEur))
  const notCarriedBack = Math.max(0, newLossEur - Math.max(0, input.carriedBackOfThisLossEur ?? 0))
  return {
    carryBackDeductedEur,
    carryForwardDeductedEur,
    gdeAfterLossesEur: asCents(afterBack - carryForwardDeductedEur),
    newLossEur,
    remainingCarryForwardEur: asCents(Math.max(0, input.carriedForwardEur) - carryForwardDeductedEur + notCarriedBack),
  }
}
