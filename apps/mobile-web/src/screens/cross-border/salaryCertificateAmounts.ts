import { rappenFromChf, sumChfAmounts, SALARY_CERTIFICATE_SIGNED_FIELD, isValidSalaryCertificateAmount } from '@steuereule/core'
import type { ChSalaryCertificateResponseDto } from '@steuereule/api-client'
import { moneyInputText, parseSignedGermanAmount } from '../shared/germanNumber'

/** Ziffern 1–7 of the Swiss Lohnausweis sum up to Ziffer 8 (Bruttolohn total / AHV). */
export const GROSS_COMPONENT_IDS = [
  'lohn',
  'gehaltsnebenleistungen',
  'unregelmaessige-leistungen',
  'kapitalleistungen',
  'beteiligungsrechte',
  'sitzungsgelder',
  'andere-leistungen',
] as const

/** CHF including rappen of one Lohnausweis Ziffer; only Ziffer 7 may be negative (ADR-0093). Empty or unreadable is null. */
export function salaryAmountFrom(text: string, fieldId: string): number | null {
  const value = parseSignedGermanAmount(text)
  if (value === null) return null
  return isValidSalaryCertificateAmount(value, fieldId === SALARY_CERTIFICATE_SIGNED_FIELD ? SALARY_CERTIFICATE_SIGNED_FIELD : undefined) ? value : null
}

/** The sum of the drafted Ziffern 1–7, skipping empty, unreadable and zero ones. */
export function grossComponentSum(drafts: Readonly<Record<string, string>>): number {
  const grossComponentValues = GROSS_COMPONENT_IDS.map((id) => salaryAmountFrom(drafts[id] ?? '', id)).filter(
    (v): v is number => v !== null && v !== 0,
  )
  return sumChfAmounts(...grossComponentValues)
}

/** Ziffern 2–7: an edit to one of them updates the Ziffer 8 sum unless it was typed by hand. */
export function isAdditionalGrossComponent(fieldId: string): boolean {
  return fieldId !== 'lohn' && (GROSS_COMPONENT_IDS as readonly string[]).includes(fieldId)
}

export function salaryInputText(amount: number): string {
  return Number.isInteger(amount) ? String(amount) : moneyInputText(rappenFromChf(amount))
}

/** A Ziffer as text for its input; empty while it is open. */
export function valueFromResponse(salaryCertificate: ChSalaryCertificateResponseDto, id: string): string {
  const field = salaryCertificate.fields.find((x) => x.id === id)
  return field?.kind === 'erfasst' && field.value !== undefined ? salaryInputText(field.value) : ''
}

/** A Ziffer of the Lohnausweis as recorded, or null while it is open. */
export function wageFieldValue(salaryCertificate: ChSalaryCertificateResponseDto, id: string): number | null {
  const field = salaryCertificate.fields.find((f) => f.id === id)
  return field?.kind === 'erfasst' && field.value !== undefined ? field.value : null
}

/** Ziffer 11 (Nettolohn) is Ziffer 8 less Ziffer 9 and Ziffer 10 on every Lohnausweis. */
export const NET_WAGE_INPUT_IDS = ['bruttolohn-total', 'ahv-beitraege', 'berufliche-vorsorge'] as const

/** Ziffer 11 from the drafted Ziffern 8, 9 and 10, or null while one of them is open or unreadable. */
export function netWageFrom(drafts: Readonly<Record<string, string>>): number | null {
  const [gross, social, pension] = NET_WAGE_INPUT_IDS.map((id) => salaryAmountFrom(drafts[id] ?? '', id))
  if (gross === null || gross === undefined || social === null || social === undefined || pension === null || pension === undefined) return null
  const net = sumChfAmounts(gross, -social, -pension)
  return net >= 0 ? net : null
}

/** Whether an edit to the field moves Ziffer 11: Ziffern 8, 9 and 10, and the Ziffern 1–7 that make up Ziffer 8. */
export function movesNetWage(fieldId: string): boolean {
  return (NET_WAGE_INPUT_IDS as readonly string[]).includes(fieldId) || isAdditionalGrossComponent(fieldId)
}
