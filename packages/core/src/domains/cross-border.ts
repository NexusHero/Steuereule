import { asCents, convertRappen, minorAmount, roundHalfUp, WHOLE_EURO, type Cents, type Rappen } from '../common/cents'
import { SWISS_RETURN_RULE } from '../math/tax-parameters'
import type { IncomeType } from './income-types'
import { calculate, type CalculationStatus, type Item } from './calculation'
import { chfToEur, type ExchangeRate } from './exchange-rate'
import { CH_RESIDENCE_VALUES, type ChResidence } from './answers'

export { CH_RESIDENCE_VALUES as CH_WOHNSITZ_VALUES }
export type { ChResidence as ChWohnsitz }

export const CROSS_BORDER_NON_RETURN_DAYS = 60

export type CrossBorderStatus = 'echter-grenzgaenger' | 'kein-grenzgaenger'

export function crossBorderStatus(residence: ChResidence, nonReturnDays: number): CrossBorderStatus {
  if (!Number.isInteger(nonReturnDays) || nonReturnDays < 0) {
    throw new RangeError('nichtrueckkehrtage must be a non-negative integer')
  }
  if (residence === 'Schweiz') return 'kein-grenzgaenger'
  return nonReturnDays > CROSS_BORDER_NON_RETURN_DAYS ? 'kein-grenzgaenger' : 'echter-grenzgaenger'
}

// Art. 15a DBA-CH and final protocol. For part-time or partial years use the
// individual limit established from the employment period and weekly schedule.
export interface SwissReturnFacts {
  readonly year: number
  readonly agreedDays?: number | null
  readonly roundTrips?: number | null
  readonly nonReturnLimit?: number | null
}

/** Art. 15a DBA-Schweiz, Vorrang nach § 2 AO. */
export function swissTreatyStatus(residence: ChResidence, days: number, facts: SwissReturnFacts): CrossBorderStatus | null {
  const ordinary = crossBorderStatus(residence, days)
  if (ordinary === 'kein-grenzgaenger') return ordinary
  const { agreedDays, roundTrips, nonReturnLimit } = facts
  if (nonReturnLimit != null) {
    if (!Number.isInteger(nonReturnLimit) || nonReturnLimit < 0 || nonReturnLimit > CROSS_BORDER_NON_RETURN_DAYS) return null
    if (days > nonReturnLimit) return 'kein-grenzgaenger'
  }
  if (facts.year < SWISS_RETURN_RULE.from) return ordinary
  if (nonReturnLimit == null || agreedDays == null || roundTrips == null) return null
  if (!Number.isInteger(agreedDays) || agreedDays <= 0 || !Number.isInteger(roundTrips) || roundTrips < 0 || roundTrips > agreedDays) return null
  return roundTrips / agreedDays >= SWISS_RETURN_RULE.minimumShare ? ordinary : 'kein-grenzgaenger'
}

export type SalaryCertificateFieldId =
  | 'lohn'
  | 'gehaltsnebenleistungen'
  | 'unregelmaessige-leistungen'
  | 'kapitalleistungen'
  | 'beteiligungsrechte'
  | 'sitzungsgelder'
  | 'andere-leistungen'
  | 'bruttolohn-total'
  | 'ahv-beitraege'
  | 'berufliche-vorsorge'
  | 'nettolohn'
  | 'quellensteuer'
  | 'spesen'
  | 'weitere-nebenleistungen'
  | 'bemerkungen'

export interface SalaryCertificateField {
  readonly digit: string
  readonly id: SalaryCertificateFieldId
  readonly kind: 'chf-betrag' | 'freitext'
  readonly itemsRelevant: boolean
}

