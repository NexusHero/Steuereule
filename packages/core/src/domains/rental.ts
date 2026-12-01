import { calculate, type Item } from './calculation'
import type { IncomeType } from './income-types'
import { RESIDENTIAL_DEPRECIATION_STEPS, valueForYear } from '../math/tax-parameters'
export type RentalClassification =
  | { readonly kind: 'einfach' }
  | { readonly kind: 'mehrere' }
  | { readonly kind: 'verkauf-oder-moebliert' }
  | { readonly kind: 'unbekannt' }

/** @pure-helper — maps the interview answer to the kind of rental case. */
export function classifyRental(rentalKind: string | undefined): RentalClassification {
  switch (rentalKind) {
    case 'Einfach':
      return { kind: 'einfach' }
    case 'Mehrere':
      return { kind: 'mehrere' }
    case 'Verkauf oder möbliert':
      return { kind: 'verkauf-oder-moebliert' }
    default:
      return { kind: 'unbekannt' }
  }
}

/** @pure-helper — whether the guided mask covers the rental case. */
export function isRentalCalculable(classification: RentalClassification): boolean {
  return classification.kind === 'einfach' || classification.kind === 'mehrere'
}

/** Linear AfA rate of a residential building by its year of completion: 2,5 % before 1925, 2 % from 1925, 3 % from 2023 (§ 7 Abs. 4 Satz 1 Nr. 2 EStG). */
export function depreciationRatePercent(baujahr: number): number | null {
  if (!Number.isInteger(baujahr) || baujahr < 0) return null
  return valueForYear(RESIDENTIAL_DEPRECIATION_STEPS, baujahr)
}

/**
 * Linear AfA of a residential building for a full year (§ 7 Abs. 4 Satz 1 Nr. 2 EStG): the rate of the
 * year of completion (3 % after 31.12.2022, 2 % after 31.12.1924, 2,5 % before 1925) on the
 * Anschaffungs- or Herstellungskosten of the building, rounded to whole euros. Null when the year is no
 * year. The share of a year of purchase (§ 7 Abs. 1 Satz 4 EStG) is not modelled.
 */
export function buildingDepreciationEur(buildingCostEur: number, completionYear: number): number | null {
  const percent = depreciationRatePercent(completionYear)
  return percent === null ? null : Math.round((buildingCostEur * percent) / 100)
}

/** One rented object as the estimate takes it from the Anlage V mask, in whole euros. */
export interface RentalSurplusInput {
  /** Anlage V Zeile 9: rent received. */
  readonly rentEur: number
  /** Anlage V Zeile 13: Umlagen received. */
  readonly apportionedCostsEur: number
  /** Ongoing Werbungskosten other than interest and AfA. */
  readonly workExpensesEur: number
  /** Anlage V Zeile 37: interest on the loan for the object. */
  readonly debtInterestEur: number
  /** Anschaffungs- or Herstellungskosten of the building (without the land); 0 = none recorded. */
  readonly buildingCostEur: number
  /** The year the building was completed; null = not recorded. */
  readonly completionYear: number | null
}

export type RentalSurplus =
  | { readonly kind: 'known'; readonly surplusEur: number; readonly depreciationEur: number }
  /** Building costs without a year of completion: the AfA rate, and so the surplus, is not known. */
  | { readonly kind: 'unknown'; readonly missing: 'baujahr' }

/**
 * Überschuss of one object (§ 21 Abs. 1 Nr. 1 EStG with § 9 EStG): rent and Umlagen less the costs,
 * the interest and the building AfA. Recorded building costs without the year of completion give no
 * figure: an AfA of 0 € there would overstate the income.
 */
export function rentalSurplusEur(input: RentalSurplusInput): RentalSurplus {
  const income = input.rentEur + input.apportionedCostsEur - input.workExpensesEur - input.debtInterestEur
  if (input.buildingCostEur <= 0) return { kind: 'known', surplusEur: income, depreciationEur: 0 }
  const depreciationEur = input.completionYear === null ? null : buildingDepreciationEur(input.buildingCostEur, input.completionYear)
  if (depreciationEur === null) return { kind: 'unknown', missing: 'baujahr' }
  return { kind: 'known', surplusEur: income - depreciationEur, depreciationEur }
}

export type RentalFieldId = 'mieteinnahmen' | 'anschaffungskosten' | 'baujahr' | 'werbungskosten'
export const RENTAL_FIELDS: readonly RentalFieldId[] = ['mieteinnahmen', 'anschaffungskosten', 'baujahr', 'werbungskosten']
export type RentalFieldState =
  | { readonly kind: 'offen' }
  | { readonly kind: 'unklar' }
  | { readonly kind: 'erfasst'; readonly value: number }

/** One object's guided-mask data. */
export interface RentalObjectData {
  readonly id: string
  readonly mieteinnahmen: RentalFieldState
  readonly anschaffungskosten: RentalFieldState
  readonly baujahr: RentalFieldState
  readonly werbungskosten: RentalFieldState
}

/** @pure-helper — a new rental object with every field open. */
export function emptyRentalObject(id: string): RentalObjectData {
  return {
    id,
    mieteinnahmen: { kind: 'offen' },
    anschaffungskosten: { kind: 'offen' },
    baujahr: { kind: 'offen' },
    werbungskosten: { kind: 'offen' },
  }
}

