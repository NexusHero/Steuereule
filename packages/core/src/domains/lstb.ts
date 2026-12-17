import { asCents, euroFromCents, majorText, type Cents, sumEuroAmounts, minorAmount } from '../common/cents'
export type WageTaxCertificateFieldId = 'bruttoarbeitslohn' | 'lohnsteuer' | 'sozialversicherung'
export type WageTaxCertificateFieldState<Amount extends number = number> =
  | { readonly kind: 'erfasst'; readonly value: Amount }
  | { readonly kind: 'offen' }
  | { readonly kind: 'unklar' }

export interface WageTaxCertificateData<Amount extends number = number> {
  readonly bruttoarbeitslohn: WageTaxCertificateFieldState<Amount>
  readonly lohnsteuer: WageTaxCertificateFieldState<Amount>
  readonly sozialversicherung: WageTaxCertificateFieldState<Amount>
}

export const EMPTY_WAGE_TAX_CERTIFICATE: WageTaxCertificateData = {
  bruttoarbeitslohn: { kind: 'offen' },
  lohnsteuer: { kind: 'offen' },
  sozialversicherung: { kind: 'offen' },
}

export function isValidAmount(value: number): boolean {
  return Number.isFinite(value) && Number.isInteger(value) && value >= 0
}

/** @pure-helper Reject sub-cent values and unsafe integers before arithmetic or encryption. */
export function validCertificateAmount(value: number): boolean {
  if (!Number.isFinite(value) || value < 0) return false
  try {
    minorAmount(value)
    return true
  } catch {
    return false
  }
}

export function setWageTaxCertificateField(
  data: WageTaxCertificateData,
  field: WageTaxCertificateFieldId,
  state: WageTaxCertificateFieldState,
): WageTaxCertificateData {
  if (state.kind === 'erfasst' && !validCertificateAmount(state.value)) {
    throw new RangeError(`lstb: "${field}" invalid non-negative amount or precision`)
  }
  return { ...data, [field]: state }
}

export type WageTaxCertificateConflict<Amount extends number = number> =
  | { readonly kind: 'lohnsteuer-uebersteigt-brutto'; readonly lohnsteuer: Amount; readonly bruttoarbeitslohn: Amount }
  | {
      readonly kind: 'sozialversicherung-uebersteigt-brutto'
      readonly sozialversicherung: Amount
      readonly bruttoarbeitslohn: Amount
    }
export type WageTaxCertificateStatus<Amount extends number = number> =
  | { readonly kind: 'unvollstaendig'; readonly open: readonly WageTaxCertificateFieldId[]; readonly unclear: readonly WageTaxCertificateFieldId[] }
  | { readonly kind: 'widerspruch'; readonly conflicts: readonly WageTaxCertificateConflict<Amount>[] }
  | {
      readonly kind: 'vollstaendig'
      readonly bruttoarbeitslohn: Amount
      readonly lohnsteuer: Amount
      readonly sozialversicherung: Amount
    }
/**
 * Optional LStB lines next to the three required fields: church tax (Zeilen 6 und 7, ADR-0063) and the
 * tax-free employer subsidies to health and care insurance (Zeile 24 a–c, ADR-0090). Euros with cents.
 */
export const LSTB_OPTIONAL_LINES = ['kirchensteuer', 'kirchensteuerEhegatte', 'zuschuesseKvPv'] as const
export type LstbOptionalLine = (typeof LSTB_OPTIONAL_LINES)[number]

/**
 * The insurance block of the LStB, line by line (ADR-0093): the employer's and the employee's pension
 * contribution (Zeilen 22, 23), the employee's health, care and unemployment insurance (Zeilen 25–27)
 * and the care part of the tax-free employer subsidy (Zeile 24c). Euros with cents; the app adds, nobody else.
 */
