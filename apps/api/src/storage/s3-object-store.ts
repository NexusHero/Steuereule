import { DeleteObjectCommand, GetObjectCommand, ListObjectsV2Command, NoSuchKey, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import type { ListObjectsOptions, ObjectPage, ObjectStore } from './object-store.js'

export interface S3ObjectStoreConfig {
  readonly bucket: string
  readonly region: string
  /** Absent for AWS itself; set for MinIO, Hetzner and any other S3 provider. */
  readonly endpoint?: string | undefined
  readonly forcePathStyle: boolean
  /** Absent: the SDK's own chain (environment, instance role). */
  readonly credentials?: { readonly accessKeyId: string; readonly secretAccessKey: string } | undefined
}

/** The object store over the S3 API (ADR-0123): MinIO in dev, CI and E2E, and any S3 provider in operation. */
export class S3ObjectStore implements ObjectStore {
  private readonly client: S3Client

  constructor(private readonly config: S3ObjectStoreConfig) {
    this.client = new S3Client({
      region: config.region,
      forcePathStyle: config.forcePathStyle,
      ...(config.endpoint !== undefined ? { endpoint: config.endpoint } : {}),
      ...(config.credentials !== undefined ? { credentials: { ...config.credentials } } : {}),
    })
  }

  async put(key: string, body: Buffer): Promise<void> {
    await this.client.send(new PutObjectCommand({ Bucket: this.config.bucket, Key: key, Body: body, ContentType: 'application/octet-stream' }))
  }

  async get(key: string): Promise<Buffer | null> {
    try {
      const result = await this.client.send(new GetObjectCommand({ Bucket: this.config.bucket, Key: key }))
      if (result.Body === undefined) return null
      return Buffer.from(await result.Body.transformToByteArray())
    } catch (error) {
      if (error instanceof NoSuchKey) return null
      throw error
    }
  }

  async delete(key: string): Promise<void> {
    // S3 answers a delete of a missing key with success.
    await this.client.send(new DeleteObjectCommand({ Bucket: this.config.bucket, Key: key }))
  }

  async list(options: ListObjectsOptions): Promise<ObjectPage> {
    const result = await this.client.send(
      new ListObjectsV2Command({ Bucket: this.config.bucket, MaxKeys: options.pageSize, ...(options.pageToken !== undefined ? { ContinuationToken: options.pageToken } : {}) }),
    )
    return {
      objects: (result.Contents ?? []).flatMap((object) => (object.Key !== undefined && object.LastModified !== undefined ? [{ key: object.Key, lastModified: object.LastModified }] : [])),
      ...(result.IsTruncated === true && result.NextContinuationToken !== undefined ? { nextPageToken: result.NextContinuationToken } : {}),
    }
  }
}
