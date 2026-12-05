import { GcsObjectStore } from './gcs-object-store.js'
import type { ObjectStore } from './object-store.js'
import { S3ObjectStore } from './s3-object-store.js'

/** Outside production the store defaults to the MinIO of docker-compose.yml, so dev, CI and E2E need no setup. */
export const DEV_RECEIPT_STORAGE = {
  bucket: 'steuereule-receipts',
  endpoint: 'http://localhost:9000',
  region: 'eu-central-1',
  accessKeyId: 'steuereule',
  secretAccessKey: 'steuereule-dev-secret',
} as const

export type ReceiptStorageConfig =
  | {
      readonly driver: 's3'
      readonly bucket: string
      readonly region: string
      readonly endpoint?: string | undefined
      readonly forcePathStyle: boolean
      readonly credentials?: { readonly accessKeyId: string; readonly secretAccessKey: string } | undefined
    }
  | { readonly driver: 'gcs'; readonly bucket: string; readonly projectId?: string | undefined; readonly apiEndpoint?: string | undefined }

/** A value as set: trimmed, and an empty one counts as unset. */
function given(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  return trimmed === undefined || trimmed === '' ? undefined : trimmed
}

function flag(value: string | undefined, name: string): boolean | undefined {
  if (value === undefined) return undefined
  if (value === 'true') return true
  if (value === 'false') return false
  throw new Error(`${name} must be "true" or "false".`)
}

/**
 * The receipt store from the environment (ADR-0123). Production names driver and bucket itself; a missing or
 * unknown value stops the start, there is no fallback to another store.
 */
export function resolveReceiptStorageConfig(env: NodeJS.ProcessEnv = process.env): ReceiptStorageConfig {
  const production = env.NODE_ENV === 'production'
  const driver = given(env.RECEIPT_STORAGE_DRIVER) ?? (production ? undefined : 's3')
  const bucket = given(env.RECEIPT_STORAGE_BUCKET) ?? (production ? undefined : DEV_RECEIPT_STORAGE.bucket)
  if (driver === undefined) throw new Error('RECEIPT_STORAGE_DRIVER must be set in production ("s3" or "gcs", ADR-0123).')
  if (bucket === undefined) throw new Error('RECEIPT_STORAGE_BUCKET must be set in production (ADR-0123).')

  if (driver === 'gcs') {
    return { driver, bucket, projectId: given(env.RECEIPT_STORAGE_GCS_PROJECT_ID), apiEndpoint: given(env.RECEIPT_STORAGE_GCS_API_ENDPOINT) }
  }
  if (driver !== 's3') throw new Error(`RECEIPT_STORAGE_DRIVER "${driver}" is unknown; it is "s3" or "gcs" (ADR-0123).`)

  const endpoint = given(env.RECEIPT_STORAGE_S3_ENDPOINT) ?? (production ? undefined : DEV_RECEIPT_STORAGE.endpoint)
  const accessKeyId = given(env.RECEIPT_STORAGE_S3_ACCESS_KEY_ID) ?? (production ? undefined : DEV_RECEIPT_STORAGE.accessKeyId)
  const secretAccessKey = given(env.RECEIPT_STORAGE_S3_SECRET_ACCESS_KEY) ?? (production ? undefined : DEV_RECEIPT_STORAGE.secretAccessKey)
  if ((accessKeyId === undefined) !== (secretAccessKey === undefined)) {
    throw new Error('RECEIPT_STORAGE_S3_ACCESS_KEY_ID and RECEIPT_STORAGE_S3_SECRET_ACCESS_KEY are set together or not at all.')
  }
  return {
    driver,
    bucket,
    region: given(env.RECEIPT_STORAGE_S3_REGION) ?? DEV_RECEIPT_STORAGE.region,
    endpoint,
    // MinIO and most providers other than AWS serve the bucket in the path, not as a subdomain.
    forcePathStyle: flag(given(env.RECEIPT_STORAGE_S3_FORCE_PATH_STYLE), 'RECEIPT_STORAGE_S3_FORCE_PATH_STYLE') ?? !production,
    credentials: accessKeyId !== undefined && secretAccessKey !== undefined ? { accessKeyId, secretAccessKey } : undefined,
  }
}

export function createObjectStore(config: ReceiptStorageConfig): ObjectStore {
  return config.driver === 'gcs'
    ? new GcsObjectStore({ bucket: config.bucket, projectId: config.projectId, apiEndpoint: config.apiEndpoint })
    : new S3ObjectStore({ bucket: config.bucket, region: config.region, endpoint: config.endpoint, forcePathStyle: config.forcePathStyle, credentials: config.credentials })
}