export const LSTB_SOCIAL_LINES = ['rvArbeitnehmer', 'rvArbeitgeber', 'kvArbeitnehmer', 'pvArbeitnehmer', 'avArbeitnehmer', 'zuschussPv'] as const
export type LstbSocialLine = (typeof LSTB_SOCIAL_LINES)[number]

/** The lines whose sum is the employee's social security (`sozialversicherung`). */
export const LSTB_EMPLOYEE_SOCIAL_LINES = ['rvArbeitnehmer', 'kvArbeitnehmer', 'pvArbeitnehmer', 'avArbeitnehmer'] as const

/** Zeile 5, the withheld Solidaritätszuschlag: euros with cents, stored as a decimal string. */
export const LSTB_SOLI_LINE = 'solidaritaetszuschlag'

export type LstbLineValues = Readonly<Partial<Record<LstbSocialLine | 'zuschuesseKvPv', number | null | undefined>>>

/** The employee's social security as the sum of Zeilen 23, 25, 26 and 27; null until all four are recorded. */
export function lstbSocialSecurityFromLines(lines: LstbLineValues): number | null {
  const values: number[] = []
  for (const line of LSTB_EMPLOYEE_SOCIAL_LINES) {
    const value = lines[line]
    if (value === null || value === undefined) return null
    values.push(value)
  }
  return sumEuroAmounts(...values)
}

/**
 * Zeile 24 has to be answered (an amount or an explicit 0) once Zeile 25 or 26 carries a contribution:
 * for a voluntarily insured employee those lines hold the whole contribution and Zeile 24 the employer's
 * tax-free part, which is not deductible (§ 10 Abs. 2 Satz 1 Nr. 1 EStG).
 */
export function lstbSubsidyQuestionOpen(lines: LstbLineValues): boolean {
  const filled = (value: number | null | undefined): boolean => value !== null && value !== undefined && value > 0
  return (filled(lines.kvArbeitnehmer) || filled(lines.pvArbeitnehmer)) && (lines.zuschuesseKvPv === null || lines.zuschuesseKvPv === undefined)
}

/**
 * The health part of Zeile 24 (24a for a statutory, 24b for a private insurance; an employee has one of
 * them): the whole of Zeile 24 less its care part 24c. Null while Zeile 24 is not answered. The tax-free
 * employer subsidies of § 3 Nr. 62 EStG, kept apart from the contributions by § 10 Abs. 2 Satz 1 Nr. 1 EStG.
 */
export function lstbSubsidyHealthPart(lines: LstbLineValues): number | null {
  const total = lines.zuschuesseKvPv
  if (total === null || total === undefined) return null
  return Math.max(0, sumEuroAmounts(total, -(lines.zuschussPv ?? 0)))
}

/**
 * Zeile 24 a–c as the app keeps it (§ 3 Nr. 62 EStG subsidies): the health part plus the care part 24c;
 * null while the health part is open.
 */
export function lstbSubsidyTotal(healthPart: number | null, carePart: number | null | undefined): number | null {
  return healthPart === null ? null : sumEuroAmounts(healthPart, carePart ?? 0)
}

/** The code the estimate and the checklist name the open Zeile 24 by. */
export const LSTB_SUBSIDY_OPEN = 'zuschuesseKvPv'

export const WAGE_TAX_CERTIFICATE_FIELDS: readonly WageTaxCertificateFieldId[] = [
  'bruttoarbeitslohn',
  'lohnsteuer',
  'sozialversicherung',
]

function conflicts<Amount extends number>(data: WageTaxCertificateData<Amount>): readonly WageTaxCertificateConflict<Amount>[] {
  const gross = (data.bruttoarbeitslohn as { kind: 'erfasst'; value: Amount }).value
  const lohnsteuer = (data.lohnsteuer as { kind: 'erfasst'; value: Amount }).value
  const sozialversicherung = (data.sozialversicherung as { kind: 'erfasst'; value: Amount }).value

  const result: WageTaxCertificateConflict<Amount>[] = []
  if (lohnsteuer > gross) {
    result.push({ kind: 'lohnsteuer-uebersteigt-brutto', lohnsteuer, bruttoarbeitslohn: gross })
  }
  if (sozialversicherung > gross) {
    result.push({ kind: 'sozialversicherung-uebersteigt-brutto', sozialversicherung, bruttoarbeitslohn: gross })
  }
  return result
}