export const SALARY_CERTIFICATE_FIELDS: readonly SalaryCertificateField[] = [
  { digit: '1', id: 'lohn', kind: 'chf-betrag', itemsRelevant: false },
  { digit: '2', id: 'gehaltsnebenleistungen', kind: 'chf-betrag', itemsRelevant: false },
  { digit: '3', id: 'unregelmaessige-leistungen', kind: 'chf-betrag', itemsRelevant: false },
  { digit: '4', id: 'kapitalleistungen', kind: 'chf-betrag', itemsRelevant: false },
  { digit: '5', id: 'beteiligungsrechte', kind: 'chf-betrag', itemsRelevant: false },
  { digit: '6', id: 'sitzungsgelder', kind: 'chf-betrag', itemsRelevant: false },
  { digit: '7', id: 'andere-leistungen', kind: 'chf-betrag', itemsRelevant: false },
  { digit: '8', id: 'bruttolohn-total', kind: 'chf-betrag', itemsRelevant: true },
  { digit: '9', id: 'ahv-beitraege', kind: 'chf-betrag', itemsRelevant: false },
  { digit: '10', id: 'berufliche-vorsorge', kind: 'chf-betrag', itemsRelevant: true },
  { digit: '11', id: 'nettolohn', kind: 'chf-betrag', itemsRelevant: false },
  { digit: '12', id: 'quellensteuer', kind: 'chf-betrag', itemsRelevant: true },
  { digit: '13', id: 'spesen', kind: 'chf-betrag', itemsRelevant: false },
  { digit: '14', id: 'weitere-nebenleistungen', kind: 'chf-betrag', itemsRelevant: false },
  { digit: '15', id: 'bemerkungen', kind: 'freitext', itemsRelevant: false },
]

export type SalaryCertificateValues<Amount extends number = number> = Partial<Record<SalaryCertificateFieldId, Amount>>

export type SalaryCertificateAmountFieldId = Exclude<SalaryCertificateFieldId, 'bemerkungen'>

export const SALARY_CERTIFICATE_AMOUNT_FIELDS: readonly SalaryCertificateAmountFieldId[] = SALARY_CERTIFICATE_FIELDS.filter(
  (field) => field.kind === 'chf-betrag',
).map((field) => field.id) as readonly SalaryCertificateAmountFieldId[]

/** Ziffer 7 („andere Leistungen“) may be a correction, so it is the one amount that can be negative (ADR-0093). */
export const SALARY_CERTIFICATE_SIGNED_FIELD: SalaryCertificateAmountFieldId = 'andere-leistungen'

export function openSalaryCertificateFields(values: SalaryCertificateValues, status: CrossBorderStatus): readonly SalaryCertificateFieldId[] {
  const required = new Set<SalaryCertificateFieldId>(['bruttolohn-total', 'berufliche-vorsorge'])
  if (status === 'echter-grenzgaenger') required.add('quellensteuer')
  return SALARY_CERTIFICATE_FIELDS.filter((field) => required.has(field.id) && values[field.id] === undefined).map((field) => field.id)
}

export type ChItemKind =
  | 'Bruttolohn'
  | 'Quellensteuer'
  | 'Pensionskasse'
  | 'AHV'
  | 'Saeule3a'
  | 'Krankenkasse'
  | 'Familienzulage'

/** A CH line item with full provenance: Lohnausweis-Ziffer times exchange rate. */
export interface ChItem<Franc extends number = number, Euro extends number = number> {
  readonly id: string
  readonly kind: ChItemKind
  readonly digit?: string
  readonly amountChf: Franc
  readonly exchangeRate: ExchangeRate
  readonly amountEur: Euro
}

function fieldToItemKind(field: SalaryCertificateFieldId): ChItemKind {
  switch (field) {
    case 'bruttolohn-total':
      return 'Bruttolohn'
    case 'quellensteuer':
      return 'Quellensteuer'
    case 'berufliche-vorsorge':
      return 'Pensionskasse'
    case 'ahv-beitraege':
      return 'AHV'
    default:
      throw new RangeError(`Lohnausweis field "${field}" has no ChPosten mapping`)
  }
}

function makeChItem(id: string, kind: ChItemKind, amountChf: number, exchangeRate: ExchangeRate, digit?: string): ChItem {
  return { id, kind, amountChf, exchangeRate, amountEur: chfToEur(amountChf, exchangeRate.rate), ...(digit !== undefined ? { digit } : {}) }
}

