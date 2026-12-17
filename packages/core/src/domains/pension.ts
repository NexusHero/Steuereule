import { calculate, type CalculationStatus, type Item } from './calculation'
import type { IncomeType } from './income-types'
import { PENSION_TAXABLE_SHARE_STEPS, PENSION_VALUE_FROM_JULY, valueForYear } from '../math/tax-parameters'
import { asCents, percentOfCents, FULL_PERCENT, WHOLE_EURO, centsFromEuro, euroFromCents, roundHalfUp, type Cents } from '../common/cents'

export type PensionType =
  | 'GesetzlicheRente'
  | 'Betriebsrente'
  | 'PrivateRentenversicherung'
  | 'WitwenWaisenrente'
  | 'AuslaendischeRente'
export const PENSION_TYPES: readonly PensionType[] = [
  'GesetzlicheRente',
  'Betriebsrente',
  'PrivateRentenversicherung',
  'WitwenWaisenrente',
  'AuslaendischeRente',
]

/** @pure-helper — type guard for a stored pension type. */
export function isPensionType(value: string): value is PensionType {
  return (PENSION_TYPES as readonly string[]).includes(value)
}

/** Besteuerungsanteil in percent by the year the pension began (§ 22 Nr. 1 Satz 3 Buchst. a Doppelbuchst. aa EStG); null after the table ends. */
export function taxableSharePercent(rentenbeginnJahr: number): number | null {
  if (!Number.isInteger(rentenbeginnJahr) || rentenbeginnJahr < 0) return null
  return valueForYear(PENSION_TAXABLE_SHARE_STEPS, rentenbeginnJahr)
}

const INCOME_SHARE_TABLE: readonly (readonly [number, number, number])[] = [
  [0, 1, 59], [2, 3, 58], [4, 5, 57], [6, 8, 56], [9, 10, 55],
  [11, 12, 54], [13, 14, 53], [15, 16, 52], [17, 18, 51], [19, 20, 50],
  [21, 22, 49], [23, 24, 48], [25, 26, 47], [27, 27, 46], [28, 29, 45],
  [30, 31, 44], [32, 32, 43], [33, 34, 42], [35, 35, 41], [36, 37, 40],
  [38, 38, 39], [39, 40, 38], [41, 41, 37], [42, 42, 36], [43, 44, 35],
  [45, 45, 34], [46, 47, 33], [48, 48, 32], [49, 49, 31], [50, 50, 30],
  [51, 52, 29], [53, 53, 28], [54, 54, 27], [55, 56, 26], [57, 57, 25],
  [58, 58, 24], [59, 59, 23], [60, 61, 22], [62, 62, 21], [63, 63, 20],
  [64, 64, 19], [65, 66, 18], [67, 67, 17], [68, 68, 16], [69, 70, 15],
  [71, 71, 14], [72, 73, 13], [74, 74, 12], [75, 75, 11], [76, 77, 10],
  [78, 79, 9], [80, 80, 8], [81, 82, 7], [83, 84, 6], [85, 87, 5],
  [88, 91, 4], [92, 93, 3], [94, 96, 2],
]

/** Ertragsanteil in percent by the completed age at the start of the pension (table of § 22 Nr. 1 Satz 3 Buchst. a Doppelbuchst. bb EStG). */
export function incomePortionPercent(completedAge: number): number | null {
  if (!Number.isInteger(completedAge) || completedAge < 0) return null
  if (completedAge >= 97) return 1
  for (const [from, to, percent] of INCOME_SHARE_TABLE) {
    if (completedAge >= from && completedAge <= to) return percent
  }
  return null
}

export function usedTaxableShare(kind: PensionType): boolean {
  return kind !== 'PrivateRentenversicherung'
}

export type PensionFieldId = 'jahresbetrag' | 'rentenbeginnJahr' | 'alterBeiRentenbeginn' | 'rentenfreibetrag'
export const PENSION_FIELDS: readonly PensionFieldId[] = ['jahresbetrag', 'rentenbeginnJahr', 'alterBeiRentenbeginn', 'rentenfreibetrag']
export type PensionFieldState<T extends number = number> =
  | { readonly kind: 'offen' }
  | { readonly kind: 'unklar' }
  | { readonly kind: 'erfasst'; readonly value: T }

/** The guided mask's data. */
export interface PensionData<T extends number = number> {
  readonly kind: PensionType | null
  readonly jahresbetrag: PensionFieldState<T>
  readonly rentenbeginnJahr: PensionFieldState
  readonly rentenfreibetrag?: PensionFieldState<T> | undefined
  readonly alterBeiRentenbeginn: PensionFieldState
}

