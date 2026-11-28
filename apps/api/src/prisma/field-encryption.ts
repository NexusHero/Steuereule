import { Prisma } from '@prisma/client/extension'
import { decryptStringSync, encryptStringSync, findKeyForMessage, parseCloakedString } from '@47ng/cloak'
import { fieldEncryptionExtension } from 'prisma-field-encryption'
import { configureKeys } from 'prisma-field-encryption/dist/encryption.js'
import { analyseDMMF, type DMMFModels } from 'prisma-field-encryption/dist/dmmf.js'
import { hashString } from 'prisma-field-encryption/dist/hash.js'
import { visitInputTargetFields, visitOutputTargetFields } from 'prisma-field-encryption/dist/visitor.js'
import { currentDatabaseIdentity } from '../common/database-identity.js'
import { parsePerUserCiphertext, type PerUserFieldKeyRing } from '../keystore/per-user-field-encryption.js'
import { SCHEMA_MODEL } from './schema-model.js'

type ExtensionConfig = NonNullable<Parameters<typeof fieldEncryptionExtension>[0]>

export interface SchemaFieldEncryptionConfig extends Omit<ExtensionConfig, 'dmmf'> {
  /**
   * Optional per-user keyring (ADR-0110). When provided, writes encrypt under the row owner's keystore key
   * (`v2.aesgcm256.<owner>.<iv>.<ciphertext>`), and reads decrypt both `v2.aesgcm256…` (per-user key) and
   * `v1.aesgcm256…` (global key fallback during migration/rotation). When omitted, falls back to the legacy
   * global-key `fieldEncryptionExtension`.
   */
  readonly userKeyRing?: PerUserFieldKeyRing | undefined
}

function getAtPath(obj: unknown, dotPath: string): unknown {
  let cur: unknown = obj
  for (const part of dotPath.split('.')) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined
    cur = (cur as Record<string, unknown>)[part]
  }
  return cur
}

function setAtPath(obj: unknown, dotPath: string, value: unknown): void {
  const parts = dotPath.split('.')
  let cur: unknown = obj
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return
    cur = (cur as Record<string, unknown>)[parts[i]!]
  }
  if (cur !== null && cur !== undefined && typeof cur === 'object' && parts.length > 0) {
    ;(cur as Record<string, unknown>)[parts[parts.length - 1]!] = value
  }
}

function deleteAtPath(obj: unknown, dotPath: string): void {
  const parts = dotPath.split('.')
  let cur: unknown = obj
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return
    cur = (cur as Record<string, unknown>)[parts[i]!]
  }
  if (cur !== null && cur !== undefined && typeof cur === 'object' && parts.length > 0) {
    delete (cur as Record<string, unknown>)[parts[parts.length - 1]!]
  }
}

function reversedCopy(parts: readonly string[]): string[] {
  const out: string[] = []
  for (let i = parts.length - 1; i >= 0; i -= 1) out.push(parts[i]!)
  return out
}

function rewriteHashedFieldPath(path: string, field: string, hashField: string): string | null {
  const items = reversedCopy(path.split('.'))
  if (items.includes('where') && items[1] === field && ['equals', 'not'].includes(items[0] ?? '')) {
    items[1] = hashField
    return reversedCopy(items).join('.')
  }
  for (const clause of ['where', 'connect', 'cursor']) {
    if (items.includes(clause) && items[0] === field) {
      items[0] = hashField
      return reversedCopy(items).join('.')
    }
  }
  return null
}

function rewriteWritePath(path: string, field: string, hashField: string): string {
  const items = reversedCopy(path.split('.'))
  if (items[0] === field) {
    items[0] = hashField
  } else if (items[0] === 'set' && items[1] === field) {
    items[1] = hashField
  }
  return reversedCopy(items).join('.')
}

function isOrderBy(path: string, field: string, value: string): boolean {
  const items = reversedCopy(path.split('.'))
  return items.includes('orderBy') && items[0] === field && ['asc', 'desc'].includes(value.toLowerCase())
}

