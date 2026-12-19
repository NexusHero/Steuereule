import { exportCertificates, readCertificates } from './certificate-money.js'
import { readBusinessFacts, storeBusinessFacts } from './business-money.js'
import { exportAssetFacts, readAssetFacts, storeAssetFacts } from './asset-money.js'
import { readPayroll, storePayroll } from './payroll-money.js'
import { readReport, storeReport } from './prefill-money.js'
import { type StoredRentalRepair, WHOLE_EURO, isIsoDate, asCents, asRappen, type Cents, type Rappen, markedUnit, fieldUnit, taxWire, majorText, minorAmount, type MoneyUnit } from '@steuereule/core'

import { SCHEMA_MODEL } from './schema-model.js'

/** ADR-0055: keep writes rollback-compatible until every reader understands tagged amounts. */
export function minorStorageEnabled(): boolean {
  return process.env.TAX_MONEY_STORAGE === 'minor-v1'
}

/** A repository writes an integer through this adapter even during the legacy storage rollout. */
export function storeCents(value: Cents | 'unklar' | null): string | null {
  if (value === 'unklar' || value === null) return value
  const count = asCents(value)
  return minorStorageEnabled() ? encodeStored('cent', count) : majorText(count)
}

export function storeRappen(value: Rappen | 'unklar' | null): string | null {
  if (value === 'unklar' || value === null) return value
  const count = asRappen(value)
  return minorStorageEnabled() ? encodeStored('rappen', count) : majorText(count)
}

export function loadRappen(value: string | null | undefined): Rappen | null {
  if (value == null) return null
  const count = decodeStored('rappen', value)
  if (typeof count !== 'number') throw new RangeError('Expected an amount in rappen')
  return asRappen(count)
}

export function loadOptionalCents(value: string | null | undefined): Cents | 'unklar' | null {
  return value === 'unklar' ? value : loadCents(value)
}

export function loadCents(value: string | null | undefined): Cents | null {
  if (value == null) return null
  const count = decodeStored('cent', value)
  if (typeof count !== 'number') throw new RangeError('Expected an amount in cents')
  return asCents(count)
}

type StoredUnit = MoneyUnit | 'certificates' | 'advisor' | 'repairs' | 'prefill' | 'payroll' | 'asset' | 'business' | undefined
type Column = Exclude<StoredUnit, undefined> | 'questionId' | 'itemKey'

function storageColumns() {
  const columns = new Map<string, Column>()
  for (const model of SCHEMA_MODEL.datamodel.models) {
    for (const field of model.fields) {
      const match = field.documentation?.match(/@money=(\w+)/)
      if (!match) continue
      const unit = match[1]
      if (!field.documentation?.includes('@encrypted') ||
          !(unit === 'certificates' || unit === 'cent' || unit === 'rappen' || unit === 'advisor' || unit === 'prefill' || unit === 'payroll' || unit === 'asset' || unit === 'business' || unit === 'repairs' || unit === 'questionId' || unit === 'itemKey')) {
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
    return markedUnit(row.itemKey)
  }
  return unit
}

const tags = { cent: 'ct1:', rappen: 'rp1:' } as const

/** Called on the clear side of field encryption. Untagged integers always mean legacy EUR/CHF. */
export function encodeStored(unit: StoredUnit, value: string | Cents | Rappen): string {
  if (typeof value === 'number') {
    if (unit === 'cent') return tags.cent + asCents(value)
    if (unit === 'rappen') return tags.rappen + asRappen(value)
    throw new RangeError('Missing monetary unit')
  }
  if (!unit || value === 'unklar' || value === 'spaeter') return value
  if (unit === 'certificates') return JSON.stringify({ unit: 'cent', rows: readCertificates(value) })
  if (unit === 'payroll') return storePayroll(readPayroll(value), true)
  if (unit === 'asset') return storeAssetFacts(readAssetFacts(value), true)!
  if (unit === 'business') return storeBusinessFacts(readBusinessFacts(value), true)!
  if (unit === 'prefill') return storeReport(readReport(value), true)
  if (unit === 'advisor') {
    const meta: unknown = JSON.parse(value)
    const tagged = JSON.stringify(taxWire.advisorMeta(meta, true))
    return tagged === JSON.stringify(meta) ? value : 'ad1:' + tagged
  }
  if (unit === 'repairs') return convertRepairs(value, true)
  return tags[unit] + minorAmount(value)
}

/** The export and remaining text readers share the same conversion. Never inspect unannotated prose. */
export function storedText(unit: StoredUnit, value: string): string {
  if (!unit) return value
  const decoded = decodeStored(unit, value)
  return typeof decoded === 'number' ? majorText(decoded) : decoded
}

/** Decode once on the encrypted storage boundary. Legacy untagged digits always mean major units. */
export function decodeStored(unit: StoredUnit, value: string): string | Cents | Rappen {
  if (!unit || value === 'unklar' || value === 'spaeter') return value
  if (unit === 'certificates') return exportCertificates(value)
  if (unit === 'payroll') return storePayroll(readPayroll(value), false)
  if (unit === 'asset') return exportAssetFacts(value)
  if (unit === 'business') return storeBusinessFacts(readBusinessFacts(value), false)!
  if (unit === 'prefill') return storeReport(readReport(value), false)
  if (unit === 'advisor') return value.startsWith('ad1:') ? JSON.stringify(taxWire.advisorMeta(JSON.parse(value.slice(4)), false)) : value
  if (unit === 'repairs') return convertRepairs(value, false)
  if (!value.includes(':')) {
    const count = minorAmount(value)
    return unit === 'cent' ? asCents(count) : asRappen(count)
  }
  const digits = value.slice(tags[unit].length)
  if (!value.startsWith(tags[unit]) || !/^-?\d+$/.test(digits)) throw new RangeError('Invalid monetary unit or value')
  return unit === 'cent' ? asCents(Number(digits)) : asRappen(Number(digits))
}

/** A tagged and an untagged value in one item are ambiguous. Never infer units from magnitude. */
export function loadRepairs(text: string | undefined | null): StoredRentalRepair<Cents>[] {
  if (text == null || text === '') return []
  const entries: unknown = JSON.parse(text)
  if (!Array.isArray(entries)) throw new RangeError('Expected rental repairs')
  return entries.map((entry: unknown) => {
    if (!entry || typeof entry !== 'object') throw new RangeError('Invalid rental repair')
    const { betrag, betragCent, datum } = entry as Record<string, unknown>
    const amount = typeof betrag === 'number' && betragCent === undefined && Number.isSafeInteger(betrag)
      ? asCents(minorAmount(betrag))
      : betrag === undefined && typeof betragCent === 'number' && betragCent % WHOLE_EURO === 0 ? asCents(betragCent) : null
    if (amount === null || amount < 0) throw new RangeError('Invalid rental amount')
    return { betrag: amount, datum: typeof datum === 'string' && isIsoDate(datum) ? datum : null }
  })
}

function repairJson(repairs: readonly StoredRentalRepair<Cents>[], minor: boolean) {
  return JSON.stringify(repairs.map(({ betrag, datum }) => {
    if (asCents(betrag) < 0 || betrag % WHOLE_EURO !== 0) throw new RangeError('Invalid rental amount')
    return minor ? { betragCent: betrag, datum } : { betrag: betrag / WHOLE_EURO, datum }
  }))
}

export function storeRepairs(repairs: readonly StoredRentalRepair<Cents>[] | null) {
  return repairs?.length ? repairJson(repairs, minorStorageEnabled()) : null
}

function convertRepairs(text: string, write: boolean): string {
  return repairJson(loadRepairs(text), write)
}