export const EMPTY_PENSION: PensionData<Cents> = {
  kind: null,
  jahresbetrag: { kind: 'offen' },
  rentenbeginnJahr: { kind: 'offen' },
  alterBeiRentenbeginn: { kind: 'offen' },
  rentenfreibetrag: { kind: 'offen' },
}

/** @pure-helper — input check: a whole non-negative euro amount. */
export function isValidPensionAmount(value: number): boolean {
  return Number.isFinite(value) && Number.isInteger(value) && value >= 0
}

/** @pure-helper — sets one field of the guided pension mask. */
export function setPensionField(data: PensionData, field: PensionFieldId, state: PensionFieldState): PensionData {
  if (state.kind === 'erfasst' && !isValidPensionAmount(state.value)) {
    throw new RangeError(`rente: "${field}" erfasst value must be a non-negative integer`)
  }
  return { ...data, [field]: state }
}

/** @pure-helper — sets the pension type of the guided mask. */
export function setPensionType(data: PensionData, kind: PensionType | null): PensionData {
  if (kind !== null && !isPensionType(kind)) {
    throw new RangeError(`rente: "${kind}" is not a declared Rentenart`)
  }
  return { ...data, kind }
}

export const PENSION_UNCLEAR = 'unklar'

/** @pure-helper — stores a field state as text. */
export function serializePensionField(state: PensionFieldState): string | null {
  switch (state.kind) {
    case 'offen':
      return null
    case 'unklar':
      return PENSION_UNCLEAR
    case 'erfasst':
      return String(state.value)
  }
}

/** @pure-helper — reads a stored field state back. */
export function deserializePensionField(value: string | null): PensionFieldState {
  if (value === null) return { kind: 'offen' }
  if (value === PENSION_UNCLEAR) return { kind: 'unklar' }
  const rawValue = Number(value)
  if (!isValidPensionAmount(rawValue)) {
    throw new Error(`rente: stored value "${value}" is neither offen, unklar, nor a valid integer`)
  }
  return { kind: 'erfasst', value: rawValue }
}

function taxableShareSource(rentenbeginnJahr: number, percent: number): string {
  return `§ 22 Nr. 1 Satz 3 Buchst. a Doppelbuchst. aa EStG — Besteuerungsanteil bei Rentenbeginn ${rentenbeginnJahr}: ${percent} %`
}

function incomeShareSource(alter: number, percent: number): string {
  return `§ 22 Nr. 1 Satz 3 Buchst. a Doppelbuchst. bb EStG — Ertragsanteil bei Rentenbeginn mit ${alter} Jahren: ${percent} %`
}

/** @pure-helper — maps the entered annual amount to a line item of the completeness calculation. */
export function pensionInCents(pension: PensionData<Cents>, taxYear?: number): (Item & { amount: Cents }) | null {
  if (pension.kind === null || pension.jahresbetrag.kind !== 'erfasst') return null
  const jahresbetrag = pension.jahresbetrag.value

  if (usedTaxableShare(pension.kind)) {
    if (pension.rentenbeginnJahr.kind !== 'erfasst') return null
    const percent = taxableSharePercent(pension.rentenbeginnJahr.value)
    if (percent === null) return null
    if (taxYear !== undefined && taxYear < pension.rentenbeginnJahr.value) return null
    if (taxYear !== undefined && taxYear > pension.rentenbeginnJahr.value + 1) {
      // § 22 Nr. 1 Satz 3 a aa EStG. Regular increases leave the fixed allowance unchanged.
      const fixed = pension.rentenfreibetrag
      if (fixed?.kind !== 'erfasst' || !isValidPensionAmount(fixed.value) || fixed.value % WHOLE_EURO !== 0 || fixed.value > jahresbetrag) return null
      return {
        id: 'rente',
        incomeType: 'Rente',
        amount: asCents(jahresbetrag - fixed.value),
        source: { kind: 'regel', rule: '§ 22 EStG — Jahresbetrag abzüglich festem Rentenfreibetrag' },
      }
    }
    return {
      id: 'rente',
      incomeType: 'Rente',
      amount: percentOfCents(jahresbetrag, percent, WHOLE_EURO),
      source: { kind: 'regel', rule: taxableShareSource(pension.rentenbeginnJahr.value, percent) },
    }
  }

  if (pension.alterBeiRentenbeginn.kind !== 'erfasst') return null
  const percentValue = incomePortionPercent(pension.alterBeiRentenbeginn.value)
  if (percentValue === null) return null
  return {
    id: 'rente',
    incomeType: 'Rente',
    amount: percentOfCents(jahresbetrag, percentValue, WHOLE_EURO),
    source: { kind: 'regel', rule: incomeShareSource(pension.alterBeiRentenbeginn.value, percentValue) },
  }
}

