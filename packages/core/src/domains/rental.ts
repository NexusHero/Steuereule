import { MAX_PREVIEW_RENT_EUR } from '../common/product-limits'
import { asCents, centsFromEuro, euroFromCents, percentOfCents, FULL_PERCENT, WHOLE_EURO, type Cents } from '../common/cents'
import { calculate, type Item } from './calculation'
import type { IncomeType } from './income-types'
import { RESIDENTIAL_DEPRECIATION_STEPS, valueForYear } from '../math/tax-parameters'
import { isValidDate } from '../common/master-data'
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
 * year. `months` is the part of the year it counts (12 by default; `rentalSurplusEur` gives fewer in the
 * year of acquisition, § 7 Abs. 1 Satz 4 EStG).
 */
export function buildingDepreciationEur(buildingCostEur: number, completionYear: number, months: number = MONTHS_PER_YEAR): number | null {
  const depreciation = buildingDepreciationCents(centsFromEuro(buildingCostEur), completionYear, months)
  return depreciation === null ? null : euroFromCents(depreciation)
}

/** Linear AfA under § 7 Abs. 4 Satz 1 Nr. 2 EStG, prorated according to § 7 Abs. 1 Satz 4 EStG. */
export function buildingDepreciationCents(cost: Cents, completionYear: number, months: number = MONTHS_PER_YEAR): Cents | null {
  const percent = depreciationRatePercent(completionYear)
  return percent === null ? null : depreciationCents(cost, percent, months)
}

function depreciationCents(cost: Cents, percent: number, months: number): Cents {
  return percentOfCents(cost, percent, WHOLE_EURO, months, MONTHS_PER_YEAR)
}

const MONTHS_PER_YEAR = 12

/** One rented object as the estimate takes it from the Anlage V mask, in whole euros. */
export interface RentalSurplusInput<Amount extends number = number> {
  /** The tax year the surplus is for. */
  readonly taxYear: number
  /** Anlage V Zeile 9: rent received. */
  readonly rentEur: Amount
  /** Anlage V Zeile 13: Umlagen received. */
  readonly apportionedCostsEur: Amount
  /** Ongoing Werbungskosten other than interest and AfA. */
  readonly workExpensesEur: Amount
  /** Anlage V Zeile 37: interest on the loan for the object. */
  readonly debtInterestEur: Amount
  /** Anschaffungs- or Herstellungskosten of the building (without the land); 0 = none recorded. */
  readonly buildingCostEur: Amount
  /** The year the building was completed; null = not recorded. */
  readonly completionYear: number | null
  /**
   * Date of acquisition (ISO `YYYY-MM-DD`); null = not recorded. Without it a building completed before the
   * tax year counts as held for the whole year; one completed in the tax year or later has no AfA figure.
   */
  readonly acquisitionDate: string | null
}

export type RentalSurplus<Amount extends number = number> =
  | { readonly kind: 'known'; readonly surplusEur: Amount; readonly depreciationEur: Amount }
  /**
   * Building costs without a year of completion (the AfA rate is not known), or without the month of
   * acquisition where the year of acquisition is the tax year (its share is not known).
   */
  | { readonly kind: 'unknown'; readonly missing: 'baujahr' | 'anschaffungsdatum' }

/**
 * The months of the tax year the AfA counts (§ 7 Abs. 1 Satz 4 EStG): in the year of acquisition "um
 * jeweils ein Zwölftel für jeden vollen Monat, der dem Monat der Anschaffung oder Herstellung vorangeht"
 * less than 12. § 7 Abs. 4 Satz 1 EStG deviates from Absatz 1 only in the rate of a building, so the
 * twelfths apply to it. Null when the month is needed and not known.
 */
export function depreciationMonths(taxYear: number, completionYear: number, acquisitionDate: string | null): number | null {
  if (acquisitionDate === null) return completionYear < taxYear ? 12 : null
  if (!isValidDate(acquisitionDate)) return null
  const [year, month] = acquisitionDate.split('-').map(Number) as [number, number]
  if (year < taxYear) return 12
  if (year > taxYear) return 0
  return MONTHS_PER_YEAR - (month - 1)
}

