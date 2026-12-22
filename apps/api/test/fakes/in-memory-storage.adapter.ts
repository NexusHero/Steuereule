import { EnvelopeCryptoService } from '../../src/storage/envelope-crypto.service.js'
import { InMemoryUserKeyStore } from './in-memory-user-key-store.js'
import type { PreparedReceiptMove, PutReceiptFileInput, StoragePort, StoredContentKey, StoredReceiptMeta, StoredReceiptObject } from '../../src/storage/storage.port.js'

interface StoredEntry {
  userId: string
  receiptId: string
  mimeType: PutReceiptFileInput['mimeType']
  byteLength: number
  contentMac: string
  iv: Buffer
  authTag: Buffer
  cipherBytes: Buffer
  keyVersion: number
}

/**
 * Stateful in-memory envelope-encrypted storage fake for fast unit tests.
 * Uses real AES-256-GCM + per-user DEK wrapping so crypto-shredding tests work realistically.
 */
export class InMemoryStorageAdapter implements StoragePort {
  private readonly crypto = new EnvelopeCryptoService()
  private readonly blobs = new Map<string, StoredEntry>()

  constructor(readonly keys: InMemoryUserKeyStore = new InMemoryUserKeyStore()) {}

  private key(userId: string, receiptId: string): string {
    return `${userId}:${receiptId}`
  }

  async findOriginal(userId: string, bytes: Buffer) {
    const key = await this.keys.find(userId)
    if (!key) return null
    const mac = this.crypto.contentKeyForUser(userId, key, bytes)
    return (await this.listContentKeys(userId)).find(row => row.contentMac === mac)?.receiptId ?? null
  }

  async put(input: PutReceiptFileInput): Promise<StoredReceiptMeta> {
    const userKey =
      (await this.keys.find(input.userId)) ??
      (await this.keys.createIfAbsent(input.userId, {
        wrappedDek: this.crypto.generateWrappedDek(input.userId, 1),
        keyVersion: 1,
      }))

    const encrypted = this.crypto.encryptForUser({
      userId: input.userId,
      receiptId: input.receiptId,
      wrappedDek: userKey.wrappedDek,
      keyVersion: userKey.keyVersion,
      plainBytes: input.buffer,
    })

    this.blobs.set(this.key(input.userId, input.receiptId), {
      userId: input.userId,
      receiptId: input.receiptId,
      mimeType: input.mimeType,
      byteLength: input.buffer.length,
      contentMac: encrypted.contentMac,
      iv: encrypted.iv,
      authTag: encrypted.authTag,
      cipherBytes: encrypted.cipherBytes,
      keyVersion: userKey.keyVersion,
    })

    return {
      mimeType: input.mimeType,
      byteLength: input.buffer.length,
      contentMac: encrypted.contentMac,
    }
  }

  async get(userId: string, receiptId: string): Promise<StoredReceiptObject | null> {
    const entry = this.blobs.get(this.key(userId, receiptId))
    const userKey = await this.keys.find(userId)
    if (!entry || !userKey) return null

    const buffer = this.crypto.decryptForUser({
      userId,
      receiptId,
      wrappedDek: userKey.wrappedDek,
      keyVersion: entry.keyVersion,
      iv: entry.iv,
      authTag: entry.authTag,
      cipherBytes: entry.cipherBytes,
    })

    return {
      meta: {
        mimeType: entry.mimeType,
        byteLength: entry.byteLength,
        contentMac: entry.contentMac,
      },
      buffer,
    }
  }

  async getMeta(userId: string, receiptId: string): Promise<StoredReceiptMeta | null> {
    const entry = this.blobs.get(this.key(userId, receiptId))
    if (!entry) return null
    return { mimeType: entry.mimeType, byteLength: entry.byteLength, contentMac: entry.contentMac }
  }

  async listContentKeys(userId: string): Promise<StoredContentKey[]> {
    return [...this.blobs.values()].filter((e) => e.userId === userId).map((e) => ({ receiptId: e.receiptId, contentMac: e.contentMac }))
  }

  async usage(userId: string): Promise<{ files: number; bytes: number }> {
    const mine = [...this.blobs.values()].filter((e) => e.userId === userId)
    return { files: mine.length, bytes: mine.reduce((sum, e) => sum + e.byteLength, 0) }
  }

  async delete(userId: string, receiptId: string): Promise<boolean> {
    return this.blobs.delete(this.key(userId, receiptId))
  }

  /** Prepared moves whose row was not switched yet, by the key of their new entry. */
  private readonly prepared = new Map<string, StoredEntry>()

  /** As the object-storage adapter: decrypted and encrypted again for the new owner, nothing switched yet. */
  async prepareMove(fromUserId: string, toUserId: string, receiptId: string): Promise<PreparedReceiptMove | null> {
    const stored = await this.get(fromUserId, receiptId)
    if (stored === null) return null
    const meta = await this.put({ userId: toUserId, receiptId, buffer: stored.buffer, mimeType: stored.meta.mimeType })
    const toKey = this.key(toUserId, receiptId)
    const entry = this.blobs.get(toKey)!
    // Not the account's until the switch: kept aside like an object no row names yet.
    this.blobs.delete(toKey)
    this.prepared.set(toKey, entry)
    return {
      receiptId,
      fromUserId,
      fromObjectKey: this.key(fromUserId, receiptId),
      toObjectKey: toKey,
      row: { userId: toUserId, mimeType: meta.mimeType, byteLength: meta.byteLength, contentMac: meta.contentMac, iv: entry.iv as Uint8Array<ArrayBuffer>, authTag: entry.authTag as Uint8Array<ArrayBuffer>, objectKey: toKey, keyVersion: entry.keyVersion },
    }
  }

  async commitMove(prepared: PreparedReceiptMove): Promise<boolean> {
    const entry = this.prepared.get(prepared.toObjectKey)
    if (entry === undefined || !this.blobs.has(prepared.fromObjectKey)) return false
    this.prepared.delete(prepared.toObjectKey)
    this.blobs.set(prepared.toObjectKey, entry)
    return true
  }

  async discardObjects(objectKeys: readonly string[]): Promise<void> {
    for (const key of objectKeys) {
      this.blobs.delete(key)
      this.prepared.delete(key)
    }
  }

  /** Simulates Art. 17 crypto-shredding: deletes per-user DEK while leaving raw ciphertext blobs intact. */
  async cryptoShredUser(userId: string): Promise<void> {
    await this.keys.destroy(userId)
  }

  /** Exposes raw ciphertext entry so tests can assert plaintext bytes are absent at rest. */
  rawEntryForTest(userId: string, receiptId: string): StoredEntry | null {
    return this.blobs.get(this.key(userId, receiptId)) ?? null
  }
}
