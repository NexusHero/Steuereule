import { describe, expect, it } from 'vitest'
import { DEV_RECEIPT_STORAGE, resolveReceiptStorageConfig } from '../src/storage/object-store-config.js'

describe('the receipt store configuration (ADR-0123)', () => {
  it('outside production defaults to the MinIO of docker-compose', () => {
    expect(resolveReceiptStorageConfig({ NODE_ENV: 'development' })).toEqual({
      driver: 's3',
      bucket: DEV_RECEIPT_STORAGE.bucket,
      region: DEV_RECEIPT_STORAGE.region,
      endpoint: DEV_RECEIPT_STORAGE.endpoint,
      forcePathStyle: true,
      credentials: { accessKeyId: DEV_RECEIPT_STORAGE.accessKeyId, secretAccessKey: DEV_RECEIPT_STORAGE.secretAccessKey },
    })
  })

  it('production names driver and bucket itself; nothing falls back', () => {
    expect(() => resolveReceiptStorageConfig({ NODE_ENV: 'production', RECEIPT_STORAGE_BUCKET: 'b' })).toThrow(/RECEIPT_STORAGE_DRIVER/)
    expect(() => resolveReceiptStorageConfig({ NODE_ENV: 'production', RECEIPT_STORAGE_DRIVER: 'gcs' })).toThrow(/RECEIPT_STORAGE_BUCKET/)
  })

  it('on Cloud Run: GCS with the service identity, no key and no endpoint', () => {
    expect(resolveReceiptStorageConfig({ NODE_ENV: 'production', RECEIPT_STORAGE_DRIVER: 'gcs', RECEIPT_STORAGE_BUCKET: 'steuereule-prod-receipts' })).toEqual({
      driver: 'gcs',
      bucket: 'steuereule-prod-receipts',
      projectId: undefined,
      apiEndpoint: undefined,
    })
  })

  it('S3 in production takes no dev default: virtual-hosted style and the SDK credential chain unless named', () => {
    expect(resolveReceiptStorageConfig({ NODE_ENV: 'production', RECEIPT_STORAGE_DRIVER: 's3', RECEIPT_STORAGE_BUCKET: 'b' })).toEqual({
      driver: 's3',
      bucket: 'b',
      region: DEV_RECEIPT_STORAGE.region,
      endpoint: undefined,
      forcePathStyle: false,
      credentials: undefined,
    })
  })

  it('refuses an unknown driver, half a key pair and a flag that is not a boolean', () => {
    expect(() => resolveReceiptStorageConfig({ RECEIPT_STORAGE_DRIVER: 'azure' })).toThrow(/unknown/)
    expect(() => resolveReceiptStorageConfig({ NODE_ENV: 'production', RECEIPT_STORAGE_DRIVER: 's3', RECEIPT_STORAGE_BUCKET: 'b', RECEIPT_STORAGE_S3_ACCESS_KEY_ID: 'id' })).toThrow(/together/)
    expect(() => resolveReceiptStorageConfig({ RECEIPT_STORAGE_S3_FORCE_PATH_STYLE: 'yes' })).toThrow(/"true" or "false"/)
  })
})
