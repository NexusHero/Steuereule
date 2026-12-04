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

export const STORAGE_PORT = Symbol('STORAGE_PORT')

/**
 * The encrypted original receipt files (PDF/JPEG/PNG/WebP). The bytes are encrypted under the owner's DEK and
 * lie in the object store; the row in the database says where and opens them (ADR-0059, ADR-0123). Bucket and
 * database share no transaction: a file is written before its row, and removed after its row is gone, so a
 * failure leaves at most an object without a row, which the orphan sweep removes.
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
  listContentKeys(userId: string): Promise<StoredContentKey[]>
  /** The user's stored files and bytes, for the per-account quota (ADR-0106 D7). */
  usage(userId: string): Promise<StoredReceiptUsage>
  /**
   * Re-stores a file for another owner (guest → account at the first sign-in, API-20). A file is bound to its
   * owner by key and AAD, so it is decrypted and encrypted again into a new object, and the row (joining the
   * caller's transaction) points at it. Answers the old object's key, for the caller to hand to
   * `discardObjects` once its transaction has committed; null when there was no file.
   */
  move(fromUserId: string, toUserId: string, receiptId: string): Promise<string | null>
  /**
   * Removes objects whose rows are gone (after a committed transaction). Never throws: what fails stays for the
   * orphan sweep.
   */
  discardObjects(objectKeys: readonly string[]): Promise<void>
}