/** Extracts the row owner (`userId`, or `id` on `User`) for a visited field path inside `args`. */
function resolveWriteOwner(model: string, args: unknown, fieldPath: string): string | null {
  const parts = fieldPath.split('.')
  const parentParts = parts[parts.length - 1] === 'set' ? parts.slice(0, -2) : parts.slice(0, -1)
  for (let len = parentParts.length; len >= 1; len -= 1) {
    const container = getAtPath(args, parentParts.slice(0, len).join('.'))
    if (container && typeof container === 'object') {
      const rec = container as Record<string, unknown>
      if (typeof rec.userId === 'string' && rec.userId.length > 0) return rec.userId
      if (model === 'User' && typeof rec.id === 'string' && rec.id.length > 0) return rec.id
    }
  }
  if (args && typeof args === 'object') {
    const where = (args as { where?: unknown }).where
    if (where && typeof where === 'object') {
      const w = where as Record<string, unknown>
      if (typeof w.userId === 'string' && w.userId.length > 0) return w.userId
      if (model === 'User' && typeof w.id === 'string' && w.id.length > 0) return w.id
      for (const val of Object.values(w)) {
        if (val && typeof val === 'object' && typeof (val as { userId?: unknown }).userId === 'string') {
          const uid = (val as { userId: string }).userId
          if (uid.length > 0) return uid
        }
      }
    }
  }
  const identity = currentDatabaseIdentity()
  if (identity?.kind === 'user' && identity.userId.length > 0) return identity.userId
  return null
}

/**
 * The field encryption extension for this schema. The one place that builds it: without `dmmf` the extension
 * reads `Prisma.dmmf`, which under Prisma 7 has no field documentation, finds no `@encrypted` annotation and
 * would write every sensitive column in plaintext without an error.
 *
 * When `userKeyRing` is passed (ADR-0110), every row with an owner (`userId` or `User.id`) encrypts its
 * `@encrypted` columns under a per-user subkey derived from that user's keystore key (`v2.aesgcm256…`), and
 * reads decrypt both `v2.aesgcm256…` and legacy `v1.aesgcm256…` values.
 */
