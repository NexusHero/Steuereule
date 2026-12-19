import { asCents, WHOLE_EURO, type Cents } from '../common/cents'
import { CAPITAL_FIELDS, isWithheldCapitalTax, type CapitalFieldId, type DepotOwner } from './capital'

export type CertificateAmounts = Record<CapitalFieldId, Cents>
export type BankCertificate = CertificateAmounts & { name: string; inhaber: DepotOwner }
export const CERTIFICATE_LIMIT = 50
const zero = () => Object.fromEntries(CAPITAL_FIELDS.map(field => [field, asCents(0)])) as CertificateAmounts

/** @pure-helper — Match KAP's whole income euros and exact withholding cents, allocating the remainder only once. */
export function aggregateCertificates(rows: readonly BankCertificate[]) {
  const names = new Set<string>()
  if (rows.length > CERTIFICATE_LIMIT) return null
  const total = zero()
  const A = zero()
  const B = zero()
  for (const row of rows) {
    const name = row.name.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase()
    if (!name || names.has(name) || !['A', 'B', 'gemeinsam'].includes(row.inhaber)) return null
    names.add(name)
    for (const field of CAPITAL_FIELDS) {
      const amount = row[field]
      const unit = isWithheldCapitalTax(field) ? 1 : WHOLE_EURO
      if (!Number.isSafeInteger(amount) || amount < 0 || amount % unit || !Number.isSafeInteger(total[field] + amount)) return null
      const share = row.inhaber === 'A' ? 0 : row.inhaber === 'B' ? amount : Math.floor(amount / unit / 2) * unit
      total[field] = asCents(total[field] + amount)
      B[field] = asCents(B[field] + share)
      A[field] = asCents(total[field] - B[field])
    }
  }
  return { total, A: rows.some(r => r.inhaber !== 'B') ? A : null, B: rows.some(r => r.inhaber !== 'A') ? B : null }
}
