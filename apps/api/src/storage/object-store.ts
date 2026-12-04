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
  /** One page of all objects in key order; `pageToken` continues where the last page ended. */
  list(options: ListObjectsOptions): Promise<ObjectPage>
}

export interface ListObjectsOptions {
  readonly pageToken?: string | undefined
  readonly pageSize: number
}

export interface ListedObject {
  readonly key: string
  readonly lastModified: Date
}

export interface ObjectPage {
  readonly objects: readonly ListedObject[]
  /** Absent on the last page. */
  readonly nextPageToken?: string | undefined
}

export const OBJECT_STORE = Symbol('OBJECT_STORE')

/** Where the file of a Beleg lives: under its owner, so a guest's file gets a new key when it moves (ADR-0123 §3). */
export function receiptObjectKey(userId: string, receiptId: string): string {
  return `${userId}/${receiptId}`
}
