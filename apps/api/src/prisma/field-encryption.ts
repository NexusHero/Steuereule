import { Prisma } from '@prisma/client/extension'
import { decryptStringSync, encryptStringSync, findKeyForMessage, parseCloakedString } from '@47ng/cloak'
import { fieldEncryptionExtension } from 'prisma-field-encryption'
import { configureKeys } from 'prisma-field-encryption/dist/encryption.js'
import { analyseDMMF, type DMMFModels } from 'prisma-field-encryption/dist/dmmf.js'
import { hashString } from 'prisma-field-encryption/dist/hash.js'
import { visitInputTargetFields, visitOutputTargetFields } from 'prisma-field-encryption/dist/visitor.js'
import { isPerUserCiphertext, parsePerUserCiphertext, type PerUserFieldKeyRing } from '../keystore/per-user-field-encryption.js'
import { SCHEMA_MODEL } from './schema-model.js'

type ExtensionConfig = NonNullable<Parameters<typeof fieldEncryptionExtension>[0]>

/**
 * The stage of ADR-0110 the server runs in (`FIELD_ENCRYPTION_PER_USER`):
 * - `off`: the global-key library alone, exactly as before ADR-0110.
 * - `read`: step 1. Reads understand both schemes (`v1` global key, `v2` per-user key); writes stay `v1`.
 *   Rolling back from `write` to `read` keeps every row readable.
 * - `write`: step 2. Writes with a known row owner use the owner's key (`v2`); reads stay dual.
 */
export type PerUserFieldEncryptionStage = 'off' | 'read' | 'write'

export function resolvePerUserFieldEncryptionStage(env: NodeJS.ProcessEnv = process.env): PerUserFieldEncryptionStage {
  const raw = env.FIELD_ENCRYPTION_PER_USER?.trim().toLowerCase()
  if (raw === undefined || raw === '') return 'read'
  if (raw === 'off' || raw === 'read' || raw === 'write') return raw
  throw new Error(`FIELD_ENCRYPTION_PER_USER must be off, read or write, got "${raw}".`)
}

export interface SchemaFieldEncryptionConfig extends Omit<ExtensionConfig, 'dmmf'> {
  /** The per-user keyring (ADR-0110). Without it the global-key library runs alone. */
  readonly userKeyRing?: PerUserFieldKeyRing | undefined
  /** Whether writes use the owner's key (`write` stage). Reads are dual whenever a keyring is given. */
  readonly writePerUser?: boolean | undefined
}

type Path = string

export function getAtPath(obj: unknown, path: Path): unknown {
  let cur: unknown = obj
  for (const part of path.split('.')) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined
    cur = (cur as Record<string, unknown>)[part]
  }
  return cur
}

export function setAtPath(obj: unknown, path: Path, value: unknown): void {
  const parts = path.split('.')
  const key = parts.pop()
  if (key === undefined) return
  let cur: unknown = obj
  for (const part of parts) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return
    const record = cur as Record<string, unknown>
    if (record[part] === null || record[part] === undefined || typeof record[part] !== 'object') {
      record[part] = {}
    }
    cur = record[part]
  }
  if (cur !== null && cur !== undefined && typeof cur === 'object') {
    ;(cur as Record<string, unknown>)[key] = value
  }
}

function deleteAtPath(obj: unknown, path: Path): void {
  const parts = path.split('.')
  const key = parts.pop()
  if (key === undefined) return
  const stack: { parent: Record<string, unknown>; key: string }[] = []
  let cur: unknown = obj
  for (const part of parts) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return
    stack.push({ parent: cur as Record<string, unknown>, key: part })
    cur = (cur as Record<string, unknown>)[part]
  }
  if (cur === null || cur === undefined || typeof cur !== 'object') return
  delete (cur as Record<string, unknown>)[key]
  while (stack.length > 0) {
    const { parent, key: parentKey } = stack.pop()!
    const child = parent[parentKey]
    if (child !== null && typeof child === 'object' && !Array.isArray(child) && Object.keys(child).length === 0) {
      delete parent[parentKey]
    } else {
      break
    }
  }
}

/**
 * A copy of the query arguments that can be changed without touching the caller's object. Plain objects and
 * arrays are copied; everything else (Buffer, Uint8Array, Date, Decimal) is kept by reference, so the bytes of
 * a receipt file are never copied (the library used immer for the same reason).
 */
export function cloneArgs<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => cloneArgs(item)) as T
  if (value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const out: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) out[key] = cloneArgs(item)
    return out as T
  }
  return value
}

function reversed(parts: readonly string[]): string[] {
  const out: string[] = []
  for (let i = parts.length - 1; i >= 0; i -= 1) out.push(parts[i]!)
  return out
}

