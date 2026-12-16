import { describe, expect, it } from 'vitest'
import { businessMoneyColumns, readBusinessFacts, storeBusinessFacts } from '../src/prisma/business-money.js'
import { encodeStored, storageUnit, storedText } from '../src/prisma/tax-money.js'

describe('BusinessProfile amounts', () => {
  const prior = '{"financing":{"rentMovableEur":0.01},"roomEur":[12.34,-5.67],"date":"2025-11-01","allowance":true}'
  const canonical = '{"financing":{"rentMovableEur":1},"roomEur":[1234,-567],"date":"2025-11-01","allowance":true}'
  it.each([...businessMoneyColumns])('backfills and exports %s once', key => {
    const unit = storageUnit('BusinessProfile', key, {})
    expect(unit).toBe('business')
    const encoded = encodeStored(unit, prior)
    expect(encoded).toBe('biz1:' + canonical)
    expect(encodeStored(unit, encoded)).toBe(encoded)
    expect(storedText(unit, encoded)).toBe(prior)
  })
  it.each([true, false])('keeps negative shares and labels separate (minor=%s)', minor => {
    const rows = '[{"name":"2025","profitEur":-1,"tradeTaxEur":0}]'
    expect(readBusinessFacts(storeBusinessFacts(rows, minor))).toEqual(rows)
  })
  it('refuses fractional counts and unclassified numeric data', () => {
    expect(() => readBusinessFacts('biz1:{"roomEur":[1,1.2]}')).toThrow()
    expect(() => storeBusinessFacts('{"profitEur":0.01}', false)).toThrow()
    expect(() => storeBusinessFacts('{"someNewEur":123}', true)).toThrow()
  })
})