export function wageTaxCertificateStatus<Amount extends number>(data: WageTaxCertificateData<Amount>): WageTaxCertificateStatus<Amount> {
  const open: WageTaxCertificateFieldId[] = []
  const unclear: WageTaxCertificateFieldId[] = []
  let allRecorded = true

  for (const field of WAGE_TAX_CERTIFICATE_FIELDS) {
    const state = data[field]
    if (state.kind === 'offen') {
      allRecorded = false
      open.push(field)
    } else if (state.kind === 'unklar') {
      allRecorded = false
      unclear.push(field)
    }
  }

  if (!allRecorded) return { kind: 'unvollstaendig', open, unclear }

  const gross = (data.bruttoarbeitslohn as { kind: 'erfasst'; value: Amount }).value
  const lohnsteuer = (data.lohnsteuer as { kind: 'erfasst'; value: Amount }).value
  const sozialversicherung = (data.sozialversicherung as { kind: 'erfasst'; value: Amount }).value
  const conflictsShort = conflicts(data)
  if (conflictsShort.length > 0) return { kind: 'widerspruch', conflicts: conflictsShort }

  return { kind: 'vollstaendig', bruttoarbeitslohn: gross, lohnsteuer, sozialversicherung }
}

export const WAGE_TAX_CERTIFICATE_UNCLEAR = 'unklar'

export function serializeWageTaxCertificateField(state: WageTaxCertificateFieldState): string | null {
  switch (state.kind) {
    case 'offen':
      return null
    case 'unklar':
      return WAGE_TAX_CERTIFICATE_UNCLEAR
    case 'erfasst':
      return String(state.value)
  }
}

export function deserializeWageTaxCertificateField(value: string | null, field: WageTaxCertificateFieldId): WageTaxCertificateFieldState {
  if (value === null) return { kind: 'offen' }
  if (value === WAGE_TAX_CERTIFICATE_UNCLEAR) return { kind: 'unklar' }
  const rawValue = Number(value)
  if (!validCertificateAmount(rawValue)) {
    throw new Error(`lstb: stored ${field} is neither offen, unklar, nor a valid amount`)
  }
  return { kind: 'erfasst', value: rawValue }
}

type StoredSocialLines = Partial<Record<keyof LstbLineValues, string | null | undefined>>

/** @pure-helper Parse optional certificate cells without losing cents from the original statement. */
export function wageEuros(value: string | null | undefined): number | null {
  if (value == null || value.length > 32 || !/^\d+(?:\.\d{1,2})?$/.test(value)) return null
  const amount = Number(value)
  return validCertificateAmount(amount) ? amount : null
}

/** @pure-helper Decode stored Zeilen 22–27, 24c and 24 as numbers; anything unreadable counts as not entered. */
export function lstbLineValuesFrom(record: StoredSocialLines | null): LstbLineValues {
  return {
    ...Object.fromEntries(LSTB_SOCIAL_LINES.map((line) => [line, wageEuros(record?.[line])])),
    zuschuesseKvPv: wageEuros(record?.zuschuesseKvPv),
  }
}

/** @pure-helper Restore the three certificate fields using their individual codecs. */
export function wageTaxCertificateDataFrom(record: StoredSocialLines & Record<WageTaxCertificateFieldId, string | null> | null): WageTaxCertificateData {
  if (record === null) return EMPTY_WAGE_TAX_CERTIFICATE
  return {
    bruttoarbeitslohn: deserializeWageTaxCertificateField(record.bruttoarbeitslohn, 'bruttoarbeitslohn'),
    lohnsteuer: deserializeWageTaxCertificateField(record.lohnsteuer, 'lohnsteuer'),
    // Zeile 25 or 26 filled without an answer to Zeile 24: the social security is not complete yet,
    // whatever sum is stored (ADR-0093). The mask, the estimate and the owl's checklist all read this.
    sozialversicherung: lstbSubsidyQuestionOpen(lstbLineValuesFrom(record)) ? { kind: 'offen' } : deserializeWageTaxCertificateField(record.sozialversicherung, 'sozialversicherung'),
  }
}