/** @pure-helper — input check: a whole non-negative euro amount. */
export function isValidRentalAmount(value: number): boolean {
  return Number.isFinite(value) && Number.isInteger(value) && value >= 0
}

/** @pure-helper — sets one field of a rental object. */
export function setRentalField(property: RentalObjectData, field: RentalFieldId, state: RentalFieldState): RentalObjectData {
  if (state.kind === 'erfasst' && !isValidRentalAmount(state.value)) {
    throw new RangeError(`vermietung: "${field}" erfasst value must be a non-negative integer`)
  }
  return { ...property, [field]: state }
}

export const RENTAL_UNCLEAR = 'unklar'

/** @pure-helper — stores a field state as text. */
export function serializeRentalField(state: RentalFieldState): string | null {
  switch (state.kind) {
    case 'offen':
      return null
    case 'unklar':
      return RENTAL_UNCLEAR
    case 'erfasst':
      return String(state.value)
  }
}

/** @pure-helper — reads a stored field state back. */
export function deserializeRentalField(value: string | null): RentalFieldState {
  if (value === null) return { kind: 'offen' }
  if (value === RENTAL_UNCLEAR) return { kind: 'unklar' }
  const rawValue = Number(value)
  if (!isValidRentalAmount(rawValue)) {
    throw new Error(`vermietung: stored value "${value}" is neither offen, unklar, nor a valid integer`)
  }
  return { kind: 'erfasst', value: rawValue }
}

/** @pure-helper — formats the provenance text of the AfA rate. */
export function depreciationSource(baujahr: number, percent: number): string {
  return `§ 7 Abs. 4 Satz 1 EStG — lineare AfA ${percent} % bei Baujahr ${baujahr}`
}

/** One object's honest facts. */
export interface RentalObjectFacts {
  readonly einnahmen: number | null
  readonly werbungskosten: number | null
  readonly depreciation: { readonly amount: number; readonly provenance: string } | null
  readonly openItems: number
}

export function rentalPropertyFacts(property: RentalObjectData): RentalObjectFacts {
  let openItems = 0

  const einnahmen = property.mieteinnahmen.kind === 'erfasst' ? property.mieteinnahmen.value : null
  if (property.mieteinnahmen.kind !== 'erfasst') openItems += 1

  const werbungskosten = property.werbungskosten.kind === 'erfasst' ? property.werbungskosten.value : null
  if (property.werbungskosten.kind !== 'erfasst') openItems += 1

  let depreciation: RentalObjectFacts['depreciation'] = null
  if (property.anschaffungskosten.kind === 'erfasst' && property.baujahr.kind === 'erfasst') {
    const percent = depreciationRatePercent(property.baujahr.value)
    const amount = buildingDepreciationEur(property.anschaffungskosten.value, property.baujahr.value)
    if (percent !== null && amount !== null) depreciation = { amount, provenance: depreciationSource(property.baujahr.value, percent) }
  }
  if (depreciation === null) openItems += 1

  return { einnahmen, werbungskosten, depreciation, openItems }
}

export function rentalPropertyAsIncomeItem(property: RentalObjectData): Item | null {
  if (property.mieteinnahmen.kind !== 'erfasst') return null
  return {
    id: `vermietung-${property.id}`,
    incomeType: 'Vermietung',
    amount: property.mieteinnahmen.value,
    source: { kind: 'eingabe' },
  }
}

/** The fold over ALL objects. */
export interface RentalStatus {
  readonly kind: 'bestimmt' | 'offen'
  readonly einnahmen: number
  readonly vorsorgeaufwand: number
  readonly anrechnung: number
  readonly werbungskosten: number
  readonly depreciation: number
  readonly openItems: number
  readonly conflicts: number
  readonly gated: readonly IncomeType[]
}

export function rentalStatus(properties: readonly RentalObjectData[], gated: readonly IncomeType[]): RentalStatus {
  const items: Item[] = []
  let openItems = 0
  let werbungskosten = 0
  let depreciation = 0
  for (const property of properties) {
    const coreItems = rentalPropertyAsIncomeItem(property)
    if (coreItems !== null) items.push(coreItems)
    const facts = rentalPropertyFacts(property)
    openItems += facts.openItems
    if (facts.werbungskosten !== null) werbungskosten += facts.werbungskosten
    if (facts.depreciation !== null) depreciation += facts.depreciation.amount
  }

  const fold = calculate({ items, openItems, conflicts: [], gated })

  if (fold.kind === 'bestimmt') {
    return {
      kind: 'bestimmt',
      einnahmen: fold.einnahmen,
      vorsorgeaufwand: fold.vorsorgeaufwand,
      anrechnung: fold.anrechnung,
      werbungskosten,
      depreciation,
      openItems,
      conflicts: 0,
      gated: [],
    }
  }
  return {
    kind: 'offen',
    einnahmen: fold.einnahmen,
    vorsorgeaufwand: fold.vorsorgeaufwand,
    anrechnung: fold.anrechnung,
    werbungskosten,
    depreciation,
    openItems,
    conflicts: 0,
    gated: fold.gated,
  }
}
