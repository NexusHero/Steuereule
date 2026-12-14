import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto'
import { resolveKeystoreMasterKeys, type KeystoreMasterKeys } from '../keystore/keystore-config.js'
import type { UserKeyStore, WrappedUserKey } from '../keystore/user-key-store.js'
import { currentDatabaseIdentity, type DatabaseIdentity } from '../common/database-identity.js'
import { ownerOf } from '../common/person-ids.js'

const DEK_LENGTH_BYTES = 32
const GCM_IV_LENGTH_BYTES = 12
/** The full AES-GCM tag; every decipher is told its length, so a shortened tag is refused (DEP0182). */
const GCM_TAG_LENGTH_BYTES = 16
const KEK_SALT = Buffer.from('steuereule-beleg-kek-v1', 'utf8')
const FIELD_KEY_INFO = Buffer.from('field-encryption', 'utf8')

/**
 * Ciphertext prefix of per-user field-encrypted values (ADR-0110 Decision 7):
 *   `v2.aesgcm256.<ownerIdBase64Url>.<ivBase64Url>.<ciphertextAndTagBase64Url>`
 *
 * Notice it matches `/^v\d+\.aesgcm256\./` like the legacy cloak `v1.aesgcm256…` scheme, while carrying
 * `v2` so dual-read tells the two apart at a glance and the row's key owner (`ownerId`) travels with
 * the value even when a query's `select` omits `userId` or a row moves to a new owner.
 */
export const PER_USER_CIPHERTEXT_PREFIX = 'v2.aesgcm256.'

export interface ParsedPerUserCiphertext {
  readonly ownerId: string
  readonly iv: Buffer
  readonly ciphertextWithTag: Buffer
}

export function isPerUserCiphertext(value: string): boolean {
  return value.startsWith(PER_USER_CIPHERTEXT_PREFIX)
}

export function parsePerUserCiphertext(value: string): ParsedPerUserCiphertext | null {
  if (!isPerUserCiphertext(value)) return null
  const parts = value.split('.')
  if (parts.length !== 5 || parts[0] !== 'v2' || parts[1] !== 'aesgcm256') return null
  const [, , ownerB64, ivB64, cipherB64] = parts
  if (!ownerB64 || !ivB64 || !cipherB64) return null
  try {
    const ownerId = Buffer.from(ownerB64, 'base64url').toString('utf8')
    const iv = Buffer.from(ivB64, 'base64url')
    const ciphertextWithTag = Buffer.from(cipherB64, 'base64url')
    if (ownerId.length === 0 || iv.length !== GCM_IV_LENGTH_BYTES || ciphertextWithTag.length < GCM_TAG_LENGTH_BYTES) {
      return null
    }
    return { ownerId, iv, ciphertextWithTag }
  } catch {
    return null
  }
}

export interface PerUserFieldKeyRingOptions {
  readonly keyStore: UserKeyStore
  readonly masterKeysProvider?: () => KeystoreMasterKeys
  readonly cacheTtlMs?: number
}

interface CacheEntry {
  readonly subkey: Buffer
  readonly expiresAt: number
}

const DEFAULT_CACHE_TTL_MS = 5 * 60 * 1000

/**
 * Per-user field-encryption keyring (ADR-0110 Decisions 5, 7, 8, 9):
 * - Fetches or creates the user's wrapped DEK in the dedicated keystore database (`UserKeyStore`).
 * - Unwraps the DEK with the keystore master key (`KEYSTORE_MASTER_KEY`, or `KEYSTORE_MASTER_KEY_PREVIOUS`)
 *   using the exact same HKDF + AES-256-GCM envelope format as `EnvelopeCryptoService` (ADR-0059), so one
 *   keystore row per user serves both receipt files and field-encrypted columns.
 * - Derives a dedicated 256-bit field-encryption subkey via HKDF-SHA256 (`info = "field-encryption"`).
 * - Caches the derived subkey in-process with a short TTL and invalidates it immediately when the key is
 *   destroyed (crypto-shredding on account deletion, Art. 17 DSGVO).
 */