function certificateItems<Amount extends number, Euro extends number>(
  values: SalaryCertificateValues<Amount>, exchangeRate: ExchangeRate,
  create: (id: string, kind: ChItemKind, value: Amount, rate: ExchangeRate, digit?: string) => ChItem<Amount, Euro>,
): ChItem<Amount, Euro>[] {
  const items: ChItem<Amount, Euro>[] = []
  for (const field of SALARY_CERTIFICATE_FIELDS) {
    if (!field.itemsRelevant || field.kind !== 'chf-betrag') continue
    const amountChf = values[field.id]
    if (amountChf === undefined) continue
    items.push(create(`ch-lohnausweis-${field.id}`, fieldToItemKind(field.id), amountChf, exchangeRate, field.digit))
  }
  return items
}

export function chItemsFromSalaryCertificate(values: SalaryCertificateValues, exchangeRate: ExchangeRate): readonly ChItem[] {
  return certificateItems(values, exchangeRate, makeChItem)
}

export function pillar3aDeduction(paidInChf: number, exchangeRate: ExchangeRate): ChItem {
  return makeChItem('ch-saeule-3a', 'Saeule3a', paidInChf, exchangeRate)
}

export function healthInsurerDeduction(contributionChf: number, exchangeRate: ExchangeRate): ChItem {
  return makeChItem('ch-krankenkasse', 'Krankenkasse', contributionChf, exchangeRate)
}

export function offsetAllowances(chAllowancesEur: number, deChildBenefitEur: number): number {
  if (!Number.isFinite(chAllowancesEur) || chAllowancesEur < 0) throw new RangeError('chZulagenEur must be a non-negative finite number')
  if (!Number.isFinite(deChildBenefitEur) || deChildBenefitEur < 0) {
    throw new RangeError('deKindergeldEur must be a non-negative finite number')
  }
  return Math.round((chAllowancesEur - deChildBenefitEur) * 100) / 100
}

export function grossWageAsCoreItem(items: ChItem): Item | null {
  if (items.kind !== 'Bruttolohn') return null
  return chItemsAsCoreItems(items)
}

export function chItemsAsCoreItems(items: ChItem): Item | null {
  return toCalculationItem(items, Math.round(items.amountEur))
}

function toCalculationItem(items: ChItem, amount: number): Item | null {
  let role: Item['role']
  let source: Item['source']
  switch (items.kind) {
    case 'Bruttolohn':
      role = 'einnahme'
      source = { kind: 'beleg', receiptId: 'lohnausweis' }
      break
    case 'Pensionskasse':
      role = 'vorsorgeaufwand'
      source = { kind: 'beleg', receiptId: 'lohnausweis' }
      break
    case 'Quellensteuer':
      role = 'anrechnung'
      source = { kind: 'beleg', receiptId: 'lohnausweis' }
      break
    case 'Saeule3a':
    case 'Krankenkasse':
      role = 'vorsorgeaufwand'
      source = { kind: 'eingabe' }
      break
    case 'AHV':
    case 'Familienzulage':
      return null
  }
  return {
    id: items.id,
    incomeType: 'Grenzgänger',
    role,
    amount,
    source,
  }
}

/** The CH line items to fold, plus the honest open/gated facts that may block a determined result. */
export interface CrossBorderCalculationInput {
  readonly salaryCertificate: SalaryCertificateValues
  readonly saeule3aChf?: number
  readonly krankenkasseChf?: number
  readonly status: CrossBorderStatus
  readonly exchangeRate: ExchangeRate
  readonly gated: readonly IncomeType[]
}

export function crossBorderChItems(input: {
  readonly salaryCertificate: SalaryCertificateValues
  readonly saeule3aChf?: number
  readonly krankenkasseChf?: number
  readonly exchangeRate: ExchangeRate
}): readonly ChItem[] {
  const items: ChItem[] = [...chItemsFromSalaryCertificate(input.salaryCertificate, input.exchangeRate)]
  if (input.saeule3aChf !== undefined) items.push(pillar3aDeduction(input.saeule3aChf, input.exchangeRate))
  if (input.krankenkasseChf !== undefined) items.push(healthInsurerDeduction(input.krankenkasseChf, input.exchangeRate))
  return items
}