function rewriteHashedFieldPath(path: Path, field: string, hashField: string): string | null {
  const items = reversed(path.split('.'))
  if (items.includes('where') && items[1] === field && ['equals', 'not'].includes(items[0] ?? '')) {
    items[1] = hashField
    return reversed(items).join('.')
  }
  for (const clause of ['where', 'connect', 'cursor']) {
    if (items.includes(clause) && items[0] === field) {
      items[0] = hashField
      return reversed(items).join('.')
    }
  }
  return null
}

function rewriteWritePath(path: Path, field: string, hashField: string): string {
  const items = reversed(path.split('.'))
  if (items[0] === field) items[0] = hashField
  else if (items[0] === 'set' && items[1] === field) items[1] = hashField
  return reversed(items).join('.')
}

function isOrderBy(path: Path, field: string, value: string): boolean {
  const items = reversed(path.split('.'))
  return items.includes('orderBy') && items[0] === field && ['asc', 'desc'].includes(value.toLowerCase())
}

const ownerOfRecord = (model: string, record: Record<string, unknown>): string | null => {
  if (typeof record.userId === 'string' && record.userId.length > 0) return record.userId
  if (model === 'User' && typeof record.id === 'string' && record.id.length > 0) return record.id
  return null
}

/**
 * The owner of the row a written value lands in, read from the query itself: the `userId` of the record being
 * written (or `id` on `User`), else the `userId` the `where` clause pins the row to. Never the caller: the key
 * follows the row, not the request (ADR-0110 decision 5), so a partner writing into the household owner's row
 * encrypts under the owner's key. Without such an owner the value is written under the global key, and the
 * backfill (`rotate:field-key --per-user`) moves it to the owner's key from the row's own `userId` column.
 */
export function resolveWriteOwner(model: string, args: unknown, fieldPath: Path): string | null {
  const parts = fieldPath.split('.')
  const parentParts = parts.at(-1) === 'set' ? parts.slice(0, -2) : parts.slice(0, -1)
  for (let len = parentParts.length; len >= 1; len -= 1) {
    const container = getAtPath(args, parentParts.slice(0, len).join('.'))
    if (container !== null && typeof container === 'object' && !Array.isArray(container)) {
      const owner = ownerOfRecord(model, container as Record<string, unknown>)
      if (owner) return owner
    }
  }
  const where = args !== null && typeof args === 'object' ? (args as { where?: unknown }).where : undefined
  if (where !== null && typeof where === 'object') {
    const owner = ownerOfRecord(model, where as Record<string, unknown>)
    if (owner) return owner
    // A compound unique key: `{ userId_taxYear: { userId, taxYear } }`.
    for (const value of Object.values(where as Record<string, unknown>)) {
      if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
        const nested = (value as { userId?: unknown }).userId
        if (typeof nested === 'string' && nested.length > 0) return nested
      }
    }
  }
  return null
}

type FieldConfig = DMMFModels[string]['fields'][string]

export interface QueryContext {
  readonly model?: string
  readonly operation: string
  readonly args: Record<string, unknown>
  readonly query: (args: Record<string, unknown>) => Promise<unknown>
}

/**
 * The dual-scheme field encryption of ADR-0110, as the `$allOperations` handler of a Prisma extension.
 * Writes: hashes and `orderBy` exactly as the library; encrypted values under the owner's key when
 * `writePerUser` and an owner is known, else under the global key. Reads: `v2` with the owner's key named in the
 * ciphertext, `v1` with the global keychain, anything else passes through as the library does (rows written
 * before a column was encrypted). A value that claims to be `v2` but cannot be read, or whose key was destroyed,
 * is a failure: fatal on a strict column, logged on the others.
 */
