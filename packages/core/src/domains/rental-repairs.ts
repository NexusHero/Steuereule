import { centsFromEuro, euroFromCents, floorShare, type Cents } from '../common/cents'
import { isIsoDate, parseDate } from '../common/dates'

/**
 * Repairs in the first years after buying a rented building (§ 6 Abs. 1 Nr. 1a EStG): when the net
 * costs of repair and modernisation within three years of the purchase exceed 15 % of the
 * building's acquisition cost, they are no longer deductible at once but go into depreciation.
 * Yearly routine upkeep does not count towards the limit; the owl asks about that.
 */

export const ACQUISITION_RELATED_SHARE = 0.15
export const ACQUISITION_RELATED_YEARS = 3

export interface RentalRepair {
  /** When the work was done (ISO), not when it was paid. */
  readonly doneOn: string
  /** Without VAT. */
  readonly netEur: number
}

export interface RentalRepairsInput {
  readonly acquiredOn: string
  /** Acquisition cost of the building alone, without the land. */
  readonly buildingCostEur: number
  readonly repairs: readonly RentalRepair[]
}

export interface RentalRepairsResult {
  /** The last day of the three-year window (§ 108 AO, §§ 187 Abs. 1, 188 Abs. 2 BGB: bought on 01.04.2024, through 01.04.2027). */
  readonly windowEnd: string
  readonly limitEur: number
  readonly withinWindowEur: number
  readonly exceeds: boolean
  /** What can still be spent in the window without crossing the limit; 0 once crossed. */
  readonly roomLeftEur: number
}

export function checkRentalRepairs(input: RentalRepairsInput): RentalRepairsResult {
  if (!isIsoDate(input.acquiredOn) || input.repairs.some((repair) => !isIsoDate(repair.doneOn))) throw new RangeError('dates must be ISO yyyy-mm-dd')
  if (!(input.buildingCostEur > 0) || input.repairs.some((repair) => !(repair.netEur >= 0))) throw new RangeError('amounts must be positive')
  const { year: y, month: m, day: d } = parseDate(input.acquiredOn)!
  const lastDay = new Date(Date.UTC(y + ACQUISITION_RELATED_YEARS, m, 0)).getUTCDate()
  const end = new Date(Date.UTC(y + ACQUISITION_RELATED_YEARS, m - 1, Math.min(d, lastDay)))
  const windowEnd = end.toISOString().slice(0, 10)
  const limitEur = euroFromCents(floorShare(centsFromEuro(input.buildingCostEur), Math.round(ACQUISITION_RELATED_SHARE * 100), 100, 1))
  const withinWindowEur = euroFromCents(input.repairs.filter((repair) => repair.doneOn >= input.acquiredOn && repair.doneOn <= windowEnd).reduce((sum, repair) => sum + centsFromEuro(repair.netEur), 0) as Cents)
  const exceeds = withinWindowEur > limitEur
  return { windowEnd, limitEur, withinWindowEur, exceeds, roomLeftEur: exceeds ? 0 : euroFromCents(centsFromEuro(limitEur - withinWindowEur)) }
}

/** One stored repair of a rental object's year (ADR-0099 §8), as the mask and the column keep it. */
export interface StoredRentalRepair {
  /** Whole euros, net of VAT. */
  readonly betrag: number
  /** When the work was done (ISO); null when not recorded. */
  readonly datum: string | null
}

/** The column's JSON; null for none, so an empty list and a never-entered one read the same. */
export function serializeRentalRepairs(repairs: readonly StoredRentalRepair[]): string | null {
  return repairs.length === 0 ? null : JSON.stringify(repairs.map((r) => ({ betrag: r.betrag, datum: r.datum })))
}

/** Reads the column back; anything that is not a list of whole, non-negative amounts is read as none. */
export function deserializeRentalRepairs(value: string | null | undefined): StoredRentalRepair[] {
  if (value === null || value === undefined || value === '') return []
  try {
    const parsed: unknown = JSON.parse(value)
    if (!Array.isArray(parsed)) return []
    return parsed.flatMap((entry: unknown) => {
      const e = entry as { betrag?: unknown; datum?: unknown }
      if (typeof e?.betrag !== 'number' || !Number.isInteger(e.betrag) || e.betrag < 0) return []
      return [{ betrag: e.betrag, datum: typeof e.datum === 'string' && isIsoDate(e.datum) ? e.datum : null }]
    })
  } catch {
    return []
  }
}

/**
 * The repairs of the year deducted at once (Anlage V Kz 36, § 9 EStG): every invoice, unless the purchase
 * was less than three years before and the repairs in that window cross 15 % of the building's cost
 * (§ 6 Abs. 1 Nr. 1a EStG): then those go into the depreciation and only the invoices after the window
 * are deducted. An invoice without a date counts as inside a window that reaches into the year, so
 * nothing is deducted that may belong to the building's cost.
 */
export function immediatelyDeductibleRepairsEur(input: {
  readonly repairs: readonly StoredRentalRepair[]
  readonly acquiredOn: string | null
  readonly buildingCostEur: number
  /** The invoices' year: an undated one lies in it, outside a window that ended before. */
  readonly taxYear: number
}): number {
  const total = input.repairs.reduce((sum, repair) => sum + repair.betrag, 0)
  if (input.acquiredOn === null || !isIsoDate(input.acquiredOn) || !(input.buildingCostEur > 0)) return total
  const dated = input.repairs.filter((repair): repair is StoredRentalRepair & { readonly datum: string } => repair.datum !== null)
  const check = checkRentalRepairs({ acquiredOn: input.acquiredOn, buildingCostEur: input.buildingCostEur, repairs: dated.map((repair) => ({ doneOn: repair.datum, netEur: repair.betrag })) })
  const undated = check.windowEnd < `${input.taxYear}-01-01` ? 0 : total - dated.reduce((sum, repair) => sum + repair.betrag, 0)
  if (check.withinWindowEur + undated <= check.limitEur) return total
  return dated.filter((repair) => repair.datum > check.windowEnd).reduce((sum, repair) => sum + repair.betrag, 0)
}