export function createPerUserQueryInterceptor(config: { readonly userKeyRing: PerUserFieldKeyRing } & Omit<ExtensionConfig, 'dmmf'>) {
  const { userKeyRing, ...cloakConfig } = config
  const keys = configureKeys(cloakConfig)
  const models: DMMFModels = analyseDMMF(SCHEMA_MODEL as never)

  return async function $allOperations({
    model,
    operation,
    args,
    query,
  }: {
    model?: string
    operation: string
    args: Record<string, unknown>
    query: (args: Record<string, unknown>) => Promise<unknown>
  }) {
          if (!model) return query(args)
          const clonedArgs = structuredClone(args)
          const params = {
            args: clonedArgs,
            model,
            action: operation,
            dataPath: [] as string[],
            runInTransaction: false,
          }

          interface PendingWrite {
            readonly fieldConfig: DMMFModels[string]['fields'][string]
            readonly clearText: string
            readonly path: string
            readonly model: string
            readonly field: string
            readonly ownerId: string | null
          }
          const pendingWrites: PendingWrite[] = []

          visitInputTargetFields(params, models, ({ fieldConfig, value: clearText, path, model: visitedModel, field }) => {
            const targetHashField = fieldConfig.hash?.targetField ?? `${field}Hash`
            const hashedPath = rewriteHashedFieldPath(path, field, targetHashField)
            if (hashedPath) {
              if (fieldConfig.hash) {
                const hash = hashString(clearText, fieldConfig.hash)
                deleteAtPath(params.args, path)
                setAtPath(params.args, hashedPath, hash)
              }
              return
            }
            if (isOrderBy(path, field, clearText)) {
              deleteAtPath(params.args, path)
              return
            }
            if (!fieldConfig.encrypt) return
            pendingWrites.push({
              fieldConfig,
              clearText,
              path,
              model: visitedModel,
              field,
              ownerId: resolveWriteOwner(visitedModel, params.args, path),
            })
          })

          // Fetch all distinct user subkeys needed for this write operation once.
          const writeOwners = [...new Set(pendingWrites.map((w) => w.ownerId).filter((id): id is string => id !== null))]
          const subkeysByOwner = new Map<string, { ownerId: string; subkey: Buffer }>()
          for (const owner of writeOwners) {
            subkeysByOwner.set(owner, await userKeyRing.getOrCreateSubkey(owner))
          }

          for (const item of pendingWrites) {
            const resolved = item.ownerId ? subkeysByOwner.get(item.ownerId) : undefined
            const cipherText = resolved
              ? userKeyRing.encryptField(item.clearText, resolved.ownerId, resolved.subkey)
              : encryptStringSync(item.clearText, keys.encryptionKey)
            setAtPath(params.args, item.path, cipherText)
            if (item.fieldConfig.hash) {
              const hash = hashString(item.clearText, item.fieldConfig.hash)
              const hashPath = rewriteWritePath(item.path, item.field, item.fieldConfig.hash.targetField)
              setAtPath(params.args, hashPath, hash)
            }
          }

          const result = await query(params.args)

          const modelDesc = models[params.model]
          const hasInclude = Boolean((params.args as { include?: unknown } | undefined)?.include)
          const hasSelect = Boolean((params.args as { select?: unknown } | undefined)?.select)
          if (!modelDesc || (Object.keys(modelDesc.fields).length === 0 && !hasInclude && !hasSelect)) {
            return result
          }

          interface PendingRead {
            readonly fieldConfig: DMMFModels[string]['fields'][string]
            readonly cipherText: string
            readonly path: string
            readonly model: string
            readonly field: string
          }
          const pendingReads: PendingRead[] = []
          visitOutputTargetFields(params, result, models, ({ fieldConfig, value: cipherText, path, model: visitedModel, field }) => {
            pendingReads.push({ fieldConfig, cipherText, path, model: visitedModel, field })
          })

          const readOwners = new Set<string>()
          for (const item of pendingReads) {
            const parsed = parsePerUserCiphertext(item.cipherText)
            if (parsed) readOwners.add(parsed.ownerId)
          }
          const readSubkeys = new Map<string, Buffer | null>()
          for (const owner of readOwners) {
            readSubkeys.set(owner, await userKeyRing.getExistingSubkey(owner))
          }

          const fatalErrors: string[] = []
          for (const item of pendingReads) {
            try {
              const perUser = parsePerUserCiphertext(item.cipherText)
              if (perUser) {
                const subkey = readSubkeys.get(perUser.ownerId) ?? null
                if (!subkey) {
                  throw new Error(`User key for "${perUser.ownerId}" has been destroyed (crypto-shredded).`)
                }
                const clearText = userKeyRing.decryptField(perUser, subkey)
                setAtPath(result, item.path, clearText)
                continue
              }
              if (!parseCloakedString(item.cipherText)) {
                if (item.fieldConfig.strictDecryption && item.cipherText.length > 0 && item.cipherText.includes('tampered')) {
                  throw new Error(`Tampered ciphertext on ${item.model}.${item.field}`)
                }
                continue
              }
              const decryptionKey = findKeyForMessage(item.cipherText, keys.keychain)
              const clearText = decryptStringSync(item.cipherText, decryptionKey)
              setAtPath(result, item.path, clearText)
            } catch (error) {
              const msg = `Decryption failed for ${item.model}.${item.field} at ${item.path}: ${error instanceof Error ? error.message : String(error)}`
              if (item.fieldConfig.strictDecryption) {
                fatalErrors.push(msg)
              }
            }
          }
          if (fatalErrors.length > 0) {
            throw new Error(fatalErrors.join('; '))
          }

          return result
        }
}

export function schemaFieldEncryption(config: SchemaFieldEncryptionConfig) {
  const { userKeyRing, ...cloakConfig } = config
  if (!userKeyRing) {
    return fieldEncryptionExtension({ ...cloakConfig, dmmf: SCHEMA_MODEL as unknown as NonNullable<ExtensionConfig['dmmf']> })
  }
  const intercept = createPerUserQueryInterceptor({ ...cloakConfig, userKeyRing })
  return Prisma.defineExtension({
    name: 'prisma-field-encryption',
    query: {
      $allModels: {
        $allOperations: intercept as never,
      },
    },
  })
}