export class PerUserFieldKeyRing implements UserKeyStore {
  private readonly keyStore: UserKeyStore
  private readonly masterKeysProvider: () => KeystoreMasterKeys
  private readonly cacheTtlMs: number
  // The identity object is fresh for each request. Another replica may destroy a key
  // at any time, so never reuse derived bytes in a later request for the same owner.
  private scopes = new WeakMap<DatabaseIdentity, Map<string, CacheEntry>>()

  private get cache(): Map<string, CacheEntry> {
    const scope = currentDatabaseIdentity()
    if (!scope) return new Map()
    const active = this.scopes.get(scope)
    if (active) return active
    const entries = new Map<string, CacheEntry>()
    this.scopes.set(scope, entries)
    return entries
  }

  constructor(options: PerUserFieldKeyRingOptions) {
    this.keyStore = options.keyStore
    this.masterKeysProvider = options.masterKeysProvider ?? (() => resolveKeystoreMasterKeys())
    this.cacheTtlMs = options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS
  }

  find(userId: string): Promise<WrappedUserKey | null> {
    return this.keyStore.find(ownerOf(userId))
  }

  createIfAbsent(userId: string, candidate: WrappedUserKey): Promise<WrappedUserKey> {
    return this.keyStore.createIfAbsent(ownerOf(userId), candidate)
  }

  async destroy(userId: string): Promise<boolean> {
    const canonical = ownerOf(userId)
    this.evict(canonical)
    this.evict(userId)
    return this.keyStore.destroy(canonical)
  }

  evict(userId: string): void {
    const entry = this.cache.get(userId)
    if (entry) {
      entry.subkey.fill(0)
      this.cache.delete(userId)
    }
  }

  clearCache(): void {
    for (const entry of this.cache.values()) entry.subkey.fill(0)
    this.scopes = new WeakMap()
  }

  private deriveKek(masterKey: Buffer, userId: string): Buffer {
    return Buffer.from(hkdfSync('sha256', masterKey, KEK_SALT, Buffer.from(`user-dek:${userId}`, 'utf8'), DEK_LENGTH_BYTES))
  }

  generateWrappedDek(userId: string, keyVersion = 1): string {
    const canonical = ownerOf(userId)
    const dek = randomBytes(DEK_LENGTH_BYTES)
    const kek = this.deriveKek(this.masterKeysProvider().current, canonical)
    try {
      const iv = randomBytes(GCM_IV_LENGTH_BYTES)
      const cipher = createCipheriv('aes-256-gcm', kek, iv)
      cipher.setAAD(Buffer.from(`dek:${canonical}:${keyVersion}`, 'utf8'))
      const wrapped = Buffer.concat([cipher.update(dek), cipher.final()])
      const tag = cipher.getAuthTag()
      return `v1.${iv.toString('base64')}.${tag.toString('base64')}.${wrapped.toString('base64')}`
    } finally {
      dek.fill(0)
      kek.fill(0)
    }
  }

  private unwrapDek(userId: string, wrappedDek: string, keyVersion: number): Buffer {
    const parts = wrappedDek.split('.')
    if (parts.length !== 4 || parts[0] !== 'v1') {
      throw new Error('Malformed wrapped DEK envelope format')
    }
    const iv = Buffer.from(parts[1]!, 'base64')
    const tag = Buffer.from(parts[2]!, 'base64')
    const ciphertext = Buffer.from(parts[3]!, 'base64')

    const { current, previous } = this.masterKeysProvider()
    let lastError: unknown = null
    for (const master of [current, ...previous]) {
      const kek = this.deriveKek(master, userId)
      try {
        const decipher = createDecipheriv('aes-256-gcm', kek, iv, { authTagLength: GCM_TAG_LENGTH_BYTES })
        decipher.setAAD(Buffer.from(`dek:${userId}:${keyVersion}`, 'utf8'))
        decipher.setAuthTag(tag)
        return Buffer.concat([decipher.update(ciphertext), decipher.final()])
      } catch (error) {
        lastError = error
      } finally {
        kek.fill(0)
      }
    }
    throw lastError instanceof Error ? lastError : new Error('Failed to unwrap user DEK')
  }

