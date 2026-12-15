import { decomposeProvenanceKey, fieldUnit, taxWire, majorText, minorAmount, type MoneyUnit } from '@steuereule/core'

import { SCHEMA_MODEL } from './schema-model.js'

/** ADR-0055: keep writes rollback-compatible until every reader understands tagged amounts. */
export function minorStorageEnabled(): boolean {
  return process.env.TAX_MONEY_STORAGE === 'minor-v1'
}

type StoredUnit = MoneyUnit | 'advisor' | 'repairs' | undefined
type Column = Exclude<StoredUnit, undefined> | 'questionId' | 'itemKey'

function storageColumns() {
  const columns = new Map<string, Column>()
  for (const model of SCHEMA_MODEL.datamodel.models) {
    for (const field of model.fields) {
      const match = field.documentation?.match(/@money=(\w+)/)
      if (!match) continue
      const unit = match[1]
      if (!field.documentation?.includes('@encrypted') ||
          !(unit === 'cent' || unit === 'rappen' || unit === 'advisor' || unit === 'repairs' || unit === 'questionId' || unit === 'itemKey')) {
        throw new Error('Invalid encrypted money annotation on ' + model.name + '.' + field.name)
      }
      columns.set(model.name + '.' + field.name, unit)
    }
  }
  return columns
}

const columns = storageColumns()

export const moneyColumn = (model: string, field: string) => columns.get(model + '.' + field)

export function storageUnit(model: string, field: string, row: Record<string, unknown>): StoredUnit {
  const unit = moneyColumn(model, field)
  if (unit === 'questionId') return typeof row.questionId === 'string' ? fieldUnit('interview', row.questionId) : undefined
  if (unit === 'itemKey') {
    if (typeof row.itemKey !== 'string') return undefined
    const { screen, field: name } = decomposeProvenanceKey(row.itemKey)
    return fieldUnit(screen, name)
  }
  return unit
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
