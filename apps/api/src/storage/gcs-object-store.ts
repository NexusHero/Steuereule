import { Storage, type Bucket } from '@google-cloud/storage'
import type { ListObjectsOptions, ObjectPage, ObjectStore } from './object-store.js'

export interface GcsObjectStoreConfig {
  readonly bucket: string
  readonly projectId?: string | undefined
  /** Only for the fake-gcs-server emulator; on Cloud Run the client talks to Google with the service's identity. */
  readonly apiEndpoint?: string | undefined
}

const NOT_FOUND = 404

function isNotFound(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && (error as { code: unknown }).code === NOT_FOUND
}

/**
 * The object store over Google Cloud Storage (ADR-0123). Credentials come from the runtime (Application Default
 * Credentials: the Cloud Run service account); no key is stored anywhere.
 */
export class GcsObjectStore implements ObjectStore {
  private readonly bucket: Bucket

  constructor(config: GcsObjectStoreConfig) {
    const storage = new Storage({
      ...(config.projectId !== undefined ? { projectId: config.projectId } : {}),
      // The emulator takes no credentials; the client then skips authentication.
      ...(config.apiEndpoint !== undefined ? { apiEndpoint: config.apiEndpoint, useAuthWithCustomEndpoint: false } : {}),
    })
    this.bucket = storage.bucket(config.bucket)
  }

  async put(key: string, body: Buffer): Promise<void> {
    // One request with the whole body: the files are at most 10 MiB (ADR-0106), a resumable session buys nothing.
    await this.bucket.file(key).save(body, { resumable: false, contentType: 'application/octet-stream' })
  }

  async get(key: string): Promise<Buffer | null> {
    try {
      const [bytes] = await this.bucket.file(key).download()
      return bytes
    } catch (error) {
      if (isNotFound(error)) return null
      throw error
    }
  }

  async delete(key: string): Promise<void> {
    await this.bucket.file(key).delete({ ignoreNotFound: true })
  }

  async list(options: ListObjectsOptions): Promise<ObjectPage> {
    const [files, next] = await this.bucket.getFiles({
      autoPaginate: false,
      maxResults: options.pageSize,
      ...(options.pageToken !== undefined ? { pageToken: options.pageToken } : {}),
    })
    const pageToken = (next as { pageToken?: string } | null | undefined)?.pageToken
    return {
      objects: files.flatMap((file) => {
        const updated = file.metadata.updated
        return updated === undefined ? [] : [{ key: file.name, lastModified: new Date(updated) }]
      }),
      ...(pageToken !== undefined ? { nextPageToken: pageToken } : {}),
    }
  }
}
