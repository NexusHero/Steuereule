import { describe, expect, it } from 'vitest'
import { encodeStored, storageUnit, storedText } from '../src/prisma/tax-money.js'
import { taxWire } from '@steuereule/core'
import { readAssetFacts, storeAssetFacts } from '../src/prisma/asset-money.js'

describe('mixed asset facts', () => {
  const blob = (priorYearProfitEur: unknown) => JSON.stringify({ byYear: { 2025: 1 }, costReduction: 7, priorYearProfitEur })
  it.each([true, false])('keeps already minor amounts, storage minor=%s', minor => {
    const stored = storeAssetFacts(blob(-123401), minor)
    expect(stored).toBe(minor ? 'afa1:' + blob(-123401) : blob(-1234.01))
    expect(readAssetFacts(stored)).toBe(blob(-123401))
    expect(readAssetFacts(blob(1234))).toBe(blob(123400))
  })
  it('is included in backfills and clear text exports exactly once', () => {
    const unit = storageUnit('FixedAsset', 'specialDepreciation', {})
    expect(unit).toBe('asset')
    const tagged = encodeStored(unit, blob(1234.01))
    expect(encodeStored(unit, tagged)).toBe(tagged)
    expect(storedText(unit, tagged)).toBe(blob(1234.01))
  })
  it('only converts the embedded prior profit at the HTTP boundary', () => {
    const url = '/v1/steuerjahre/2025/selbststaendig/anlagen'
    const result = { records: [{ specialDepreciation: blob(-123401) }] }
    const legacy = { records: [{ specialDepreciation: blob(-1234.01) }] }
    const tagged = taxWire.toResponse(url, result, true)
    expect(tagged).toEqual({ records: [{ specialDepreciation: blob({ cent: -123401 }) }] })
    expect(taxWire.toResponse(url, result, false)).toEqual(legacy)
    expect(taxWire.decode(url, tagged)).toEqual(legacy)
  })
  it('rejects fractional and invalid stored facts', () => {
    expect(() => readAssetFacts('afa1:' + blob(12.34))).toThrow()
    expect(() => storeAssetFacts(blob(12.34), false)).toThrow()
    expect(() => readAssetFacts('afa1:{"byYear":{"2025":0.1}}')).toThrow()
  })
})
