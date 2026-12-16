import { decryptStringSync, encryptStringSync, generateKey } from '@47ng/cloak'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parsePerUserCiphertext, PerUserFieldKeyRing } from '../src/keystore/per-user-field-encryption.js'
import { rotationKeys, type RotationStore } from '../src/prisma/field-key-rotation.js'
import { backfillTaxMoney } from '../src/prisma/tax-money-backfill.js'
import { InMemoryUserKeyStore } from './fakes/in-memory-user-key-store.js'

const keys = rotationKeys({ encryptionKey: generateKey(), decryptionKeys: [] })
const seal = (value: string) => encryptStringSync(value, keys.encryptionKey)
const read = (value: string) => decryptStringSync(value, keys.encryptionKey)
type RecordRow = Record<string, string>

function fixture(model: string, values: RecordRow[], conflict = false) {
  const store: RotationStore = {
    page: async (target, after) => target.model === model && after === null
      ? values.map((value, i) => ({ id: String(i), userId: 'owner', ...value })) : [],
    write: async (target, id, updates) => {
      if (conflict) return false
      const row = values[Number(id)]!
      for (const [column, change] of Object.entries(updates)) {
        expect(target.columns).toContain(column)
        expect(row[column]).toBe(change.from)
        row[column] = change.to
      }
      return true
    },
  }
  return store
}

describe('encrypted tax money backfill', () => {
  beforeEach(() => { vi.stubEnv('TAX_MONEY_STORAGE', 'minor-v1') })
  afterEach(() => { vi.unstubAllEnvs() })

  it('refuses --apply in the mixed-reader release but permits a read-only inventory', async () => {
    vi.stubEnv('TAX_MONEY_STORAGE', undefined)
    const row = { lohnsteuer: seal('123.45') }
    const store = fixture('Lstb', [row])
    await expect(backfillTaxMoney(store, keys, { apply: true })).rejects.toThrow('TAX_MONEY_STORAGE')
    expect(await backfillTaxMoney(store, keys)).toMatchObject({ pending: 1, changed: 0 })
    expect(read(row.lohnsteuer)).toBe('123.45')
  })
  it('previews without writes, migrates exact amounts and never rescales them', async () => {
    const row = { lohnsteuer: seal('100'), bruttoarbeitslohn: seal('900.01'), sozialversicherung: seal('unklar') }
    const before = { ...row }
    const store = fixture('Lstb', [row])
    expect(await backfillTaxMoney(store, keys)).toMatchObject({ scanned: 1, pending: 1, changed: 0 })
    expect(row).toEqual(before)
    expect(await backfillTaxMoney(store, keys, { apply: true })).toMatchObject({ changed: 1 })
    expect(read(row.lohnsteuer)).toBe('ct1:10000')
    expect(read(row.bruttoarbeitslohn)).toBe('ct1:90001')
    expect(row.sozialversicherung).toBe(before.sozialversicherung)
    const once = { ...row }
    expect(await backfillTaxMoney(store, keys, { apply: true })).toMatchObject({ changed: 0, unreadable: 0 })
    expect(row).toEqual(once)
  })

  it('counts invalid depreciation data as a shape error without changing the encrypted row', async () => {
    const row = { sonderAfa: seal('{"byYear":{"2025":-100}}') }
    const before = row.sonderAfa
    expect(await backfillTaxMoney(fixture('FixedAsset', [row]), keys, { apply: true })).toMatchObject({
      unreadable: 1, changed: 0, failures: { 'FixedAsset.shape': 1 },
    })
    expect(row.sonderAfa).toBe(before)
  })

  it('skips an entire row on a wrong unit, unknown key, invalid precision or concurrent edit', async () => {
    const rows = ['rp1:100', '999.001', 'plain'].map(v => ({ lohnsteuer: v === 'plain' ? v : seal(v), bruttoarbeitslohn: seal('20') }))
    const before = structuredClone(rows)
    expect(await backfillTaxMoney(fixture('Lstb', rows), keys, { apply: true })).toMatchObject({ changed: 0, unreadable: 3 })
    expect(rows).toEqual(before)
    expect(await backfillTaxMoney(fixture('Lstb', [{ lohnsteuer: seal('2') }], true), keys, { apply: true }))
      .toMatchObject({ changed: 0, conflicts: 1 })
  })

  it('uses the row identity for answers and proposals, including mapped database columns', async () => {
    const answer = { questionId: 'spenden-betrag', value: seal('20') }
    const days = { questionId: 'tage', value: seal('20') }
    const mark = { postenKey: 'chLohnausweis.krankenkasseChf', vorschlagWert: seal('0.01') }
    await backfillTaxMoney(fixture('InterviewAnswer', [answer, days]), keys, { apply: true })
    await backfillTaxMoney(fixture('Marking', [mark]), keys, { apply: true })
    expect(read(answer.value)).toBe('ct1:2000')
    expect(read(days.value)).toBe('20')
    expect(read(mark.vorschlagWert)).toBe('rp1:1')
  })

  it('keeps owner encryption and cannot move data to another owner', async () => {
    const userKeyRing = new PerUserFieldKeyRing({
      keyStore: new InMemoryUserKeyStore(), masterKeysProvider: () => ({ current: Buffer.alloc(32, 7), previous: [] }),
    })
    const { ownerId, subkey } = await userKeyRing.getOrCreateSubkey('owner')
    const row = { lohnsteuer: userKeyRing.encryptField('0.01', ownerId, subkey) }
    const other = { ...row, userId: 'other' }
    expect(await backfillTaxMoney(fixture('Lstb', [row, other]), keys, { apply: true, userKeyRing }))
      .toMatchObject({ changed: 1, unreadable: 1 })
    expect(userKeyRing.decryptField(parsePerUserCiphertext(row.lohnsteuer)!, subkey)).toBe('ct1:1')
    expect(userKeyRing.decryptField(parsePerUserCiphertext(other.lohnsteuer)!, subkey)).toBe('0.01')
  })
})
