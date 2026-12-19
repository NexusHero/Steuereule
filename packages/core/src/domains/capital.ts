import { asCents, type Cents, centsFromEuro, scaleCents } from '../common/cents'
import { calculate, type CalculationStatus, type Item } from './calculation'
import type { IncomeType } from './income-types'
import type { IncomeTaxYear } from '../math/tarif'
import { getTaxYearParameters } from '../math/tax-parameters'
export type CapitalDepotClassification =
  | { readonly kind: 'deutscher-broker' }
  | { readonly kind: 'auslaendischer-broker' }
  | { readonly kind: 'krypto' }
  | { readonly kind: 'unbekannt' }

/** @pure-helper — maps the interview answer to the kind of depot. */
export function classifyCapitalDepot(kapDepot: string | undefined): CapitalDepotClassification {
  switch (kapDepot) {
    case 'Deutscher Broker':
      return { kind: 'deutscher-broker' }
    case 'Ausländischer Broker':
      return { kind: 'auslaendischer-broker' }
    case 'Krypto':
      return { kind: 'krypto' }
    default:
      return { kind: 'unbekannt' }
  }
}

export function isFavorableTaxTestApplicable(classification: CapitalDepotClassification): boolean {
  return classification.kind === 'deutscher-broker'
}

export type CapitalFieldId =
  | 'kapitalertraege'
  | 'sparerPauschbetrag'
  | 'kapitalertragsteuer'
  | 'solidaritaetszuschlag'
  | 'kirchensteuer'
export const CAPITAL_FIELDS: readonly CapitalFieldId[] = [
  'kapitalertraege',
  'sparerPauschbetrag',
  'kapitalertragsteuer',
  'solidaritaetszuschlag',
  'kirchensteuer',
]

/** Anlage KAP, Kz 280, 281 and 282 each have a separate cent box. */
export const CAPITAL_TAX_FIELDS = ['kapitalertragsteuer', 'solidaritaetszuschlag', 'kirchensteuer'] as const satisfies readonly CapitalFieldId[]
/** @pure-helper Select the three Anlage KAP fields which accept cents. */
export const isWithheldCapitalTax = (field: CapitalFieldId) => CAPITAL_TAX_FIELDS.some(tax => tax === field)

/** @pure-helper — the fields the capital mask asks for per kind of depot; no tax rule. */
export function mandatoryCapitalFields(depot: CapitalDepotClassification['kind']): readonly CapitalFieldId[] {
  if (depot === 'deutscher-broker') return CAPITAL_FIELDS
  if (depot === 'auslaendischer-broker') return ['kapitalertraege', 'sparerPauschbetrag']
  return ['kapitalertraege']
}

export type CapitalFieldState<T extends number = number> =
  | { readonly kind: 'offen' }
  | { readonly kind: 'unklar' }
  | { readonly kind: 'erfasst'; readonly value: T }
export type CapitalData<T extends number = number> = { readonly [feld in CapitalFieldId]: CapitalFieldState<T> }
export const EMPTY_CAPITAL: CapitalData<Cents> = {
  kapitalertraege: { kind: 'offen' },
  sparerPauschbetrag: { kind: 'offen' },
  kapitalertragsteuer: { kind: 'offen' },
  solidaritaetszuschlag: { kind: 'offen' },
  kirchensteuer: { kind: 'offen' },
}

/** @pure-helper — input check: a whole non-negative euro amount. */
export function isValidCapitalAmount(value: number): boolean {
  return Number.isFinite(value) && Number.isInteger(value) && value >= 0
}

/** @pure-helper — sets one field of the capital mask. */
export function setCapitalField(data: CapitalData, field: CapitalFieldId, state: CapitalFieldState): CapitalData {
  if (state.kind === 'erfasst' && !isValidCapitalAmount(state.value)) {
    throw new RangeError(`kapital: "${field}" erfasst value must be a non-negative integer`)
  }
  return { ...data, [field]: state }
}

export const CAPITAL_UNCLEAR = 'unklar'

/** @pure-helper — stores a field state as text. */
export function serializeCapitalField(state: CapitalFieldState): string | null {
  switch (state.kind) {
    case 'offen':
      return null
    case 'unklar':
      return CAPITAL_UNCLEAR
    case 'erfasst':
      return String(state.value)
  }
}

/** @pure-helper — reads a stored field state back. */
export function deserializeCapitalField(value: string | null): CapitalFieldState {
  if (value === null) return { kind: 'offen' }
  if (value === CAPITAL_UNCLEAR) return { kind: 'unklar' }
  const rawValue = Number(value)
  if (!isValidCapitalAmount(rawValue)) {
    throw new Error(`kapital: stored value "${value}" is neither offen, unklar, nor a valid integer`)
  }
  return { kind: 'erfasst', value: rawValue }
}

/** @pure-helper — maps the entered capital income to a line item of the completeness calculation. */
export function capitalAsCoreLineItem(capital: CapitalData): Item | null {
  if (capital.kapitalertraege.kind !== 'erfasst') return null
  return {
    id: 'kapital',
    incomeType: 'Kapital',
    amount: capital.kapitalertraege.value,
    source: { kind: 'eingabe' },
  }
}