/**
 * Überschuss of one object (§ 21 Abs. 1 Nr. 1 EStG with § 9 EStG): rent and Umlagen less the costs,
 * the interest and the building AfA (§ 7 Abs. 4 Satz 1 Nr. 2 EStG), in the year of acquisition by
 * twelfths (§ 7 Abs. 1 Satz 4 EStG), rounded to whole euros. Recorded building costs without the year of
 * completion, or without the month of an acquisition in the tax year, give no figure: a guessed AfA there
 * would misstate the income. The year of a sale is not modelled (the record has no date of sale).
 */
export function rentalSurplusEur(input: RentalSurplusInput): RentalSurplus {
  const result = rentalSurplusCents({
    ...input, rentEur: centsFromEuro(input.rentEur), apportionedCostsEur: centsFromEuro(input.apportionedCostsEur),
    workExpensesEur: centsFromEuro(input.workExpensesEur), debtInterestEur: centsFromEuro(input.debtInterestEur),
    buildingCostEur: centsFromEuro(input.buildingCostEur),
  })
  return result.kind === 'known' ? { ...result, surplusEur: euroFromCents(result.surplusEur), depreciationEur: euroFromCents(result.depreciationEur) } : result
}

/** § 21 EStG and § 7 Abs. 4 EStG. Deduct the annual or prorated AfA after rounding it once. */
export function rentalSurplusCents(input: RentalSurplusInput<Cents>): RentalSurplus<Cents> {
  const income = asCents(input.rentEur + input.apportionedCostsEur - input.workExpensesEur - input.debtInterestEur)
  if (input.buildingCostEur <= 0) return { kind: 'known', surplusEur: income, depreciationEur: asCents(0) }
  const percent = input.completionYear === null ? null : depreciationRatePercent(input.completionYear)
  if (input.completionYear === null || percent === null) return { kind: 'unknown', missing: 'baujahr' }
  const months = depreciationMonths(input.taxYear, input.completionYear, input.acquisitionDate)
  if (months === null) return { kind: 'unknown', missing: 'anschaffungsdatum' }
  const depreciationEur = depreciationCents(input.buildingCostEur, percent, months)
  return { kind: 'known', surplusEur: asCents(income - depreciationEur), depreciationEur }
}

export type RentalFieldId = 'mieteinnahmen' | 'anschaffungskosten' | 'baujahr' | 'werbungskosten'
export const RENTAL_FIELDS: readonly RentalFieldId[] = ['mieteinnahmen', 'anschaffungskosten', 'baujahr', 'werbungskosten']
export type RentalFieldState<Amount extends number = number> =
  | { readonly kind: 'offen' }
  | { readonly kind: 'unklar' }
  | { readonly kind: 'erfasst'; readonly value: Amount }

/** One object's guided-mask data. */
export interface RentalObjectData<Amount extends number = number> {
  readonly taxYear?: number
  readonly acquisitionDate?: string | null
  readonly id: string
  readonly mieteinnahmen: RentalFieldState<Amount>
  readonly anschaffungskosten: RentalFieldState<Amount>
  readonly baujahr: RentalFieldState
  readonly werbungskosten: RentalFieldState<Amount>
  /** The repair invoices of the year deducted at once (`immediatelyDeductibleRepairsEur`); absent = none. */
  readonly deductibleRepairsEur?: Amount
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
  return propertyFacts(property, (cost, percent, months) => euroFromCents(depreciationCents(centsFromEuro(cost), percent, months)))
}

/** § 7 Abs. 4 EStG. The facts retain the line's whole-euro AfA as cents. */
export function rentalPropertyFactsCents(property: RentalObjectData<Cents>): RentalObjectFacts {
  return propertyFacts(property, depreciationCents)
}

