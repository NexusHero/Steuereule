import { decomposeProvenanceKey, fieldUnit, taxWire, majorText, minorAmount, type MoneyUnit, type Screen } from '@steuereule/core'

/** ADR-0055: keep writes rollback-compatible until every reader understands tagged amounts. */
export function minorStorageEnabled(): boolean {
  return process.env.TAX_MONEY_STORAGE === 'minor-v1'
}

const masks = new Map<string, Screen>([
  ['Lstb', 'lstb'], ['Capital', 'kapital'], ['Pension', 'rente'], ['Commute', 'commute'],
  ['Child', 'kind'], ['RentalProperty', 'vermietung'], ['Assessment', 'assessment'],
  ['PrepaymentNotice', 'vorauszahlung'], ['ChSalaryCertificate', 'chLohnausweis'],
])

// Swiss line ids with a different spelling in Prisma.
const swissColumns = new Set(['irregularBenefits', 'otherBenefits', 'grossWageTotal', 'ahvContributions', 'occupationalPension', 'otherFringeBenefits'])
type StoredUnit = MoneyUnit | 'advisor' | 'repairs' | undefined

export function storageUnit(model: string, field: string, row: Record<string, unknown>): StoredUnit {
  if (model === 'AdvisorChatMessage' && field === 'metaJson') return 'advisor'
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
  if (unit === 'advisor') {
    const meta: unknown = JSON.parse(value)
    const tagged = JSON.stringify(taxWire.advisorMeta(meta, true))
    return tagged === JSON.stringify(meta) ? value : 'ad1:' + tagged
  }
  if (unit === 'repairs') return convertRepairs(value, true)
  return tags[unit] + minorAmount(value)
}

export function decodeStored(unit: StoredUnit, value: string): string {
  if (!unit) return value
  if (unit === 'advisor') return value.startsWith('ad1:') ? JSON.stringify(taxWire.advisorMeta(JSON.parse(value.slice(4)), false)) : value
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
