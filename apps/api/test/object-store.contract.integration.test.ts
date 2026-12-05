// ADR-0123: both adapters against their emulators, the same contract. CI starts MinIO and fake-gcs-server and names
// them in CONTRACT_S3_ENDPOINT and CONTRACT_GCS_ENDPOINT; a driver whose emulator is not named is skipped.
import { CreateBucketCommand, S3Client } from '@aws-sdk/client-s3'
import { Storage } from '@google-cloud/storage'
import { GoogleAuth, PassThroughClient } from 'google-auth-library'
import { randomUUID } from 'node:crypto'
import { describe, it } from 'vitest'
import { DEV_RECEIPT_STORAGE } from '../src/storage/object-store-config.js'
import { GcsObjectStore } from '../src/storage/gcs-object-store.js'
import { S3ObjectStore } from '../src/storage/s3-object-store.js'
import { objectStoreContract } from './support/object-store-contract.js'

const s3Endpoint = process.env.CONTRACT_S3_ENDPOINT
const gcsEndpoint = process.env.CONTRACT_GCS_ENDPOINT

// In CI a missing emulator is a broken job, not a reason to skip: a green run must have tested both adapters.
if (process.env.CI === 'true' && (!s3Endpoint || !gcsEndpoint)) {
  throw new Error('CI runs the object store contract against both emulators: set CONTRACT_S3_ENDPOINT and CONTRACT_GCS_ENDPOINT.')
}

if (s3Endpoint) {
  const bucket = `contract-${randomUUID()}`
  const credentials = {
    accessKeyId: process.env.CONTRACT_S3_ACCESS_KEY_ID ?? DEV_RECEIPT_STORAGE.accessKeyId,
    secretAccessKey: process.env.CONTRACT_S3_SECRET_ACCESS_KEY ?? DEV_RECEIPT_STORAGE.secretAccessKey,
  }
  let created: Promise<unknown> | undefined
  objectStoreContract('S3 (MinIO)', async () => {
    created ??= new S3Client({ region: DEV_RECEIPT_STORAGE.region, endpoint: s3Endpoint, forcePathStyle: true, credentials }).send(new CreateBucketCommand({ Bucket: bucket }))
    await created
    return new S3ObjectStore({ bucket, region: DEV_RECEIPT_STORAGE.region, endpoint: s3Endpoint, forcePathStyle: true, credentials })
  })
} else {
  describe.skip('ObjectStore contract: S3 (MinIO) — CONTRACT_S3_ENDPOINT not set', () => it('skipped', () => {}))
}

if (gcsEndpoint) {
  const bucket = `contract-${randomUUID()}`
  let created: Promise<unknown> | undefined
  objectStoreContract('GCS (fake-gcs-server)', async () => {
    // The emulator takes no credentials; like the adapter, the setup client sends none.
    const authClient = new GoogleAuth({ authClient: new PassThroughClient(), projectId: 'contract' })
    created ??= new Storage({ apiEndpoint: gcsEndpoint, projectId: 'contract', authClient }).createBucket(bucket)
    await created
    return new GcsObjectStore({ bucket, projectId: 'contract', apiEndpoint: gcsEndpoint })
  })
} else {
  describe.skip('ObjectStore contract: GCS (fake-gcs-server) — CONTRACT_GCS_ENDPOINT not set', () => it('skipped', () => {}))
}
