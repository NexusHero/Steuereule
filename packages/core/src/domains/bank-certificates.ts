import { asCents, WHOLE_EURO, type Cents } from '../common/cents'
import { CAPITAL_FIELDS, isWithheldCapitalTax, type CapitalFieldId, type DepotOwner } from './capital'

export type CertificateAmounts = Record<CapitalFieldId, Cents>
export type BankCertificate = CertificateAmounts & { name: string; inhaber: DepotOwner; receiptId?: string }
export const CERTIFICATE_LIMIT = 50
const zero = () => Object.fromEntries(CAPITAL_FIELDS.map(field => [field, asCents(0)])) as CertificateAmounts

/** @pure-helper — Match KAP's whole income euros and exact withholding cents, allocating the remainder only once. */
export function aggregateCertificates(rows: readonly BankCertificate[]) {
  const names = new Set<string>()
  const receipts = new Set<string>()
  if (rows.length > CERTIFICATE_LIMIT) return null
  const total = zero()
  const joint = zero()
  const A = zero()
  const B = zero()
  for (const row of rows) {
    const name = row.name.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase()
    if (!name || names.has(name) || !['A', 'B', 'gemeinsam'].includes(row.inhaber)) return null
    if (row.receiptId) {
      if (receipts.has(row.receiptId)) return null
      receipts.add(row.receiptId)
    }
    names.add(name)
    for (const field of CAPITAL_FIELDS) {
      const amount = row[field]
      const unit = isWithheldCapitalTax(field) ? 1 : WHOLE_EURO
      if (!Number.isSafeInteger(amount) || amount < 0 || amount % unit || !Number.isSafeInteger(total[field] + amount)) return null
      total[field] = asCents(total[field] + amount)
      if (row.inhaber === 'gemeinsam') joint[field] = asCents(joint[field] + amount)
      if (row.inhaber === 'B') B[field] = asCents(B[field] + amount)
    }
  }
  for (const field of CAPITAL_FIELDS) {
    const unit = isWithheldCapitalTax(field) ? 1 : WHOLE_EURO
    B[field] = asCents(B[field] + Math.floor(joint[field] / unit / 2) * unit)
    A[field] = asCents(total[field] - B[field])
  }
  return { total, A: rows.some(r => r.inhaber !== 'B') ? A : null, B: rows.some(r => r.inhaber !== 'A') ? B : null }
}