/** Canonical certificate lines, including zero and explicit unreadable primary fields. */
export type WageCell = Cents | 'unklar' | null
export type WageLines = Partial<Record<LstbSocialLine | 'zuschuesseKvPv', Cents | null>>

/** @pure-helper Preserve the exact recorded count or its open or unclear state. */
export function wageCell(state: WageTaxCertificateFieldState<Cents>): WageCell {
  if (state.kind === 'erfasst') return state.value
  return state.kind === 'unklar' ? 'unklar' : null
}

/** @pure-helper Reconstruct the certificate from its stored cent counts. */
export function certificateInCents(record: (Record<WageTaxCertificateFieldId, WageCell> & WageLines) | null): WageTaxCertificateData<Cents> {
  const field = (value: WageCell | undefined): WageTaxCertificateFieldState<Cents> => {
    if (value == null) return { kind: 'offen' }
    if (value === 'unklar') return { kind: 'unklar' }
    return { kind: 'erfasst', value: asCents(value) }
  }
  return {
    bruttoarbeitslohn: field(record?.bruttoarbeitslohn),
    lohnsteuer: field(record?.lohnsteuer),
    sozialversicherung: field(record && !lstbSubsidyQuestionOpen(record) ? record.sozialversicherung : null),
  }
}

/** Employee contributions from lines 23, 25, 26 and 27 of the § 41b EStG certificate. */
export function socialSecurityCents(lines: WageLines): Cents | null {
  let total = 0
  for (const id of LSTB_EMPLOYEE_SOCIAL_LINES) {
    const value = lines[id]
    if (value == null) return null
    total += value
  }
  return asCents(total)
}

/** Employer subsidy under § 3 Nr. 62 EStG excluding the care subsidy in line 24c. */
export function healthSubsidyCents(lines: WageLines): Cents | null {
  if (lines.zuschuesseKvPv == null) return null
  return asCents(Math.max(0, lines.zuschuesseKvPv - (lines.zuschussPv ?? 0)))
}

/** Combine the § 3 Nr. 62 EStG subsidies for certificate line 24. */
export function totalSubsidyCents(health: Cents | null, care: Cents | null | undefined): Cents | null {
  return health === null ? null : asCents(health + (care ?? 0))
}

/** @pure-helper Compatibility with the estimate, provision and trend contracts that still use EUR. */
export function wageAmountsForEstimate(record: Parameters<typeof certificateInCents>[0]): WageTaxCertificateData {
  const values = certificateInCents(record)
  const amount = (field: WageTaxCertificateFieldState<Cents>) =>
    field.kind === 'erfasst' ? { ...field, value: euroFromCents(field.value) } : field
  return {
    bruttoarbeitslohn: amount(values.bruttoarbeitslohn),
    lohnsteuer: amount(values.lohnsteuer),
    sozialversicherung: amount(values.sozialversicherung),
  }
}

/** @pure-helper Project cent counts to the old estimate input shape. */
export function socialLinesForEstimate(record: WageLines | null): LstbLineValues {
  return Object.fromEntries([...LSTB_SOCIAL_LINES, 'zuschuesseKvPv' as const].map(key => {
    const value = record?.[key]
    return [key, value == null ? null : euroFromCents(value)]
  }))
}

/** @pure-helper Format one count for text consumers, preserving missing or unclear fields. */
export function wageText(value: WageCell | undefined): string | null {
  return typeof value === 'number' ? majorText(value) : value ?? null
}
