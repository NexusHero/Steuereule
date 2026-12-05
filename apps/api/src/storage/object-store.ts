import { randomUUID } from 'node:crypto'

/**
 * A bucket of opaque objects (ADR-0123). It only ever sees ciphertext: what is put here was encrypted under the
 * owner's DEK before (ADR-0059), and the row that opens it lives in the database. Two implementations exist, S3
 * (MinIO locally and in CI, any S3 provider) and Google Cloud Storage (Cloud Run); both pass the same contract test.
 */
export interface ObjectStore {
  /** Writes or replaces the object. Resolves only once the store has accepted it. */
  put(key: string, body: Buffer): Promise<void>
  /** The object's bytes, or null when there is none under the key. */
  get(key: string): Promise<Buffer | null>
  /** Removes the object; removing one that is not there is no error. */
  delete(key: string): Promise<void>
  /**
   * One page of the objects in key order, beginning after `startAfter` (every key that sorts after it, the keys it
   * is a prefix of included). The next page begins after the last key of this one.
   */
  list(options: ListObjectsOptions): Promise<ObjectPage>
}

export interface ListObjectsOptions {
  readonly startAfter?: string | undefined
  readonly pageSize: number
}

export interface ListedObject {
  readonly key: string
  readonly lastModified: Date
}

export interface ObjectPage {
  readonly objects: readonly ListedObject[]
  /** More objects follow the last one of this page. */
  readonly truncated: boolean
}

export const OBJECT_STORE = Symbol('OBJECT_STORE')

/**
 * Where one write of a Beleg's file lives: under its owner and the Beleg, with a part of its own for every write
 * (ADR-0123 §3). No write ever replaces an object, so a row can only name an object that holds exactly the
 * ciphertext its IV and tag were made for, whatever runs at the same time.
 */
export function receiptObjectKey(userId: string, receiptId: string, write: string = randomUUID()): string {
  return `${userId}/${receiptId}/${write}`
}
