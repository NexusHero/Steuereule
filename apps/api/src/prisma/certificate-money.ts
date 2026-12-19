import { aggregateCertificates, CAPITAL_FIELDS, majorText, type BankCertificate } from '@steuereule/core'

export function readCertificates(raw: string): BankCertificate[] {
  const { unit, rows } = JSON.parse(raw) as { unit: string; rows: BankCertificate[] }
  if (unit !== 'cent' || !Array.isArray(rows) || !aggregateCertificates(rows)) throw new Error('Invalid capital certificate data')
  return rows
}

/** Account exports express both the annual fields and each bank row in major units. */
export function exportCertificates(raw: string) {
  const rows = readCertificates(raw).map(row => ({
    ...row, ...Object.fromEntries(CAPITAL_FIELDS.map(field => [field, majorText(row[field])])),
  }))
  return JSON.stringify({ unit: 'EUR', rows })
}
