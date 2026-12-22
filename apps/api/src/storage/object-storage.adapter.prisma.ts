import { Inject, Injectable, Logger } from '@nestjs/common'
import { USER_KEY_STORE, type UserKeyStore, type WrappedUserKey } from '../keystore/user-key-store.js'
import { ENCRYPTED_PRISMA, type EncryptedPrismaClient } from '../prisma/encrypted-prisma.provider.js'
import { EnvelopeCryptoService } from './envelope-crypto.service.js'
import type { AllowedReceiptMimeType } from './magic-bytes.js'
import { OBJECT_STORE, receiptObjectKey, type ObjectStore } from './object-store.js'
import type { PreparedReceiptMove, PutReceiptFileInput, StoragePort, StoredContentKey, StoredReceiptMeta, StoredReceiptObject, StoredReceiptUsage } from './storage.port.js'

/**
 * Prisma types bytes as `Uint8Array<ArrayBuffer>`, which a Node Buffer is at runtime (never shared memory); the
 * cast keeps the 12-byte IV and 16-byte tag from being copied once more.
 */
const asBytes = (buffer: Buffer): Uint8Array<ArrayBuffer> => buffer as Uint8Array<ArrayBuffer>

interface WrittenObject {
  readonly objectKey: string
  readonly keyVersion: number
  readonly contentMac: string
  readonly iv: Buffer
  readonly authTag: Buffer
}

/**
 * The receipt files in the object store, their rows in the database (ADR-0123). The order of the writes is what
 * keeps the two consistent without a shared transaction: the object first, then the row that points at it; on
 * removal the row first, then the object. A failure in between leaves an object no row points at, never a row
 * whose object was removed; the orphan sweep (orphan-object-sweep.ts) clears those.
 */
@Injectable()
export class ObjectStorageReceiptAdapter implements StoragePort {
  private readonly logger = new Logger(ObjectStorageReceiptAdapter.name)

  constructor(
    @Inject(ENCRYPTED_PRISMA) private readonly prisma: EncryptedPrismaClient,
    @Inject(EnvelopeCryptoService) private readonly crypto: EnvelopeCryptoService,
    @Inject(USER_KEY_STORE) private readonly keys: UserKeyStore,
    @Inject(OBJECT_STORE) private readonly objects: ObjectStore,
  ) {}

  private async ensureUserKey(userId: string): Promise<WrappedUserKey> {
    const existing = await this.keys.find(userId)
    if (existing !== null) return existing
    const keyVersion = 1
    return this.keys.createIfAbsent(userId, { wrappedDek: this.crypto.generateWrappedDek(userId, keyVersion), keyVersion })
  }

  async findOriginal(userId: string, bytes: Buffer) {
    const key = await this.keys.find(userId)
    if (!key) return null
    const contentMac = this.crypto.contentKeyForUser(userId, key, bytes)
    const row = await this.prisma.receiptFile.findFirst({
      where: { userId, contentMac }, orderBy: [{ createdAt: 'asc' }, { receiptId: 'asc' }], select: { receiptId: true },
    })
    return row?.receiptId ?? null
  }

  async put(input: PutReceiptFileInput): Promise<StoredReceiptMeta> {
    const written = await this.writeObject(input.userId, input.receiptId, input.buffer)
    // A new row only: a Beleg gets its file once. A second write for the same Beleg fails here and leaves its
    // object to the orphan sweep; the object the existing row names is untouched.
    await this.prisma.receiptFile.create({ data: { receiptId: input.receiptId, ...this.rowOf(input.userId, input.mimeType, input.buffer.length, written) } })
    return { mimeType: input.mimeType, byteLength: input.buffer.length, contentMac: written.contentMac }
  }

  /** Encrypts the file for its owner and writes it under a key of its own; nothing in the database yet. */
  private async writeObject(userId: string, receiptId: string, plainBytes: Buffer): Promise<WrittenObject> {
    const { wrappedDek, keyVersion } = await this.ensureUserKey(userId)
    const encrypted = this.crypto.encryptForUser({ userId, receiptId, wrappedDek, keyVersion, plainBytes })
    const objectKey = receiptObjectKey(userId, receiptId)
    await this.objects.put(objectKey, encrypted.cipherBytes)
    return { objectKey, keyVersion, contentMac: encrypted.contentMac, iv: encrypted.iv, authTag: encrypted.authTag }
  }