function propertyFacts<T extends number>(property: RentalObjectData<T>, depreciate: (cost: T, percent: number, months: number) => T): RentalObjectFacts {
  let openItems = 0

  const einnahmen = property.mieteinnahmen.kind === 'erfasst' ? property.mieteinnahmen.value : null
  if (property.mieteinnahmen.kind !== 'erfasst') openItems += 1

  // The ongoing costs and the repair invoices beside them, as the estimate and the Anlage V deduct them.
  const werbungskosten = property.werbungskosten.kind === 'erfasst' ? property.werbungskosten.value + (property.deductibleRepairsEur ?? 0) : null
  if (property.werbungskosten.kind !== 'erfasst') openItems += 1

  let depreciation: RentalObjectFacts['depreciation'] = null
  if (property.anschaffungskosten.kind === 'erfasst' && property.baujahr.kind === 'erfasst') {
    const percent = depreciationRatePercent(property.baujahr.value)
    const months = property.taxYear === undefined ? MONTHS_PER_YEAR : depreciationMonths(property.taxYear, property.baujahr.value, property.acquisitionDate ?? null)
    const amount = months === null || percent === null ? null : depreciate(property.anschaffungskosten.value, percent, months)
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
  return statusFor(properties, gated, rentalPropertyFacts)
}

/** @pure-helper Fold confirmed property amounts in the same unit, leaving open fields open. */
export function rentalStatusCents(properties: readonly RentalObjectData<Cents>[], gated: readonly IncomeType[]): RentalStatus {
  return statusFor(properties, gated, rentalPropertyFactsCents)
}

function statusFor<T extends number>(properties: readonly RentalObjectData<T>[], gated: readonly IncomeType[], readFacts: (property: RentalObjectData<T>) => RentalObjectFacts): RentalStatus {
  const items: Item[] = []
  let openItems = 0
  let werbungskosten = 0
  let depreciation = 0
  for (const property of properties) {
    const coreItems = rentalPropertyAsIncomeItem(property)
    if (coreItems !== null) items.push(coreItems)
    const facts = readFacts(property)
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

type DepreciationBasis = {
  readonly anschaffungskosten?: string | Cents | null
  readonly baujahr?: string | null
  readonly anschaffungsdatum?: string | null
  readonly depreciationAsLastYear?: boolean | null
  readonly depreciationStatement?: string | Cents | null
}

export const DEPRECIATION_BASIS_FIELDS = ['anschaffungskosten', 'baujahr', 'anschaffungsdatum', 'depreciationAsLastYear'] as const

/** @pure-helper A separate AfA statement refers to a particular cost, period and method. */
export function depreciationReset(existing: DepreciationBasis, change: DepreciationBasis) {
  if (change.depreciationStatement !== undefined) return {}
  const changed = DEPRECIATION_BASIS_FIELDS.some(field => change[field] !== undefined && change[field] !== (existing[field] ?? null))
  return changed ? { depreciationStatement: null } : {}
}

/** @pure-helper Anlage V, line 86. Keep the form's whole-euro rounding, including negative ties.
 * The other spouse receives the remainder so no euro is lost between shares. */
export function shareOfRental(surplus: Cents, percent: string | null | undefined): Cents {
  const share = percent && /^\d+$/.test(percent) ? Math.min(FULL_PERCENT, Number(percent)) : FULL_PERCENT / 2
  const unit = BigInt(WHOLE_EURO)
  const divisor = BigInt(FULL_PERCENT) * unit
  const shifted = BigInt(surplus) * BigInt(share) + divisor / 2n
  const whole = shifted < 0n ? (shifted - divisor + 1n) / divisor : shifted / divisor
  return asCents(Number(whole * unit))
}

/** @pure-helper Monthly entries may have cents, but the rental form accepts whole annual euros only. */
export function annualRentEuros(amount: Cents, months: number): number | null {
  if (!Number.isInteger(months) || months < 1 || months > 12 || amount < 0 || amount > MAX_PREVIEW_RENT_EUR * WHOLE_EURO) return null
  const total = amount * months
  return total % WHOLE_EURO === 0 && total <= MAX_PREVIEW_RENT_EUR * WHOLE_EURO ? total / WHOLE_EURO : null
}
