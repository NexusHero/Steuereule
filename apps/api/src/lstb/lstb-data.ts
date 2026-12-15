import {
  EMPTY_WAGE_TAX_CERTIFICATE,
  LSTB_SOCIAL_LINES,
  deserializeWageTaxCertificateField,
  lstbSocialSecurityFromLines,
  lstbSubsidyHealthPart,
  lstbSubsidyQuestionOpen,
  lstbSubsidyTotal,
  type LstbLineValues,
  type WageTaxCertificateData,
} from '@steuereule/core'
import type { LstbLinePatch, WageTaxCertificateRecord, WageTaxCertificateRepository } from './lstb.repository.js'

const wholeEuros = (value: string | null | undefined): number | null => (value !== null && value !== undefined && /^\d+$/.test(value) ? Number(value) : null)

/** Zeilen 22–27, 24c and 24 as numbers; anything unreadable counts as not entered. */
export function lstbLineValuesFrom(record: WageTaxCertificateRecord | null): LstbLineValues {
  return {
    ...Object.fromEntries(LSTB_SOCIAL_LINES.map((line) => [line, wholeEuros(record?.[line])])),
    zuschuesseKvPv: wholeEuros(record?.zuschuesseKvPv),
  }
}

export function wageTaxCertificateDataFrom(record: WageTaxCertificateRecord | null): WageTaxCertificateData {
  if (record === null) return EMPTY_WAGE_TAX_CERTIFICATE
  return {
    bruttoarbeitslohn: deserializeWageTaxCertificateField(record.bruttoarbeitslohn, 'bruttoarbeitslohn'),
    lohnsteuer: deserializeWageTaxCertificateField(record.lohnsteuer, 'lohnsteuer'),
    // Zeile 25 or 26 filled without an answer to Zeile 24: the social security is not complete yet,
    // whatever sum is stored (ADR-0093). The mask, the estimate and the owl's checklist all read this.
    sozialversicherung: lstbSubsidyQuestionOpen(lstbLineValuesFrom(record)) ? { kind: 'offen' } : deserializeWageTaxCertificateField(record.sozialversicherung, 'sozialversicherung'),
  }
}

/**
 * Where a write comes from decides what a stored Zeile 24 means when Zeile 24c changes.
 * - `mask`: the mask asks Zeile 24 as its health part (24a or 24b) and the app adds 24c, so the stored line is
 *   the health part plus whatever 24c was recorded; a new 24c keeps the health part.
 * - `certificate`: a reader or the owl writes the certificate's whole Zeile 24, which already holds its 24c.
 *   A new 24c moves the line by the change of a 24c recorded before; with none recorded before, the whole
 *   line already contains it and stays as written (otherwise 24c would count twice).
 */
export type LstbWriteSource = 'mask' | 'certificate'

/**
 * Writes LStB lines and keeps the sum with them: once Zeilen 23, 25, 26 and 27 are all recorded,
 * `sozialversicherung` is their sum (ADR-0093). The one write path of the mask and of the owl's drafts,
 * so nobody adds the lines by hand.
 */
export async function storeLstbLines(
  repository: WageTaxCertificateRepository,
  userId: string,
  taxYear: number,
  patch: LstbLinePatch,
  source: LstbWriteSource,
): Promise<WageTaxCertificateRecord> {
  const current = await repository.findForUserAndYear(userId, taxYear)
  const before = lstbLineValuesFrom(current)
  const merged = lstbLineValuesFrom({ userId, taxYear, bruttoarbeitslohn: null, lohnsteuer: null, sozialversicherung: null, ...current, ...patch })
  const sum = lstbSocialSecurityFromLines(merged)
  // A changed Zeile 24c moves the whole of Zeile 24; its health part (24a or 24b) stays as answered.
  const carePartKnownBefore = before.zuschussPv !== null && before.zuschussPv !== undefined
  const rederive = patch.zuschussPv !== undefined && (source === 'mask' || carePartKnownBefore)
  const total = rederive ? lstbSubsidyTotal(lstbSubsidyHealthPart(before), merged.zuschussPv) : null
  return repository.setLines(userId, taxYear, {
    ...patch,
    ...(sum !== null ? { sozialversicherung: String(sum) } : {}),
    ...(total !== null ? { zuschuesseKvPv: String(total) } : {}),
  })
}
