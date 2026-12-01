// AES-GCM accepts a shortened authentication tag unless the decipher is told the tag length. Node 24, which the API
// runs on (apps/api/Dockerfile) and CI tests with, verifies a tag cut to its first 4 bytes and only warns (DEP0182):
// whoever can change a stored ciphertext then needs about 2^32 tries instead of 2^128 to make it pass. Every
// decryption here takes the full 16-byte tag only. Node 26 refuses short tags itself; these tests pin it for any runtime.
import { describe, expect, it } from 'vitest'
import { InMemoryUserKeyStore } from './fakes/in-memory-user-key-store.js'
import { parsePerUserCiphertext, PerUserFieldKeyRing } from '../src/keystore/per-user-field-encryption.js'
import { EnvelopeCryptoService } from '../src/receipt/storage/envelope-crypto.service.js'
import { RunEventCipher } from '../src/run-log/run-event-cipher.js'

const SHORT = 4

/** A wrapped DEK (`v1.iv.tag.ciphertext`) whose tag keeps only its first bytes: a valid prefix of the real tag. */
function withShortTag(wrappedDek: string): string {
  const [version, iv, tag, ciphertext] = wrappedDek.split('.')
  return [version, iv, Buffer.from(tag!, 'base64').subarray(0, SHORT).toString('base64'), ciphertext].join('.')
}

describe('AES-GCM decryption refuses a shortened tag', () => {
  it('receipt envelope: the content tag', () => {
    const crypto = new EnvelopeCryptoService()
    const wrappedDek = crypto.generateWrappedDek('user-a', 1)
    const sealed = crypto.encryptForUser({ userId: 'user-a', receiptId: 'rec-1', wrappedDek, keyVersion: 1, plainBytes: Buffer.from('%PDF-1.7 x') })
    const open = (authTag: Buffer) => crypto.decryptForUser({ userId: 'user-a', receiptId: 'rec-1', wrappedDek, keyVersion: 1, iv: sealed.iv, authTag, cipherBytes: sealed.cipherBytes })
    expect(open(Buffer.from(sealed.authTag)).toString()).toBe('%PDF-1.7 x')
    expect(() => open(Buffer.from(sealed.authTag).subarray(0, SHORT))).toThrow()
  })

  it('receipt envelope: the wrapped DEK', () => {
    const crypto = new EnvelopeCryptoService()
    const wrappedDek = crypto.generateWrappedDek('user-a', 1)
    const sealed = crypto.encryptForUser({ userId: 'user-a', receiptId: 'rec-1', wrappedDek, keyVersion: 1, plainBytes: Buffer.from('x') })
    expect(() =>
      crypto.decryptForUser({ userId: 'user-a', receiptId: 'rec-1', wrappedDek: withShortTag(wrappedDek), keyVersion: 1, iv: sealed.iv, authTag: sealed.authTag, cipherBytes: sealed.cipherBytes }),
    ).toThrow()
  })

  it('per-user field keys: the wrapped DEK in the keystore', async () => {
    const store = new InMemoryUserKeyStore()
    const ring = new PerUserFieldKeyRing({ keyStore: store, masterKeysProvider: () => ({ current: Buffer.alloc(32, 7), previous: [] }) })
    await store.createIfAbsent('user-a', { wrappedDek: withShortTag(ring.generateWrappedDek('user-a', 1)), keyVersion: 1 })
    await expect(ring.getOrCreateSubkey('user-a')).rejects.toThrow()
  })

  it('per-user field keys: a field whose payload is only a shortened tag', async () => {
    const ring = new PerUserFieldKeyRing({ keyStore: new InMemoryUserKeyStore(), masterKeysProvider: () => ({ current: Buffer.alloc(32, 7), previous: [] }) })
    const { ownerId, subkey } = await ring.getOrCreateSubkey('user-a')
    const sealed = ring.encryptField('', ownerId, subkey)
    expect(ring.decryptField(parsePerUserCiphertext(sealed)!, subkey)).toBe('')
    const parts = sealed.split('.')
    parts[4] = Buffer.from(parts[4]!, 'base64url').subarray(0, SHORT).toString('base64url')
    expect(() => ring.decryptField(parsePerUserCiphertext(parts.join('.'))!, subkey)).toThrow()
  })

  it('run log: a sealed entry opens only with its full tag', () => {
    const cipher = new RunEventCipher({ encryptionKey: 'k1.aesgcm256.MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=', decryptionKeys: [] }, 'test')
    const sealed = cipher.seal('event', 'run-1')
    expect(cipher.open(sealed, 'run-1')).toBe('event')
    const raw = Buffer.from(sealed.slice('v1.'.length), 'base64')
    expect(cipher.open(`v1.${raw.subarray(0, 12 + SHORT).toString('base64')}`, 'run-1')).toBeNull()
  })
})