/** @pure-helper Project a mobile pension entry into the canonical line and format its result. */
export function pensionAsCoreLineItem(pension: PensionData, taxYear?: number): Item | null {
  if (pension.rentenfreibetrag?.kind === 'erfasst' && !isValidPensionAmount(pension.rentenfreibetrag.value)) return null
  const count = (state: PensionFieldState | undefined): PensionFieldState<Cents> =>
    state?.kind === 'erfasst' ? { kind: 'erfasst', value: centsFromEuro(state.value) } : state ?? { kind: 'offen' }
  const line = pensionInCents({ ...pension, jahresbetrag: count(pension.jahresbetrag), rentenfreibetrag: count(pension.rentenfreibetrag) }, taxYear)
  return line === null ? null : { ...line, amount: euroFromCents(line.amount) }
}

/** @pure-helper — completeness status of the pension mask (what is entered, what is open). */
export function pensionStatus(pension: PensionData, gated: readonly IncomeType[], taxYear?: number): CalculationStatus {
  const coreItems = pensionAsCoreLineItem(pension, taxYear)
  const items: Item[] = coreItems === null ? [] : [coreItems]
  const openItems = coreItems === null ? 1 : 0
  return calculate({ items, openItems, conflicts: [], gated })
}

/**
 * The Rentenfreibetrag (§ 22 Nr. 1 Satz 3 Buchst. a Doppelbuchst. aa Satz 4–5 EStG): the part of the
 * pension of the first full year after the start that is not taxable. It stays the same euro amount for
 * the rest of the pension; raises later on are fully taxable. Null for an amount the app cannot use.
 */
export function pensionAllowance(firstFullYearAmount: number, taxableSharePercentAtStart: number): number | null {
  if (!Number.isFinite(firstFullYearAmount) || firstFullYearAmount < 0) return null
  if (!Number.isFinite(taxableSharePercentAtStart) || taxableSharePercentAtStart < 0 || taxableSharePercentAtStart > FULL_PERCENT) return null
  return euroFromCents(percentOfCents(centsFromEuro(firstFullYearAmount), FULL_PERCENT - taxableSharePercentAtStart, WHOLE_EURO))
}

/**
 * The kind whose December payment tells the whole year: the own statutory pension, which moves with the Rentenwert
 * alone (§ 64, § 68 SGB VI). Not a survivors' pension: the survivor's own income is set against it anew every 1 July
 * (§ 97 SGB VI, § 18b Abs. 1 SGB IV), and in the Sterbevierteljahr it is paid at the deceased's full pension
 * (§ 67 Nr. 5 and 6, § 97 Abs. 1 Satz 2 SGB VI), so December says nothing about the months before.
 */
const FOLLOWS_PENSION_VALUE: ReadonlySet<PensionType> = new Set<PensionType>(['GesetzlicheRente'])
const JULY = 7
const DECEMBER = 12

export interface StatutoryPensionInput {
  readonly year: number
  readonly kind: PensionType
  /** Gross monthly pension in December, before the health and care contributions are taken off. */
  readonly decemberMonthlyEur: number
  /** First month paid in the year (1 = January; later when the pension began during the year). */
  readonly firstMonth: number
}

/**
 * The year's gross pension from the December payment: the statutory pension is Entgeltpunkte times the Rentenwert
 * (§ 64 SGB VI), which changes on 1 July (§ 65, § 68 SGB VI), so the months before July are the December amount at the
 * Rentenwert of the year before, each rounded to the cent like the payment. Null for a kind that does not follow the
 * Rentenwert or a year without both Rentenwerte. Whole euros, rounded half up.
 */
export function annualStatutoryPension(input: StatutoryPensionInput): number | null {
  if (!FOLLOWS_PENSION_VALUE.has(input.kind)) return null
  if (!Number.isInteger(input.firstMonth) || input.firstMonth < 1 || input.firstMonth > DECEMBER) return null
  if (!Number.isFinite(input.decemberMonthlyEur) || input.decemberMonthlyEur <= 0) return null
  const before = PENSION_VALUE_FROM_JULY[input.year - 1]
  const after = PENSION_VALUE_FROM_JULY[input.year]
  if (before === undefined || after === undefined) return null
  const december = centsFromEuro(input.decemberMonthlyEur)
  const firstHalf = Math.round((december * centsFromEuro(before)) / centsFromEuro(after))
  let total = 0
  for (let month = input.firstMonth; month <= DECEMBER; month++) total += month < JULY ? firstHalf : december
  return euroFromCents(roundHalfUp(total as Cents, WHOLE_EURO))
}
