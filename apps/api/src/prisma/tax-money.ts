import { decomposeProvenanceKey, fieldUnit, majorText, minorAmount, type MoneyUnit, type Screen } from '@steuereule/core'

const masks = new Map<string, Screen>([
  ['Lstb', 'lstb'], ['Capital', 'kapital'], ['Pension', 'rente'], ['Commute', 'commute'],
  ['Child', 'kind'], ['RentalProperty', 'vermietung'], ['Assessment', 'assessment'],
  ['PrepaymentNotice', 'vorauszahlung'], ['ChSalaryCertificate', 'chLohnausweis'],
])

// Swiss line ids with a different spelling in Prisma.
const swissColumns = new Set(['irregularBenefits', 'otherBenefits', 'grossWageTotal', 'ahvContributions', 'occupationalPension', 'otherFringeBenefits'])
type StoredUnit = MoneyUnit | 'repairs' | undefined

export function storageUnit(model: string, field: string, row: Record<string, unknown>): StoredUnit {
  if (model === 'InterviewAnswer' && field === 'value' && typeof row.questionId === 'string') return fieldUnit('interview', row.questionId)
  if (model === 'Marking' && field === 'proposalValue' && typeof row.itemKey === 'string') {
    const { screen, field: name } = decomposeProvenanceKey(row.itemKey)
    return fieldUnit(screen, name)
  }
  if (model === 'ChSalaryCertificate' && swissColumns.has(field)) return 'rappen'
  if (model === 'RentalProperty' && field === 'erhaltungsaufwand') return 'repairs'
  if (model === 'PrepaymentNotice' && ['amountMarch', 'amountJune', 'amountSeptember', 'amountDecember'].includes(field)) return 'cent'
  if (model === 'Assessment' && field === 'appealOutcomeAmount') return 'cent'
  if (model === 'OwlEffect' && (field === 'effectFromEur' || field === 'effectToEur')) return 'cent'
  const screen = masks.get(model)
  return screen && fieldUnit(screen, field)
}

const tags = { cent: 'ct1:', rappen: 'rp1:' } as const

/** Called on the clear side of field encryption. Untagged integers always mean legacy EUR/CHF. */
export function encodeStored(unit: StoredUnit, value: string): string {
  if (!unit || value === 'unklar' || value === 'spaeter') return value
  if (unit === 'repairs') return convertRepairs(value, true)
  return tags[unit] + minorAmount(value)
}

export function decodeStored(unit: StoredUnit, value: string): string {
  if (!unit) return value
  if (unit === 'repairs') return convertRepairs(value, false)
  if (!value.includes(':')) return value
  const digits = value.slice(tags[unit].length)
  if (!value.startsWith(tags[unit]) || !/^-?\d+$/.test(digits)) throw new RangeError('Invalid monetary unit or value')
  return majorText(Number(digits))
}

function convertRepairs(text: string, write: boolean): string {
  const entries: unknown = JSON.parse(text)
  if (!Array.isArray(entries)) throw new RangeError('Expected rental repairs')
  return JSON.stringify(entries.map((entry: unknown) => {
    if (!entry || typeof entry !== 'object') throw new RangeError('Invalid rental repair')
    const { betrag, betragCent, datum } = entry as Record<string, unknown>
    if (typeof betrag === 'number' && betragCent === undefined && Number.isSafeInteger(betrag)) {
      return write ? { betragCent: minorAmount(betrag), datum } : entry
    }
    if (!write && betrag === undefined && typeof betragCent === 'number' && betragCent % 100 === 0) {
      return { betrag: Number(majorText(betragCent)), datum }
    }
    throw new RangeError('Invalid rental amount')
  }))
}