  private deriveFieldSubkey(userId: string, wrapped: WrappedUserKey): Buffer {
    const dek = this.unwrapDek(userId, wrapped.wrappedDek, wrapped.keyVersion)
    try {
      return Buffer.from(hkdfSync('sha256', dek, KEK_SALT, FIELD_KEY_INFO, DEK_LENGTH_BYTES))
    } finally {
      dek.fill(0)
    }
  }

  /** Gets or creates the field-encryption subkey for `rawUserId` (used on writes). */
  async getOrCreateSubkey(rawUserId: string, now = Date.now()): Promise<{ ownerId: string; subkey: Buffer }> {
    const ownerId = ownerOf(rawUserId)
    const cached = this.cache.get(ownerId)
    if (cached && cached.expiresAt > now) return { ownerId, subkey: cached.subkey }

    const existing = await this.keyStore.find(ownerId)
    const wrapped =
      existing ??
      (await this.keyStore.createIfAbsent(ownerId, {
        wrappedDek: this.generateWrappedDek(ownerId, 1),
        keyVersion: 1,
      }))
    const subkey = this.deriveFieldSubkey(ownerId, wrapped)
    this.cache.set(ownerId, { subkey, expiresAt: now + this.cacheTtlMs })
    return { ownerId, subkey }
  }

  /** Gets the field-encryption subkey for `rawUserId` on reads, or `null` if the key was destroyed (crypto-shredded). */
  async getExistingSubkey(rawUserId: string, now = Date.now()): Promise<Buffer | null> {
    const ownerId = ownerOf(rawUserId)
    const cached = this.cache.get(ownerId)
    if (cached && cached.expiresAt > now) return cached.subkey

    const existing = await this.keyStore.find(ownerId)
    if (!existing) return null
    const subkey = this.deriveFieldSubkey(ownerId, existing)
    this.cache.set(ownerId, { subkey, expiresAt: now + this.cacheTtlMs })
    return subkey
  }

  /** Synchronous encryption of a string field once the user's subkey has been resolved. */
  encryptField(clearText: string, ownerId: string, subkey: Buffer): string {
    const iv = randomBytes(GCM_IV_LENGTH_BYTES)
    const cipher = createCipheriv('aes-256-gcm', subkey, iv)
    cipher.setAAD(Buffer.from(`field:${ownerId}`, 'utf8'))
    const encrypted = Buffer.concat([cipher.update(clearText, 'utf8'), cipher.final()])
    const tag = cipher.getAuthTag()
    const payload = Buffer.concat([encrypted, tag])
    const ownerB64 = Buffer.from(ownerId, 'utf8').toString('base64url')
    return `v2.aesgcm256.${ownerB64}.${iv.toString('base64url')}.${payload.toString('base64url')}`
  }

  /** Synchronous decryption of a `v2.aesgcm256…` field once the owner's subkey has been resolved. */
  decryptField(parsed: ParsedPerUserCiphertext, subkey: Buffer): string {
    const tagStart = parsed.ciphertextWithTag.length - GCM_TAG_LENGTH_BYTES
    const ciphertext = parsed.ciphertextWithTag.subarray(0, tagStart)
    const tag = parsed.ciphertextWithTag.subarray(tagStart)
    const decipher = createDecipheriv('aes-256-gcm', subkey, parsed.iv, { authTagLength: GCM_TAG_LENGTH_BYTES })
    decipher.setAAD(Buffer.from(`field:${parsed.ownerId}`, 'utf8'))
    decipher.setAuthTag(tag)
    return decipher.update(ciphertext, undefined, 'utf8') + decipher.final('utf8')
  }
}
