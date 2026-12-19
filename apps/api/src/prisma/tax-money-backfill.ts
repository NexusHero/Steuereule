import { ZodError } from 'zod'
import { decryptStringSync, encryptStringSync, findKeyForMessage } from '@47ng/cloak'
import { ownerOf } from '../common/person-ids.js'
import { parsePerUserCiphertext, type PerUserFieldKeyRing } from '../keystore/per-user-field-encryption.js'
import { rotationTargets, type RotationStore, type RotationTarget, type rotationKeys } from './field-key-rotation.js'
import { SCHEMA_MODEL } from './schema-model.js'
import { decodeStored, encodeStored, storageUnit, moneyColumn, minorStorageEnabled } from './tax-money.js'

type Keys = ReturnType<typeof rotationKeys>
type Row = Record<string, string | null>
type Options = { ownerIds?: readonly string[]; apply?: boolean; userKeyRing?: PerUserFieldKeyRing | undefined }
type Plan = { target: RotationTarget; fields: Map<string, string>; discriminator?: string }

function plans(): Plan[] {
  return rotationTargets().flatMap(target => {
    const model = SCHEMA_MODEL.datamodel.models.find(m => m.name === target.model)!
    const fields = new Map<string, string>()
    let discriminator: string | undefined
    for (const field of model.fields) {
      const column = field.dbName ?? field.name
      if (!target.columns.includes(column)) continue
      const unit = moneyColumn(target.model, field.name)
      if (unit === 'questionId' || unit === 'itemKey') {
        const key = model.fields.find(f => f.name === unit)!
        discriminator = key.dbName ?? key.name
      }
      if (unit) fields.set(column, field.name)
    }
    return fields.size ? [{ target: { ...target, columns: [...fields.keys()] }, fields, ...(discriminator && { discriminator }) }] : []
  })
}

/** Only rewrap the clear value. Never create an owner key or change a field's encryption scheme. */
async function open(raw: string, owner: string | null, keys: Keys, ring?: PerUserFieldKeyRing) {
  const parsed = parsePerUserCiphertext(raw)
  if (parsed) {
    if (!ring || !owner || ownerOf(owner) !== parsed.ownerId) throw new Error('Missing or inconsistent field owner')
    const key = await ring.getExistingSubkey(parsed.ownerId)
    if (!key) throw new Error('Missing owner key')
    return {
      value: ring.decryptField(parsed, key),
      seal: (text: string) => ring.encryptField(text, parsed.ownerId, key),
    }
  }
  const key = findKeyForMessage(raw, keys.keychain)
  return { value: decryptStringSync(raw, key), seal: (text: string) => encryptStringSync(text, key) }
}

async function convertRow(plan: Plan, row: Row, keys: Keys, options: Options) {
  const { target, discriminator } = plan
  const label = discriminator ? row[discriminator] : undefined
  if (discriminator && !label) throw new Error('Missing field identity')
  const changes: Record<string, { from: string; to: string }> = {}
  for (const [column, field] of plan.fields) {
    const from = row[column]
    if (from == null) continue
    const unit = storageUnit(target.model, field, { questionId: label, itemKey: label })
    if (!unit) continue
    const { value, seal } = await open(from, row[target.ownerColumn] ?? null, keys, options.userKeyRing)
    const next = encodeStored(unit, unit === 'certificates' || unit === 'payroll' || unit === 'asset' || unit === 'business' ? value : decodeStored(unit, value))
    if (next !== value) changes[column] = { from, to: options.apply ? seal(next) : from }
  }
  return changes
}

/** No tax values, identifiers or underlying exceptions are included in the report. */
export async function backfillTaxMoney(store: RotationStore, keys: Keys, options: Options = {}) {
  if (options.apply && !minorStorageEnabled()) throw new Error('Backfill requires TAX_MONEY_STORAGE=minor-v1 after the reader rollout')
  if (options.ownerIds?.length === 0) throw new Error('Empty owner filter')
  const failures: Record<string, number> = {}
  const counts = { failures, scanned: 0, pending: 0, changed: 0, conflicts: 0, unreadable: 0 }
  for (const plan of plans()) {
    const { target, discriminator } = plan
    const select = discriminator ? { ...target, columns: [...target.columns, discriminator] } : target
    let after: string | null = null
    while (true) {
      const rows = await store.page(select, after, 100, options.ownerIds)
      if (!rows.length) break
      for (const row of rows) {
        const id = row[target.idColumn]
        if (!id) throw new Error('Missing row identity')
        after = id
        counts.scanned++
        let changes
        try {
          changes = await convertRow(plan, row, keys, options)
        } catch (error) {
          const bucket = target.model + (error instanceof ZodError ? '.shape' : error instanceof RangeError ? '.amount' : error instanceof SyntaxError ? '.json' : '.keys')
          failures[bucket] = (failures[bucket] ?? 0) + 1
          counts.unreadable++
          continue
        }
        if (!Object.keys(changes).length) continue
        if (!options.apply) counts.pending++
        else if (await store.write(target, id, changes)) counts.changed++
        else counts.conflicts++
      }
    }
  }
  return counts
}
