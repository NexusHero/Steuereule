import type { AllowedReceiptMimeType } from './magic-bytes.js'

export interface StoredReceiptMeta {
  readonly mimeType: AllowedReceiptMimeType
  readonly byteLength: number
  readonly contentMac: string
}

export interface StoredReceiptObject {
  readonly meta: StoredReceiptMeta
  readonly buffer: Buffer
}

export interface PutReceiptFileInput {
  readonly userId: string
  readonly receiptId: string
  readonly buffer: Buffer
  readonly mimeType: AllowedReceiptMimeType
}

/** Which stored file has which content key: the per-user keyed HMAC of its plaintext (`contentMac`). */
export interface StoredContentKey {
  readonly receiptId: string
  readonly contentMac: string
}

/** How much one user stores: the number of files and their plaintext bytes (ADR-0106 D7 quota). */
export interface StoredReceiptUsage {
  readonly files: number
  readonly bytes: number
}

/** A file encrypted for its new owner and written into a new object, its row not yet switched (StoragePort.prepareMove). */
export interface PreparedReceiptMove {
  readonly receiptId: string
  readonly fromUserId: string
  /** The object the row names now: discarded once the switch has committed. */
  readonly fromObjectKey: string
  /** The object just written for the new owner. */
  readonly toObjectKey: string
  readonly row: {
    readonly userId: string
    readonly mimeType: string
    readonly byteLength: number
    readonly contentMac: string
    readonly iv: Uint8Array<ArrayBuffer>
    readonly authTag: Uint8Array<ArrayBuffer>
    readonly objectKey: string
    readonly keyVersion: number
  }
}

export const STORAGE_PORT = Symbol('STORAGE_PORT')

/**
 * The encrypted original receipt files (PDF/JPEG/PNG/WebP). The bytes are encrypted under the owner's DEK and
 * lie in the object store; the row in the database says where and opens them (ADR-0059, ADR-0123). Bucket and
 * database share no transaction: a file is written before its row, and removed after its row is gone, so a
 * failure leaves at most an object without a row, which the orphan sweep removes. Every write gets an object key of
 * its own and no write replaces an object, so a row always names the ciphertext its IV and tag belong to.
 */
export interface StoragePort {
  put(input: PutReceiptFileInput): Promise<StoredReceiptMeta>
  /** The decrypted file, or null when there is no row, no key (crypto-shredded) or no object behind the row. */
  get(userId: string, receiptId: string): Promise<StoredReceiptObject | null>
  /** Deletes the row, then the object; an object that cannot be removed now is left to the orphan sweep. */
  delete(userId: string, receiptId: string): Promise<boolean>
  getMeta(userId: string, receiptId: string): Promise<StoredReceiptMeta | null>
  /**
   * The content keys of all the user's files (ADR-0097 §7), to recognise the same document uploaded again.
   * The key is an HMAC of the plaintext under a key derived from the user's DEK: equal for equal content of
   * one user, unrelated across users, and gone with the DEK on crypto-shredding.
   */
  findOriginal(userId: string, bytes: Buffer): Promise<string | null>
  listContentKeys(userId: string): Promise<StoredContentKey[]>
  /** The user's stored files and bytes, for the per-account quota (ADR-0106 D7). */
  usage(userId: string): Promise<StoredReceiptUsage>
  /**
   * Re-stores a file for another owner (guest → account at the first sign-in, API-20), first half, outside any
   * transaction: a file is bound to its owner by key and AAD, so it is decrypted and encrypted again into a new
   * object. Null when the old owner has no file that can be opened. The bucket is not written while a database
   * transaction is held open.
   */
  prepareMove(fromUserId: string, toUserId: string, receiptId: string): Promise<PreparedReceiptMove | null>
  /**
   * Second half, inside the caller's transaction: points the row at the new object, if it still names the object
   * the preparation read. False when another takeover moved it meanwhile; the prepared object then belongs to no
   * row and the orphan sweep removes it. After the commit the caller discards `fromObjectKey`.
   */
  commitMove(prepared: PreparedReceiptMove): Promise<boolean>
  /**
   * Removes objects whose rows are gone (after a committed transaction). Never throws: what fails stays for the
   * orphan sweep.
   */
  discardObjects(objectKeys: readonly string[]): Promise<void>
}