/** @pure-helper — completeness status of the capital mask. */
export function capitalStatus(capital: CapitalData, gated: readonly (IncomeType | IncomeType)[]): CalculationStatus {
  const coreItems = capitalAsCoreLineItem(capital)
  const items: Item[] = coreItems === null ? [] : [coreItems]
  const openItems = coreItems === null ? 1 : 0
  return calculate({ items, openItems, conflicts: [], gated: gated as readonly IncomeType[] })
}

/** Whose depot the capital record is (ADR-0054). */
export type DepotOwner = 'A' | 'B' | 'gemeinsam'

/** The capital record of a couple as the Anlage KAP carries it, in whole euros. */
export interface CoupleCapitalInput<Amount extends number = number> {
  /** All capital income of the year, before the Sparer-Pauschbetrag. */
  readonly incomeEur: Amount
  readonly capitalGainsTaxWithheldEur: Amount
  readonly soliWithheldEur: Amount
  readonly churchTaxWithheldEur: Amount
  /** null = not recorded: counted as A's, as the depot is held in A's account. */
  readonly owner: DepotOwner | null
  readonly grossOfB?: Amount | undefined
}

export interface CoupleCapital<Amount extends number = number> {
  /** Income the return taxes at the flat rate (§ 32d Abs. 1 EStG), after the joint Sparer-Pauschbetrag. */
  readonly incomeEur: Amount
  /** Kapitalertragsteuer and Soli withheld, credited against the tax (§ 36 Abs. 2 Nr. 2 EStG). */
  readonly withheldEur: Amount
  /** The part of `incomeEur` that is B's: all of B's own depot, half of a joint one. It bears B's church tax. */
  readonly incomeOfBEur: Amount
  readonly churchTaxWithheldEur: Amount
}

/**
 * Capital income of a couple filing jointly: all capital income of the year less the joint
 * Sparer-Pauschbetrag (§ 20 Abs. 9 Satz 2 EStG), which counts once, wherever a bank already used it.
 * Half of a joint depot is B's. What the banks withheld is credited (§ 36 Abs. 2 Nr. 2 EStG).
 */
export function coupleFlatRateCapital(year: IncomeTaxYear, input: CoupleCapitalInput | null): CoupleCapital {
  if (input === null) return { incomeEur: 0, withheldEur: 0, incomeOfBEur: 0, churchTaxWithheldEur: 0 }
  const incomeEur = Math.max(0, input.incomeEur - getTaxYearParameters(year).lumpSums.saverJoint)
  return {
    incomeEur,
    withheldEur: input.capitalGainsTaxWithheldEur + input.soliWithheldEur,
    incomeOfBEur: input.owner === 'B' ? incomeEur : input.owner === 'gemeinsam' ? incomeEur / 2 : 0,
    churchTaxWithheldEur: input.churchTaxWithheldEur,
  }
}

/** The capital record of one single person as the Anlage KAP carries it, in whole euros. */
export type SingleCapitalInput = Omit<CoupleCapitalInput, 'owner'>

export interface SingleCapital<Amount extends number = number> {
  /** Income the return taxes at the flat rate (§ 32d Abs. 1 EStG), after the Sparer-Pauschbetrag of one person. */
  readonly incomeEur: Amount
  /** Kapitalertragsteuer and Soli withheld, credited against the tax (§ 36 Abs. 2 Nr. 2 EStG). */
  readonly withheldEur: Amount
  readonly churchTaxWithheldEur: Amount
}

/**
 * Capital income of a single person: all capital income of the year less the Sparer-Pauschbetrag
 * (§ 20 Abs. 9 Satz 1 EStG), which counts once, wherever a bank already used it. What the banks withheld
 * is credited (§ 36 Abs. 2 Nr. 2 EStG).
 */
export function singleFlatRateCapital(year: IncomeTaxYear, input: SingleCapitalInput | null): SingleCapital {
  if (input === null) return { incomeEur: 0, withheldEur: 0, churchTaxWithheldEur: 0 }
  return {
    incomeEur: Math.max(0, input.incomeEur - getTaxYearParameters(year).lumpSums.saverSingle),
    withheldEur: input.capitalGainsTaxWithheldEur + input.soliWithheldEur,
    churchTaxWithheldEur: input.churchTaxWithheldEur,
  }
}

/** § 20 Abs. 9 EStG, § 36 Abs. 2 Nr. 2 EStG. The allowance applies once, before the joint depot is split. */
export function capitalInCents(year: IncomeTaxYear, input: CoupleCapitalInput<Cents> | null, joint: boolean): CoupleCapital<Cents> {
  const sums = getTaxYearParameters(year).lumpSums
  const allowance = centsFromEuro(joint ? sums.saverJoint : sums.saverSingle)
  const incomeEur = asCents(Math.max(0, (input?.incomeEur ?? 0) - allowance))
  const share = input?.grossOfB != null ? asCents(Math.max(0, Math.min(incomeEur, input.grossOfB - allowance / 2))) :
    input?.owner === 'B' ? incomeEur : input?.owner === 'gemeinsam' ? scaleCents(incomeEur, 1, 2) : asCents(0)
  return {
    incomeEur, incomeOfBEur: joint ? share : asCents(0),
    withheldEur: asCents((input?.capitalGainsTaxWithheldEur ?? 0) + (input?.soliWithheldEur ?? 0)),
    churchTaxWithheldEur: input?.churchTaxWithheldEur ?? asCents(0),
  }
}