export function crossBorderFold(input: CrossBorderCalculationInput): CalculationStatus {
  const coreItems = crossBorderChItems(input)
    .map(chItemsAsCoreItems)
    .filter((p): p is Item => p !== null)
  const openItems = openSalaryCertificateFields(input.salaryCertificate, input.status).length
  return calculate({ items: coreItems, openItems, conflicts: [], gated: input.gated })
}

export type MinorChItem = ChItem<Rappen, Cents>

function createMinorItem(id: string, kind: ChItemKind, amountChf: Rappen, exchangeRate: ExchangeRate, digit?: string): MinorChItem {
  const amountEur = convertRappen(amountChf, exchangeRate.rate)
  return { id, kind, amountChf, amountEur, exchangeRate, ...(digit === undefined ? {} : { digit }) }
}

/** @pure-helper Build the line items once. Keep the existing whole-euro summary per line (ADR-0036) in cent units. */
export function crossBorderInRappen(input: {
  salaryCertificate: SalaryCertificateValues<Rappen>
  exchangeRate: ExchangeRate
  saeule3aChf?: Rappen
  krankenkasseChf?: Rappen
  status: CrossBorderStatus
  gated: readonly IncomeType[]
}) {
  const { exchangeRate, salaryCertificate, status, gated } = input
  const items = certificateItems(salaryCertificate, exchangeRate, createMinorItem)
  if (input.saeule3aChf !== undefined) items.push(createMinorItem('ch-saeule-3a', 'Saeule3a', input.saeule3aChf, exchangeRate))
  if (input.krankenkasseChf !== undefined) items.push(createMinorItem('ch-krankenkasse', 'Krankenkasse', input.krankenkasseChf, exchangeRate))
  const lines = items.map(item => toCalculationItem(item, roundHalfUp(item.amountEur, WHOLE_EURO)))
  const openItems = openSalaryCertificateFields(salaryCertificate, status).length
  const summary = calculate({ items: lines.filter((item): item is Item => item !== null), openItems, conflicts: [], gated })
  return {
    items: items.map((item, index) => ({ ...item, role: lines[index]?.role ?? 'einnahme' })),
    summary: { ...summary, einnahmen: asCents(summary.einnahmen), vorsorgeaufwand: asCents(summary.vorsorgeaufwand), anrechnung: asCents(summary.anrechnung) },
  }
}

export const SALARY_CERTIFICATE_UNCLEAR = 'unklar'

/** An amount in francs with at most two places on the Lohnausweis; only Ziffer 7 (`field` given as such) may be below zero. */
export function isValidSalaryCertificateAmount(value: number, field?: SalaryCertificateFieldId): boolean {
  if (value < 0 && field !== SALARY_CERTIFICATE_SIGNED_FIELD) return false
  try {
    minorAmount(value)
    return true
  } catch {
    return false
  }
}

export function serializeSalaryCertificateField(value: number | null | typeof SALARY_CERTIFICATE_UNCLEAR, field?: SalaryCertificateFieldId): string | null {
  if (value === null) return null
  if (value === SALARY_CERTIFICATE_UNCLEAR) return SALARY_CERTIFICATE_UNCLEAR
  if (!isValidSalaryCertificateAmount(value, field)) {
    throw new RangeError(`lohnausweis: invalid amount in francs`)
  }
  return String(value)
}

export function deserializeSalaryCertificateField(value: string | null, field?: SalaryCertificateFieldId): number | null | typeof SALARY_CERTIFICATE_UNCLEAR {
  if (value === null) return null
  if (value === SALARY_CERTIFICATE_UNCLEAR) return SALARY_CERTIFICATE_UNCLEAR
  const rawValue = Number(value)
  if (!isValidSalaryCertificateAmount(rawValue, field)) {
    throw new Error(`lohnausweis: stored value "${value}" is neither offen, unklar, nor a valid amount`)
  }
  return rawValue
}