  private rowOf(userId: string, mimeType: string, byteLength: number, written: WrittenObject) {
    return {
      // The row belongs to whoever it is encrypted for.
      userId,
      mimeType,
      byteLength,
      contentMac: written.contentMac,
      iv: asBytes(written.iv),
      authTag: asBytes(written.authTag),
      objectKey: written.objectKey,
      keyVersion: written.keyVersion,
    }
  }

  async usage(userId: string): Promise<StoredReceiptUsage> {
    const total = await this.prisma.receiptFile.aggregate({ where: { userId }, _count: { _all: true }, _sum: { byteLength: true } })
    return { files: total._count._all, bytes: total._sum.byteLength ?? 0 }
  }

  async get(userId: string, receiptId: string): Promise<StoredReceiptObject | null> {
    const [fileRow, keyRow] = await Promise.all([this.prisma.receiptFile.findFirst({ where: { receiptId, userId } }), this.keys.find(userId)])
    // Without the row or the user's DEK (crypto-shredding) the file cannot be opened.
    if (fileRow === null || keyRow === null) return null
    // A row whose object is gone: a database restored to a point before the object was deleted (ADR-0123 §6).
    const cipherBytes = await this.objects.get(fileRow.objectKey)
    if (cipherBytes === null) return null

    const plainBytes = this.crypto.decryptForUser({
      userId,
      receiptId,
      wrappedDek: keyRow.wrappedDek,
      keyVersion: fileRow.keyVersion,
      iv: fileRow.iv,
      authTag: fileRow.authTag,
      cipherBytes,
    })
    return {
      meta: { mimeType: fileRow.mimeType as AllowedReceiptMimeType, byteLength: fileRow.byteLength, contentMac: fileRow.contentMac },
      buffer: plainBytes,
    }
  }

  async getMeta(userId: string, receiptId: string): Promise<StoredReceiptMeta | null> {
    const fileRow = await this.prisma.receiptFile.findFirst({ where: { receiptId, userId }, select: { mimeType: true, byteLength: true, contentMac: true } })
    if (fileRow === null) return null
    return { mimeType: fileRow.mimeType as AllowedReceiptMimeType, byteLength: fileRow.byteLength, contentMac: fileRow.contentMac }
  }

  async listContentKeys(userId: string): Promise<StoredContentKey[]> {
    return this.prisma.receiptFile.findMany({ where: { userId }, select: { receiptId: true, contentMac: true } })
  }

  async prepareMove(fromUserId: string, toUserId: string, receiptId: string): Promise<PreparedReceiptMove | null> {
    const fileRow = await this.prisma.receiptFile.findFirst({ where: { receiptId, userId: fromUserId }, select: { objectKey: true } })
    if (fileRow === null) return null
    const stored = await this.get(fromUserId, receiptId)
    // The row is there but the file cannot be opened (no key, no object): nothing to carry over; the row moves
    // with the receipt and keeps answering "file missing".
    if (stored === null) return null
    const written = await this.writeObject(toUserId, receiptId, stored.buffer)
    return { receiptId, fromUserId, fromObjectKey: fileRow.objectKey, toObjectKey: written.objectKey, row: this.rowOf(toUserId, stored.meta.mimeType, stored.buffer.length, written) }
  }

  async commitMove(prepared: PreparedReceiptMove): Promise<boolean> {
    // Only the row this move read: one that another takeover switched meanwhile names another object and is left as it is.
    const { count } = await this.prisma.receiptFile.updateMany({
      where: { receiptId: prepared.receiptId, userId: prepared.fromUserId, objectKey: prepared.fromObjectKey },
      data: prepared.row,
    })
    return count === 1
  }

  async delete(userId: string, receiptId: string): Promise<boolean> {
    const fileRow = await this.prisma.receiptFile.findFirst({ where: { receiptId, userId }, select: { objectKey: true } })
    if (fileRow === null) return false
    const { count } = await this.prisma.receiptFile.deleteMany({ where: { receiptId, userId } })
    await this.discardObjects([fileRow.objectKey])
    return count > 0
  }

  async discardObjects(objectKeys: readonly string[]): Promise<void> {
    for (const key of objectKeys) {
      try {
        await this.objects.delete(key)
      } catch (error) {
        // The row is gone already; the object is unreadable without it and the orphan sweep removes it.
        this.logger.warn(`Receipt object not removed, left to the orphan sweep: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
  }
}