export function createPerUserQueryInterceptor(config: { readonly userKeyRing: PerUserFieldKeyRing; readonly writePerUser?: boolean | undefined } & Omit<ExtensionConfig, 'dmmf'>) {
  const { userKeyRing, writePerUser = false, ...cloakConfig } = config
  const keys = configureKeys(cloakConfig)
  const models: DMMFModels = analyseDMMF(SCHEMA_MODEL as never)

  return async function $allOperations({ model, operation, args, query }: QueryContext): Promise<unknown> {
    if (!model) return query(args)
    const params = { args: cloneArgs(args), model, action: operation, dataPath: [] as string[], runInTransaction: false }

    const writes: { fieldConfig: FieldConfig; clearText: string; path: Path; field: string; ownerId: string | null }[] = []
    visitInputTargetFields(params, models, ({ fieldConfig, value: clearText, path, model: visitedModel, field }) => {
      const hashedPath = rewriteHashedFieldPath(path, field, fieldConfig.hash?.targetField ?? `${field}Hash`)
      if (hashedPath) {
        if (fieldConfig.hash) {
          deleteAtPath(params.args, path)
          setAtPath(params.args, hashedPath, hashString(clearText, fieldConfig.hash))
        }
        return
      }
      if (isOrderBy(path, field, clearText)) {
        deleteAtPath(params.args, path)
        return
      }
      if (!fieldConfig.encrypt) return
      writes.push({ fieldConfig, clearText, path, field, ownerId: writePerUser ? resolveWriteOwner(visitedModel, params.args, path) : null })
    })

    const subkeys = new Map<string, { ownerId: string; subkey: Buffer }>()
    for (const owner of new Set(writes.map((w) => w.ownerId).filter((id): id is string => id !== null))) {
      subkeys.set(owner, await userKeyRing.getOrCreateSubkey(owner))
    }
    for (const write of writes) {
      const key = write.ownerId === null ? undefined : subkeys.get(write.ownerId)
      setAtPath(params.args, write.path, key ? userKeyRing.encryptField(write.clearText, key.ownerId, key.subkey) : encryptStringSync(write.clearText, keys.encryptionKey))
      if (write.fieldConfig.hash) {
        setAtPath(params.args, rewriteWritePath(write.path, write.field, write.fieldConfig.hash.targetField), hashString(write.clearText, write.fieldConfig.hash))
      }
    }

    const result = await query(params.args)

    const descriptor = models[model]
    if (!descriptor || (Object.keys(descriptor.fields).length === 0 && !params.args.include && !params.args.select)) return result

    const reads: { fieldConfig: FieldConfig; cipherText: string; path: Path; model: string; field: string }[] = []
    visitOutputTargetFields(params, result, models, ({ fieldConfig, value, path, model: visitedModel, field }) => {
      reads.push({ fieldConfig, cipherText: value, path, model: visitedModel, field })
    })

    const readKeys = new Map<string, Buffer | null>()
    for (const read of reads) {
      const parsed = parsePerUserCiphertext(read.cipherText)
      if (parsed && !readKeys.has(parsed.ownerId)) readKeys.set(parsed.ownerId, await userKeyRing.getExistingSubkey(parsed.ownerId))
    }

    const fatal: string[] = []
    const logged: string[] = []
    for (const read of reads) {
      try {
        if (isPerUserCiphertext(read.cipherText)) {
          const parsed = parsePerUserCiphertext(read.cipherText)
          if (!parsed) throw new Error('malformed per-user ciphertext')
          const subkey = readKeys.get(parsed.ownerId) ?? null
          if (!subkey) {
            // Art. 17 deletion destroys the user's key before the row transaction (`deleteAccount`), and Prisma's
            // `delete` returns the deleted record; a missing key on `delete` is the shredded row leaving the table.
            if (operation === 'delete') continue
            throw new Error('the owner key no longer exists (crypto-shredded)')
          }
          setAtPath(result, read.path, userKeyRing.decryptField(parsed, subkey))
          continue
        }
        if (!parseCloakedString(read.cipherText)) continue
        setAtPath(result, read.path, decryptStringSync(read.cipherText, findKeyForMessage(read.cipherText, keys.keychain)))
      } catch (error) {
        const message = `${read.model}.${read.field} at ${read.path}: ${error instanceof Error ? error.message : String(error)}`
        if (read.fieldConfig.strictDecryption) fatal.push(message)
        else logged.push(message)
      }
    }
    if (logged.length > 0) console.error(`[field-encryption] decryption errors (${operation}): ${logged.join('; ')}`)
    if (fatal.length > 0) throw new Error(`Field decryption failed (${operation}): ${fatal.join('; ')}`)
    return result
  }
}

/**
 * The field encryption extension for this schema. The one place that builds it: without `dmmf` the extension
 * reads `Prisma.dmmf`, which under Prisma 7 has no field documentation, finds no `@encrypted` annotation and
 * would write every sensitive column in plaintext without an error. With a keyring it runs the dual scheme of
 * ADR-0110 (`createPerUserQueryInterceptor`); without one the library alone, as before.
 */
export function schemaFieldEncryption(config: SchemaFieldEncryptionConfig) {
  const { userKeyRing, writePerUser, ...cloakConfig } = config
  if (!userKeyRing) {
    return fieldEncryptionExtension({ ...cloakConfig, dmmf: SCHEMA_MODEL as unknown as NonNullable<ExtensionConfig['dmmf']> })
  }
  const intercept = createPerUserQueryInterceptor({ ...cloakConfig, userKeyRing, writePerUser })
  return Prisma.defineExtension({
    name: 'prisma-field-encryption',
    query: { $allModels: { $allOperations: intercept as never } },
  })
}
